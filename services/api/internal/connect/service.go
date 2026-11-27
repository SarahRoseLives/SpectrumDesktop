package connect

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"sync"
	"time"

	"forgedesktop/api/internal/auth"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	EventRetention    = 7 * 24 * time.Hour
	ActivityRetention = 90 * 24 * time.Hour
)

var (
	ErrNotFound          = errors.New("connect resource not found")
	ErrForbidden         = errors.New("connect action forbidden")
	ErrInvalid           = errors.New("invalid connect request")
	ErrConflict          = errors.New("connect resource conflict")
	ErrEmailNotVerified  = errors.New("verified email required")
	ErrOwnerMustTransfer = errors.New("transfer or archive the group before leaving")
	ErrRateLimited       = errors.New("connect rate limit reached")
)

var (
	callsignPattern = regexp.MustCompile(`^[A-Z0-9/]{3,16}$`)
	gridPattern     = regexp.MustCompile(`^[A-R]{2}[0-9]{2}([A-X]{2}([0-9]{2})?)?$`)
	noradPattern    = regexp.MustCompile(`^[0-9]{1,9}$`)
)

type Service struct {
	pool     *pgxpool.Pool
	mediaDir string
	now      func() time.Time
	broker   *Broker
}

func New(pool *pgxpool.Pool, mediaDir string) *Service {
	return &Service{
		pool:     pool,
		mediaDir: mediaDir,
		now:      time.Now,
		broker:   NewBroker(),
	}
}

func (s *Service) Broker() *Broker { return s.broker }

func (s *Service) Start(ctx context.Context) {
	go s.listen(ctx)
	go s.cleanupLoop(ctx)
}

func (s *Service) listen(ctx context.Context) {
	for ctx.Err() == nil {
		conn, err := s.pool.Acquire(ctx)
		if err != nil {
			select {
			case <-ctx.Done():
				return
			case <-time.After(5 * time.Second):
				continue
			}
		}
		_, err = conn.Exec(ctx, "LISTEN connect_events")
		if err == nil {
			for ctx.Err() == nil {
				_, err = conn.Conn().WaitForNotification(ctx)
				if err != nil {
					break
				}
				s.broker.Wake()
			}
		}
		conn.Release()
		select {
		case <-ctx.Done():
			return
		case <-time.After(5 * time.Second):
		}
	}
}

func (s *Service) cleanupLoop(ctx context.Context) {
	ticker := time.NewTicker(6 * time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			_, _ = s.pool.Exec(ctx, `DELETE FROM connect_events WHERE created_at < now() - interval '7 days'`)
			_, _ = s.pool.Exec(ctx, `DELETE FROM connect_activity WHERE created_at < now() - interval '90 days'`)
			_, _ = s.pool.Exec(ctx, `DELETE FROM rate_limits WHERE window_start < now() - interval '2 days'`)
		}
	}
}

type Broker struct {
	mu   sync.Mutex
	subs map[chan struct{}]struct{}
}

func NewBroker() *Broker {
	return &Broker{subs: make(map[chan struct{}]struct{})}
}

func (b *Broker) Subscribe() (<-chan struct{}, func()) {
	ch := make(chan struct{}, 1)
	b.mu.Lock()
	b.subs[ch] = struct{}{}
	b.mu.Unlock()
	return ch, func() {
		b.mu.Lock()
		if _, ok := b.subs[ch]; ok {
			delete(b.subs, ch)
			close(ch)
		}
		b.mu.Unlock()
	}
}

func (b *Broker) Wake() {
	b.mu.Lock()
	defer b.mu.Unlock()
	for ch := range b.subs {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}

func requireVerified(session auth.Session) error {
	if session.Mode != "account" || session.UserID == "" {
		return ErrForbidden
	}
	if !session.EmailVerified && session.Role != "admin" {
		return ErrEmailNotVerified
	}
	return nil
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

func tokenHashHex(token string) string {
	return hex.EncodeToString(hashToken(token))
}

func cleanText(value string, max int) string {
	value = strings.TrimSpace(value)
	if len([]rune(value)) > max {
		value = string([]rune(value)[:max])
	}
	return value
}

func validUUID(value string) bool {
	return regexp.MustCompile(`^[0-9a-fA-F-]{36}$`).MatchString(value)
}

func normalizeCallsign(value string) (string, string, error) {
	value = strings.ToUpper(strings.TrimSpace(value))
	if value == "" {
		return "", "", nil
	}
	if !callsignPattern.MatchString(value) {
		return "", "", ErrInvalid
	}
	return value, value, nil
}

func normalizeGrid(value string) (string, error) {
	value = strings.ToUpper(strings.TrimSpace(value))
	if value == "" {
		return "", nil
	}
	if len(value) != 4 && len(value) != 6 && len(value) != 8 {
		return "", ErrInvalid
	}
	if !gridPattern.MatchString(value) {
		return "", ErrInvalid
	}
	return value, nil
}

func slugify(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	var b strings.Builder
	lastDash := false
	for _, r := range value {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
			lastDash = false
		default:
			if !lastDash && b.Len() > 0 {
				b.WriteByte('-')
				lastDash = true
			}
		}
	}
	out := strings.Trim(b.String(), "-")
	if out == "" {
		out = "group"
	}
	if len(out) > 48 {
		out = strings.TrimRight(out[:48], "-")
	}
	return out
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func jsonPayload(value any) ([]byte, error) {
	body, err := json.Marshal(value)
	if err != nil {
		return nil, fmt.Errorf("encode connect payload: %w", err)
	}
	return body, nil
}

func (s *Service) allow(ctx context.Context, bucket, key string, limit int, window time.Duration) bool {
	if limit <= 0 || window <= 0 {
		return true
	}
	sum := sha256.Sum256([]byte(key))
	windowStart := s.now().UTC().Truncate(window)
	var count int
	err := s.pool.QueryRow(ctx, `
		INSERT INTO rate_limits (bucket, window_start, count)
		VALUES ($1, $2, 1)
		ON CONFLICT (bucket, window_start)
		DO UPDATE SET count = rate_limits.count + 1
		RETURNING count
	`, bucket+":"+hex.EncodeToString(sum[:]), windowStart).Scan(&count)
	return err == nil && count <= limit
}

func (s *Service) insertEvent(ctx context.Context, tx pgx.Tx, eventType, scopeType, scopeID, entityType, entityID string, payload any) (int64, error) {
	body, err := jsonPayload(payload)
	if err != nil {
		return 0, err
	}
	var id int64
	var scope any
	if scopeID != "" {
		scope = scopeID
	}
	if err := tx.QueryRow(ctx, `
		INSERT INTO connect_events (event_type, scope_type, scope_id, entity_type, entity_id, payload)
		VALUES ($1, $2, NULLIF($3, '')::uuid, $4, $5::uuid, $6::jsonb)
		RETURNING id
	`, eventType, scopeType, scope, entityType, entityID, string(body)).Scan(&id); err != nil {
		return 0, fmt.Errorf("append connect event: %w", err)
	}
	if _, err := tx.Exec(ctx, `SELECT pg_notify('connect_events', $1)`, fmt.Sprintf("%d", id)); err != nil {
		return 0, fmt.Errorf("notify connect event: %w", err)
	}
	return id, nil
}

func (s *Service) notifyTx(ctx context.Context, tx pgx.Tx, id int64) {
	_, _ = tx.Exec(ctx, `SELECT pg_notify('connect_events', $1)`, fmt.Sprintf("%d", id))
}

func profileDisplay(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, userID string) (name, callsign, avatar string, err error) {
	var callsignValue, avatarValue *string
	err = q.QueryRow(ctx, `
		SELECT u.name, p.callsign, p.avatar_media_id::text
		FROM users u
		LEFT JOIN connect_profiles p ON p.user_id = u.id
		WHERE u.id = $1::uuid
	`, userID).Scan(&name, &callsignValue, &avatarValue)
	if err != nil {
		return "", "", "", err
	}
	if callsignValue != nil {
		callsign = *callsignValue
	}
	if avatarValue != nil {
		avatar = *avatarValue
	}
	return name, callsign, avatar, nil
}

func (s *Service) HighWater(ctx context.Context) (int64, error) {
	var id int64
	if err := s.pool.QueryRow(ctx, `SELECT COALESCE(MAX(id), 0) FROM connect_events`).Scan(&id); err != nil {
		return 0, fmt.Errorf("read connect event high water: %w", err)
	}
	return id, nil
}

func (s *Service) ReplayFloor(ctx context.Context) (int64, error) {
	var id int64
	if err := s.pool.QueryRow(ctx, `
		SELECT COALESCE(MIN(id), 0) FROM connect_events
		WHERE created_at >= now() - interval '7 days'
	`).Scan(&id); err != nil {
		return 0, fmt.Errorf("read connect replay floor: %w", err)
	}
	return id, nil
}

type Event struct {
	ID         string          `json:"id"`
	Type       string          `json:"type"`
	ScopeType  string          `json:"scopeType"`
	ScopeID    string          `json:"scopeId,omitempty"`
	EntityType string          `json:"entityType"`
	EntityID   string          `json:"entityId"`
	Payload    json.RawMessage `json:"payload"`
	CreatedAt  time.Time       `json:"createdAt"`
}

func (s *Service) EventsAfter(ctx context.Context, session auth.Session, after int64, limit int) ([]Event, error) {
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	rows, err := s.pool.Query(ctx, `
		SELECT e.id, e.event_type, e.scope_type, COALESCE(e.scope_id::text, ''),
		       e.entity_type, e.entity_id::text, e.payload, e.created_at
		FROM connect_events e
		WHERE e.id > $1
		  AND (
		    e.scope_type = 'community'
		    OR (e.scope_type = 'user' AND e.scope_id = $2::uuid)
		    OR (e.scope_type = 'group' AND (
		      $3 = 'admin'
		      OR EXISTS (
		        SELECT 1 FROM connect_group_members m
		        WHERE m.group_id = e.scope_id AND m.user_id = $2::uuid
		      )
		    ))
		  )
		ORDER BY e.id ASC
		LIMIT $4
	`, after, session.UserID, session.Role, limit)
	if err != nil {
		return nil, fmt.Errorf("read connect events: %w", err)
	}
	defer rows.Close()
	events := make([]Event, 0)
	for rows.Next() {
		var event Event
		var id int64
		if err := rows.Scan(&id, &event.Type, &event.ScopeType, &event.ScopeID, &event.EntityType, &event.EntityID, &event.Payload, &event.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan connect event: %w", err)
		}
		event.ID = fmt.Sprintf("%d", id)
		events = append(events, event)
	}
	return events, rows.Err()
}
