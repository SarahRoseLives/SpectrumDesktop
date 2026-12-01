package activity

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	onlineWindow = 90 * time.Second
	staleWindow  = 2 * time.Minute
	maxApps      = 64
)

var (
	appIDPattern  = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,63}$`)
	clientPattern = regexp.MustCompile(`^[A-Za-z0-9._:-]{1,128}$`)
	windowPattern = regexp.MustCompile(`^[A-Za-z0-9._:-]{1,160}$`)
)

type Service struct {
	pool *pgxpool.Pool
	now  func() time.Time
}

func New(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool, now: func() time.Time { return time.Now().UTC() }}
}

type AppWindow struct {
	WindowID  string `json:"windowId"`
	AppID     string `json:"appId"`
	Workspace int    `json:"workspace"`
}

type HeartbeatInput struct {
	ClientID     string      `json:"clientId"`
	Visibility   string      `json:"visibility"`
	Workspace    int         `json:"workspace"`
	ActiveAppID  string      `json:"activeAppId"`
	ActiveWindow string      `json:"activeWindowId"`
	Apps         []AppWindow `json:"apps"`
}

type Presence struct {
	ClientID        string    `json:"clientId"`
	FirstSeenAt     time.Time `json:"firstSeenAt"`
	LastHeartbeatAt time.Time `json:"lastHeartbeatAt"`
	LastActiveAt    time.Time `json:"lastActiveAt"`
	Visibility      string    `json:"visibility"`
	Workspace       int       `json:"workspace"`
	ActiveAppID     string    `json:"activeAppId,omitempty"`
	ActiveWindowID  string    `json:"activeWindowId,omitempty"`
	OpenAppCount    int       `json:"openAppCount"`
	Online          bool      `json:"online"`
}

type OpenApp struct {
	WindowID       string    `json:"windowId"`
	AppID          string    `json:"appId"`
	Workspace      int       `json:"workspace"`
	OpenedAt       time.Time `json:"openedAt"`
	LastSeenAt     time.Time `json:"lastSeenAt"`
	FocusedSeconds int64     `json:"focusedSeconds"`
	OpenSeconds    int64     `json:"openSeconds"`
}

type DailyUsage struct {
	Day           string `json:"day"`
	ActiveSeconds int64  `json:"activeSeconds"`
	Launches      int64  `json:"launches"`
}

type AppDailyUsage struct {
	Day            string `json:"day"`
	AppID          string `json:"appId"`
	Launches       int64  `json:"launches"`
	OpenSeconds    int64  `json:"openSeconds"`
	FocusedSeconds int64  `json:"focusedSeconds"`
}

type AccountActivity struct {
	Presence []Presence      `json:"presence"`
	Apps     []OpenApp       `json:"apps"`
	Daily    []DailyUsage    `json:"daily"`
	AppDaily []AppDailyUsage `json:"appDaily"`
}

type AdminOverview struct {
	OnlineUsers       int64      `json:"onlineUsers"`
	OnlineClients     int64      `json:"onlineClients"`
	ActiveToday       int64      `json:"activeToday"`
	Active7d          int64      `json:"active7d"`
	Returning7d       int64      `json:"returning7d"`
	AppSeconds7d      int64      `json:"appSeconds7d"`
	AverageSessionSec int64      `json:"averageSessionSec"`
	CurrentApps       []AppCount `json:"currentApps"`
	TopApps           []AppCount `json:"topApps"`
}

type AppCount struct {
	AppID   string `json:"appId"`
	Users   int64  `json:"users"`
	Clients int64  `json:"clients"`
	Seconds int64  `json:"seconds,omitempty"`
}

type AdminUserActivity struct {
	UserID          string     `json:"userId"`
	Name            string     `json:"name"`
	Email           string     `json:"email"`
	Online          bool       `json:"online"`
	Visibility      string     `json:"visibility"`
	Workspace       int        `json:"workspace"`
	ActiveAppID     string     `json:"activeAppId,omitempty"`
	ActiveWindowID  string     `json:"activeWindowId,omitempty"`
	ClientID        string     `json:"clientId,omitempty"`
	SessionID       string     `json:"sessionId,omitempty"`
	SessionStarted  *time.Time `json:"sessionStarted,omitempty"`
	LastHeartbeatAt *time.Time `json:"lastHeartbeatAt,omitempty"`
	LastActiveAt    *time.Time `json:"lastActiveAt,omitempty"`
	Apps            []OpenApp  `json:"apps"`
}

type AdminUserDetail struct {
	User     AdminUserActivity `json:"user"`
	Apps     []OpenApp         `json:"apps"`
	AppDaily []AppDailyUsage   `json:"appDaily"`
	Daily    []DailyUsage      `json:"daily"`
}

func (s *Service) Heartbeat(ctx context.Context, userID, sessionID, userAgent string, premium bool, input HeartbeatInput) error {
	if userID == "" || sessionID == "" || !clientPattern.MatchString(input.ClientID) {
		return errors.New("invalid activity client")
	}
	if input.Visibility != "visible" && input.Visibility != "hidden" {
		input.Visibility = "hidden"
	}
	if input.Workspace < 1 || input.Workspace > 9 {
		input.Workspace = 1
	}
	apps := normalizeApps(input)
	if len(apps) > maxApps {
		apps = apps[:maxApps]
	}
	activeAppID := ""
	activeWindowID := ""
	for _, app := range apps {
		if app.WindowID == input.ActiveWindow {
			activeAppID = app.AppID
			activeWindowID = app.WindowID
			break
		}
	}
	if activeWindowID == "" && input.ActiveWindow != "" {
		activeWindowID = input.ActiveWindow
		activeAppID = input.ActiveAppID
	}
	now := s.now()
	device := deviceClass(userAgent)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin activity heartbeat: %w", err)
	}
	defer tx.Rollback(ctx)

	var oldHeartbeat time.Time
	var oldVisibility, oldActiveWindow string
	oldExists := true
	err = tx.QueryRow(ctx, `
		SELECT last_heartbeat_at, visibility, COALESCE(active_window_id, '')
		FROM activity_presence WHERE session_id = $1::uuid AND client_id = $2
	`, sessionID, input.ClientID).Scan(&oldHeartbeat, &oldVisibility, &oldActiveWindow)
	if errors.Is(err, pgx.ErrNoRows) {
		oldExists = false
		err = nil
	}
	if err != nil {
		return fmt.Errorf("read previous presence: %w", err)
	}
	delta := int64(0)
	if oldExists && oldVisibility == "visible" && now.After(oldHeartbeat) {
		delta = int64(now.Sub(oldHeartbeat) / time.Second)
		if delta > 120 {
			delta = 120
		}
		if delta > 0 && oldActiveWindow != "" {
			if _, err := tx.Exec(ctx, `
				UPDATE activity_app_sessions
				SET focused_seconds = focused_seconds + $1
				WHERE session_id = $2::uuid AND client_id = $3 AND window_id = $4 AND closed_at IS NULL
			`, delta, sessionID, input.ClientID, oldActiveWindow); err != nil {
				return fmt.Errorf("add focused time: %w", err)
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO activity_app_daily (user_id, day, app_id, focused_seconds)
				SELECT $1::uuid, $2::date, s.app_id, $3
				FROM activity_app_sessions s
				WHERE s.session_id = $4::uuid AND s.client_id = $5 AND s.window_id = $6 AND s.closed_at IS NULL
				ON CONFLICT (user_id, day, app_id)
				DO UPDATE SET focused_seconds = activity_app_daily.focused_seconds + EXCLUDED.focused_seconds
			`, userID, now, delta, sessionID, input.ClientID, oldActiveWindow); err != nil {
				return fmt.Errorf("add daily focused time: %w", err)
			}
		}
	}
	if delta > 0 {
		if _, err := tx.Exec(ctx, `
			INSERT INTO activity_user_daily (user_id, day, first_seen_at, last_seen_at, active_seconds, premium)
			VALUES ($1::uuid, $2::date, $3, $3, $4, $5)
			ON CONFLICT (user_id, day) DO UPDATE
			SET last_seen_at = EXCLUDED.last_seen_at,
			    active_seconds = activity_user_daily.active_seconds + EXCLUDED.active_seconds,
			    premium = EXCLUDED.premium
		`, userID, now, now, delta, premium); err != nil {
			return fmt.Errorf("update user daily active time: %w", err)
		}
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO activity_user_daily (user_id, day, first_seen_at, last_seen_at, premium)
		VALUES ($1::uuid, $2::date, $3, $3, $4)
		ON CONFLICT (user_id, day) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at, premium = EXCLUDED.premium
	`, userID, now, now, premium); err != nil {
		return fmt.Errorf("touch user daily: %w", err)
	}

	rows, err := tx.Query(ctx, `
		SELECT id::text, window_id, app_id
		FROM activity_app_sessions
		WHERE session_id = $1::uuid AND client_id = $2 AND closed_at IS NULL
	`, sessionID, input.ClientID)
	if err != nil {
		return fmt.Errorf("read open app sessions: %w", err)
	}
	type openRow struct{ id, windowID, appID string }
	openByWindow := map[string]openRow{}
	for rows.Next() {
		var row openRow
		if err := rows.Scan(&row.id, &row.windowID, &row.appID); err != nil {
			rows.Close()
			return fmt.Errorf("scan open app session: %w", err)
		}
		openByWindow[row.windowID] = row
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate open app sessions: %w", err)
	}

	wanted := map[string]bool{}
	for _, app := range apps {
		wanted[app.WindowID] = true
		existing, ok := openByWindow[app.WindowID]
		if ok && existing.appID == app.AppID {
			if _, err := tx.Exec(ctx, `
				UPDATE activity_app_sessions
				SET last_seen_at = $1, workspace = $2
				WHERE id = $3::uuid
			`, now, app.Workspace, existing.id); err != nil {
				return fmt.Errorf("refresh app session: %w", err)
			}
			continue
		}
		if ok {
			if err := s.closeAppSession(ctx, tx, existing.id, now); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO activity_app_sessions
				(user_id, session_id, client_id, window_id, app_id, workspace, opened_at, last_seen_at, device)
			VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $7, $8)
		`, userID, sessionID, input.ClientID, app.WindowID, app.AppID, app.Workspace, now, device); err != nil {
			return fmt.Errorf("open app session: %w", err)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO activity_app_daily (user_id, day, app_id, launches)
			VALUES ($1::uuid, $2::date, $3, 1)
			ON CONFLICT (user_id, day, app_id) DO UPDATE
			SET launches = activity_app_daily.launches + 1
		`, userID, now, app.AppID); err != nil {
			return fmt.Errorf("update app daily launch: %w", err)
		}
		if _, err := tx.Exec(ctx, `
			UPDATE activity_user_daily
			SET launches = launches + 1
			WHERE user_id = $1::uuid AND day = $2::date
		`, userID, now); err != nil {
			return fmt.Errorf("update user daily launch: %w", err)
		}
	}
	for windowID, existing := range openByWindow {
		if wanted[windowID] {
			continue
		}
		if err := s.closeAppSession(ctx, tx, existing.id, now); err != nil {
			return err
		}
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO activity_presence
			(user_id, session_id, client_id, first_seen_at, last_heartbeat_at, last_active_at,
			 visibility, workspace, active_app_id, active_window_id, open_app_count, user_agent, device)
		VALUES ($1::uuid, $2::uuid, $3, $4, $4, $4, $5, $6, NULLIF($7, ''), NULLIF($8, ''), $9, $10, $11)
		ON CONFLICT (session_id, client_id) DO UPDATE SET
			last_heartbeat_at = EXCLUDED.last_heartbeat_at,
			last_active_at = EXCLUDED.last_active_at,
			visibility = EXCLUDED.visibility,
			workspace = EXCLUDED.workspace,
			active_app_id = EXCLUDED.active_app_id,
			active_window_id = EXCLUDED.active_window_id,
			open_app_count = EXCLUDED.open_app_count,
			user_agent = EXCLUDED.user_agent,
			device = EXCLUDED.device
	`, userID, sessionID, input.ClientID, now, input.Visibility, input.Workspace,
		activeAppID, activeWindowID, len(apps), truncate(userAgent, 512), device); err != nil {
		return fmt.Errorf("upsert presence: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit activity heartbeat: %w", err)
	}
	return nil
}

func (s *Service) closeAppSession(ctx context.Context, tx pgx.Tx, id string, now time.Time) error {
	if _, err := tx.Exec(ctx, `
		INSERT INTO activity_app_daily (user_id, day, app_id, open_seconds)
		SELECT user_id, $2::date, app_id,
		       GREATEST(0, EXTRACT(EPOCH FROM ($2::timestamptz - opened_at))::bigint)
		FROM activity_app_sessions WHERE id = $1::uuid AND closed_at IS NULL
		ON CONFLICT (user_id, day, app_id) DO UPDATE
		SET open_seconds = activity_app_daily.open_seconds + EXCLUDED.open_seconds
	`, id, now); err != nil {
		return fmt.Errorf("add app daily open time: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		UPDATE activity_app_sessions SET closed_at = $1, last_seen_at = $1
		WHERE id = $2::uuid AND closed_at IS NULL
	`, now, id); err != nil {
		return fmt.Errorf("close app session: %w", err)
	}
	return nil
}

func normalizeApps(input HeartbeatInput) []AppWindow {
	seen := map[string]bool{}
	out := make([]AppWindow, 0, len(input.Apps))
	for _, app := range input.Apps {
		if !windowPattern.MatchString(app.WindowID) || !appIDPattern.MatchString(app.AppID) {
			continue
		}
		if app.Workspace < 1 || app.Workspace > 9 {
			app.Workspace = input.Workspace
		}
		if seen[app.WindowID] {
			continue
		}
		seen[app.WindowID] = true
		out = append(out, app)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].WindowID < out[j].WindowID })
	return out
}

func truncate(value string, max int) string {
	if len(value) <= max {
		return value
	}
	return value[:max]
}

func (s *Service) Sweep(ctx context.Context) error {
	now := s.now()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin activity sweep: %w", err)
	}
	defer tx.Rollback(ctx)
	stale, err := tx.Query(ctx, `
		SELECT id::text FROM activity_app_sessions
		WHERE closed_at IS NULL AND last_seen_at < $1
	`, now.Add(-staleWindow))
	if err != nil {
		return fmt.Errorf("find stale app sessions: %w", err)
	}
	var ids []string
	for stale.Next() {
		var id string
		if err := stale.Scan(&id); err != nil {
			stale.Close()
			return fmt.Errorf("scan stale app session: %w", err)
		}
		ids = append(ids, id)
	}
	stale.Close()
	for _, id := range ids {
		if err := s.closeAppSession(ctx, tx, id, now); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM activity_presence WHERE last_heartbeat_at < $1`, now.Add(-staleWindow)); err != nil {
		return fmt.Errorf("delete stale presence: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit activity sweep: %w", err)
	}
	return nil
}

func (s *Service) Cleanup(ctx context.Context) error {
	now := s.now()
	if _, err := s.pool.Exec(ctx, `DELETE FROM activity_app_sessions WHERE closed_at IS NOT NULL AND closed_at < $1`, now.Add(-90*24*time.Hour)); err != nil {
		return fmt.Errorf("cleanup app sessions: %w", err)
	}
	if _, err := s.pool.Exec(ctx, `DELETE FROM activity_user_daily WHERE day < $1::date`, now.AddDate(-1, 0, 0)); err != nil {
		return fmt.Errorf("cleanup user daily: %w", err)
	}
	if _, err := s.pool.Exec(ctx, `DELETE FROM activity_app_daily WHERE day < $1::date`, now.AddDate(-1, 0, 0)); err != nil {
		return fmt.Errorf("cleanup app daily: %w", err)
	}
	return nil
}

func (s *Service) Account(ctx context.Context, userID string) (AccountActivity, error) {
	out := AccountActivity{Presence: []Presence{}, Apps: []OpenApp{}, Daily: []DailyUsage{}, AppDaily: []AppDailyUsage{}}
	rows, err := s.pool.Query(ctx, `
		SELECT client_id, first_seen_at, last_heartbeat_at, last_active_at, visibility,
		       workspace, COALESCE(active_app_id, ''), COALESCE(active_window_id, ''), open_app_count
		FROM activity_presence WHERE user_id = $1::uuid ORDER BY last_heartbeat_at DESC
	`, userID)
	if err != nil {
		return out, fmt.Errorf("list presence: %w", err)
	}
	now := s.now()
	for rows.Next() {
		var p Presence
		if err := rows.Scan(&p.ClientID, &p.FirstSeenAt, &p.LastHeartbeatAt, &p.LastActiveAt,
			&p.Visibility, &p.Workspace, &p.ActiveAppID, &p.ActiveWindowID, &p.OpenAppCount); err != nil {
			rows.Close()
			return out, fmt.Errorf("scan presence: %w", err)
		}
		p.Online = now.Sub(p.LastHeartbeatAt) <= onlineWindow
		out.Presence = append(out.Presence, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, fmt.Errorf("iterate presence: %w", err)
	}
	apps, err := s.openApps(ctx, []string{userID})
	if err != nil {
		return out, err
	}
	out.Apps = apps[userID]
	if out.Apps == nil {
		out.Apps = []OpenApp{}
	}
	dailyRows, err := s.pool.Query(ctx, `
		SELECT day::text, active_seconds, launches FROM activity_user_daily
		WHERE user_id = $1::uuid AND day >= current_date - 29 ORDER BY day DESC
	`, userID)
	if err != nil {
		return out, fmt.Errorf("list account daily: %w", err)
	}
	for dailyRows.Next() {
		var d DailyUsage
		if err := dailyRows.Scan(&d.Day, &d.ActiveSeconds, &d.Launches); err != nil {
			dailyRows.Close()
			return out, fmt.Errorf("scan account daily: %w", err)
		}
		out.Daily = append(out.Daily, d)
	}
	dailyRows.Close()
	appDaily, err := s.appDaily(ctx, userID, 30)
	if err != nil {
		return out, err
	}
	out.AppDaily = appDaily
	return out, nil
}

func (s *Service) openApps(ctx context.Context, userIDs []string) (map[string][]OpenApp, error) {
	out := map[string][]OpenApp{}
	if len(userIDs) == 0 {
		return out, nil
	}
	rows, err := s.pool.Query(ctx, `
		SELECT user_id::text, window_id, app_id, workspace, opened_at, last_seen_at, focused_seconds,
		       GREATEST(0, EXTRACT(EPOCH FROM (now() - opened_at))::bigint)
		FROM activity_app_sessions
		WHERE user_id = ANY($1::uuid[]) AND closed_at IS NULL
		ORDER BY opened_at ASC
	`, userIDs)
	if err != nil {
		return out, fmt.Errorf("list open apps: %w", err)
	}
	for rows.Next() {
		var userID string
		var app OpenApp
		if err := rows.Scan(&userID, &app.WindowID, &app.AppID, &app.Workspace, &app.OpenedAt,
			&app.LastSeenAt, &app.FocusedSeconds, &app.OpenSeconds); err != nil {
			rows.Close()
			return out, fmt.Errorf("scan open app: %w", err)
		}
		out[userID] = append(out[userID], app)
	}
	rows.Close()
	return out, rows.Err()
}

func (s *Service) appDaily(ctx context.Context, userID string, days int) ([]AppDailyUsage, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT day::text, app_id, launches, open_seconds, focused_seconds
		FROM activity_app_daily
		WHERE user_id = $1::uuid AND day >= current_date - $2::int
		ORDER BY day DESC, open_seconds DESC, app_id ASC
	`, userID, days)
	if err != nil {
		return nil, fmt.Errorf("list app daily: %w", err)
	}
	defer rows.Close()
	out := []AppDailyUsage{}
	for rows.Next() {
		var d AppDailyUsage
		if err := rows.Scan(&d.Day, &d.AppID, &d.Launches, &d.OpenSeconds, &d.FocusedSeconds); err != nil {
			return nil, fmt.Errorf("scan app daily: %w", err)
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *Service) AdminOverview(ctx context.Context) (AdminOverview, error) {
	out := AdminOverview{CurrentApps: []AppCount{}, TopApps: []AppCount{}}
	err := s.pool.QueryRow(ctx, `
		WITH online AS (
			SELECT user_id, session_id, client_id FROM activity_presence
			WHERE last_heartbeat_at > now() - interval '90 seconds'
		),
		today AS (
			SELECT count(DISTINCT user_id) FROM activity_user_daily WHERE day = current_date
		),
		week AS (
			SELECT count(DISTINCT user_id) FROM activity_user_daily
			WHERE day >= current_date - 6
		),
		returners AS (
			SELECT count(DISTINCT d.user_id) FROM activity_user_daily d
			WHERE d.day = current_date
			  AND EXISTS (
				SELECT 1 FROM activity_user_daily p
				WHERE p.user_id = d.user_id AND p.day < current_date AND p.day >= current_date - 30
			  )
		),
		app_seven AS (
			SELECT COALESCE(sum(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(closed_at, now()) - opened_at)))), 0)::bigint
			FROM activity_app_sessions WHERE opened_at > now() - interval '7 days'
		),
		avg_session AS (
			SELECT COALESCE(avg(GREATEST(0, EXTRACT(EPOCH FROM (closed_at - opened_at)))), 0)::bigint
			FROM activity_app_sessions
			WHERE closed_at IS NOT NULL AND closed_at > now() - interval '7 days'
		)
		SELECT
			(SELECT count(DISTINCT user_id) FROM online),
			(SELECT count(*) FROM online),
			(SELECT * FROM today),
			(SELECT * FROM week),
			(SELECT * FROM returners),
			(SELECT * FROM app_seven),
			(SELECT * FROM avg_session)
	`).Scan(&out.OnlineUsers, &out.OnlineClients, &out.ActiveToday, &out.Active7d,
		&out.Returning7d, &out.AppSeconds7d, &out.AverageSessionSec)
	if err != nil {
		return out, fmt.Errorf("admin activity overview: %w", err)
	}
	rows, err := s.pool.Query(ctx, `
		SELECT s.app_id, count(DISTINCT s.user_id), count(*)
		FROM activity_app_sessions s
		JOIN activity_presence p ON p.session_id = s.session_id AND p.client_id = s.client_id
		WHERE s.closed_at IS NULL AND p.last_heartbeat_at > now() - interval '90 seconds'
		GROUP BY app_id ORDER BY count(*) DESC, app_id ASC LIMIT 12
	`)
	if err != nil {
		return out, fmt.Errorf("current app distribution: %w", err)
	}
	for rows.Next() {
		var item AppCount
		if err := rows.Scan(&item.AppID, &item.Users, &item.Clients); err != nil {
			rows.Close()
			return out, fmt.Errorf("scan current app: %w", err)
		}
		out.CurrentApps = append(out.CurrentApps, item)
	}
	rows.Close()
	rows, err = s.pool.Query(ctx, `
		SELECT app_id, count(DISTINCT user_id),
		       sum(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(closed_at, now()) - opened_at))))::bigint
		FROM activity_app_sessions
		WHERE opened_at > now() - interval '7 days'
		GROUP BY app_id ORDER BY 3 DESC, app_id ASC LIMIT 12
	`)
	if err != nil {
		return out, fmt.Errorf("top apps: %w", err)
	}
	for rows.Next() {
		var item AppCount
		if err := rows.Scan(&item.AppID, &item.Users, &item.Seconds); err != nil {
			rows.Close()
			return out, fmt.Errorf("scan top app: %w", err)
		}
		out.TopApps = append(out.TopApps, item)
	}
	rows.Close()
	return out, rows.Err()
}

func (s *Service) AdminUsers(ctx context.Context, onlineOnly bool, limit int) ([]AdminUserActivity, error) {
	if limit < 1 || limit > 200 {
		limit = 100
	}
	now := s.now()
	rows, err := s.pool.Query(ctx, `
		SELECT u.id::text, u.name, u.email, p.session_id::text, p.client_id,
		       p.first_seen_at, p.last_heartbeat_at, p.last_active_at, p.visibility,
		       p.workspace, COALESCE(p.active_app_id, ''), COALESCE(p.active_window_id, '')
		FROM users u
		JOIN LATERAL (
			SELECT * FROM activity_presence
			WHERE user_id = u.id ORDER BY last_heartbeat_at DESC LIMIT 1
		) p ON true
		WHERE ($1::bool = false OR p.last_heartbeat_at > now() - interval '90 seconds')
		ORDER BY p.last_heartbeat_at DESC LIMIT $2
	`, onlineOnly, limit)
	if err != nil {
		return nil, fmt.Errorf("list activity users: %w", err)
	}
	var out []AdminUserActivity
	ids := []string{}
	for rows.Next() {
		var u AdminUserActivity
		if err := rows.Scan(&u.UserID, &u.Name, &u.Email, &u.SessionID, &u.ClientID,
			&u.SessionStarted, &u.LastHeartbeatAt, &u.LastActiveAt, &u.Visibility,
			&u.Workspace, &u.ActiveAppID, &u.ActiveWindowID); err != nil {
			rows.Close()
			return nil, fmt.Errorf("scan activity user: %w", err)
		}
		u.Online = u.LastHeartbeatAt != nil && now.Sub(*u.LastHeartbeatAt) <= onlineWindow
		ids = append(ids, u.UserID)
		out = append(out, u)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate activity users: %w", err)
	}
	apps, err := s.openApps(ctx, ids)
	if err != nil {
		return nil, err
	}
	for i := range out {
		out[i].Apps = apps[out[i].UserID]
		if out[i].Apps == nil {
			out[i].Apps = []OpenApp{}
		}
	}
	return out, nil
}

func (s *Service) AdminUserDetail(ctx context.Context, userID string) (AdminUserDetail, error) {
	out := AdminUserDetail{Apps: []OpenApp{}, AppDaily: []AppDailyUsage{}, Daily: []DailyUsage{}}
	var u AdminUserActivity
	var lastHeartbeat, lastActive *time.Time
	var started *time.Time
	err := s.pool.QueryRow(ctx, `
		SELECT u.id::text, u.name, u.email, p.session_id::text, p.client_id,
		       p.first_seen_at, p.last_heartbeat_at, p.last_active_at, p.visibility,
		       p.workspace, COALESCE(p.active_app_id, ''), COALESCE(p.active_window_id, '')
		FROM activity_presence p JOIN users u ON u.id = p.user_id
		WHERE p.user_id = $1::uuid
		ORDER BY p.last_heartbeat_at DESC LIMIT 1
	`, userID).Scan(&u.UserID, &u.Name, &u.Email, &u.SessionID, &u.ClientID,
		&started, &lastHeartbeat, &lastActive, &u.Visibility, &u.Workspace, &u.ActiveAppID, &u.ActiveWindowID)
	if errors.Is(err, pgx.ErrNoRows) {
		if err := s.pool.QueryRow(ctx, `SELECT id::text, name, email FROM users WHERE id = $1::uuid`, userID).
			Scan(&u.UserID, &u.Name, &u.Email); err != nil {
			return out, fmt.Errorf("load activity user: %w", err)
		}
	} else if err != nil {
		return out, fmt.Errorf("load activity user presence: %w", err)
	}
	u.SessionStarted, u.LastHeartbeatAt, u.LastActiveAt = started, lastHeartbeat, lastActive
	u.Online = lastHeartbeat != nil && s.now().Sub(*lastHeartbeat) <= onlineWindow
	apps, err := s.openApps(ctx, []string{userID})
	if err != nil {
		return out, err
	}
	out.User = u
	out.Apps = apps[userID]
	if out.Apps == nil {
		out.Apps = []OpenApp{}
	}
	out.AppDaily, err = s.appDaily(ctx, userID, 90)
	if err != nil {
		return out, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT day::text, active_seconds, launches FROM activity_user_daily
		WHERE user_id = $1::uuid AND day >= current_date - 89 ORDER BY day DESC
	`, userID)
	if err != nil {
		return out, fmt.Errorf("load activity daily: %w", err)
	}
	for rows.Next() {
		var d DailyUsage
		if err := rows.Scan(&d.Day, &d.ActiveSeconds, &d.Launches); err != nil {
			rows.Close()
			return out, fmt.Errorf("scan activity daily: %w", err)
		}
		out.Daily = append(out.Daily, d)
	}
	rows.Close()
	return out, rows.Err()
}

func deviceClass(userAgent string) string {
	ua := strings.ToLower(userAgent)
	switch {
	case strings.Contains(ua, "cros"):
		return "Chromebook"
	case strings.Contains(ua, "windows"):
		return "Windows"
	case strings.Contains(ua, "iphone") || strings.Contains(ua, "ipad"):
		return "iOS"
	case strings.Contains(ua, "android"):
		return "Android"
	case strings.Contains(ua, "mac os x") || strings.Contains(ua, "macintosh"):
		return "macOS"
	case strings.Contains(ua, "linux"):
		return "Linux"
	default:
		return "Other"
	}
}

type AdminAnalytics struct {
	Days        int            `json:"days"`
	ActiveUsers int64          `json:"activeUsers"`
	Apps        []AppAdoption  `json:"apps"`
	Devices     []DeviceCohort `json:"devices"`
	Plans       []PlanCohort   `json:"plans"`
}

type AppAdoption struct {
	AppID         string  `json:"appId"`
	Users         int64   `json:"users"`
	AdoptionPct   float64 `json:"adoptionPct"`
	Launches      int64   `json:"launches"`
	OpenSeconds   int64   `json:"openSeconds"`
	AvgSessionSec int64   `json:"avgSessionSec"`
}

type DeviceCohort struct {
	Device  string      `json:"device"`
	Users   int64       `json:"users"`
	TopApps []DeviceApp `json:"topApps"`
}

type DeviceApp struct {
	AppID    string  `json:"appId"`
	Users    int64   `json:"users"`
	SharePct float64 `json:"sharePct"`
	Index    float64 `json:"index"`
}

type PlanCohort struct {
	Plan           string  `json:"plan"`
	Users          int64   `json:"users"`
	ReturningUsers int64   `json:"returningUsers"`
	ReturningPct   float64 `json:"returningPct"`
	AvgActiveDays  float64 `json:"avgActiveDays"`
	ActiveSeconds  int64   `json:"activeSeconds"`
}

func (s *Service) AdminAnalytics(ctx context.Context, days int) (AdminAnalytics, error) {
	if days < 7 {
		days = 7
	}
	if days > 365 {
		days = 365
	}
	out := AdminAnalytics{Days: days, Apps: []AppAdoption{}, Devices: []DeviceCohort{}, Plans: []PlanCohort{}}
	if err := s.pool.QueryRow(ctx, `
		SELECT count(DISTINCT user_id) FROM activity_user_daily
		WHERE day >= current_date - ($1::int - 1)
	`, days).Scan(&out.ActiveUsers); err != nil {
		return out, fmt.Errorf("analytics active users: %w", err)
	}
	rows, err := s.pool.Query(ctx, `
		WITH sessions AS (
			SELECT app_id, user_id,
			       GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(closed_at, now()) - opened_at)))::bigint AS seconds
			FROM activity_app_sessions
			WHERE opened_at >= now() - ($1::int * interval '1 day')
		)
		SELECT app_id, count(DISTINCT user_id), count(*), COALESCE(sum(seconds), 0)::bigint,
		       COALESCE(avg(seconds), 0)::bigint
		FROM sessions GROUP BY app_id ORDER BY count(DISTINCT user_id) DESC, sum(seconds) DESC, app_id ASC
	`, days)
	if err != nil {
		return out, fmt.Errorf("analytics apps: %w", err)
	}
	for rows.Next() {
		var app AppAdoption
		if err := rows.Scan(&app.AppID, &app.Users, &app.Launches, &app.OpenSeconds, &app.AvgSessionSec); err != nil {
			rows.Close()
			return out, fmt.Errorf("scan analytics app: %w", err)
		}
		if out.ActiveUsers > 0 {
			app.AdoptionPct = float64(app.Users) * 100 / float64(out.ActiveUsers)
		}
		out.Apps = append(out.Apps, app)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, fmt.Errorf("iterate analytics apps: %w", err)
	}

	deviceRows, err := s.pool.Query(ctx, `
		SELECT device, count(DISTINCT user_id) FROM activity_app_sessions
		WHERE opened_at >= now() - ($1::int * interval '1 day')
		GROUP BY device ORDER BY count(DISTINCT user_id) DESC, device ASC
	`, days)
	if err != nil {
		return out, fmt.Errorf("analytics devices: %w", err)
	}
	deviceUsers := map[string]int64{}
	for deviceRows.Next() {
		var d DeviceCohort
		if err := deviceRows.Scan(&d.Device, &d.Users); err != nil {
			deviceRows.Close()
			return out, fmt.Errorf("scan analytics device: %w", err)
		}
		deviceUsers[d.Device] = d.Users
		out.Devices = append(out.Devices, d)
	}
	deviceRows.Close()
	if err := deviceRows.Err(); err != nil {
		return out, fmt.Errorf("iterate analytics devices: %w", err)
	}
	appUsers := map[string]int64{}
	for _, app := range out.Apps {
		appUsers[app.AppID] = app.Users
	}
	deviceAppRows, err := s.pool.Query(ctx, `
		SELECT device, app_id, count(DISTINCT user_id)
		FROM activity_app_sessions
		WHERE opened_at >= now() - ($1::int * interval '1 day')
		GROUP BY device, app_id
	`, days)
	if err != nil {
		return out, fmt.Errorf("analytics device apps: %w", err)
	}
	deviceApps := map[string][]DeviceApp{}
	for deviceAppRows.Next() {
		var device, appID string
		var users int64
		if err := deviceAppRows.Scan(&device, &appID, &users); err != nil {
			deviceAppRows.Close()
			return out, fmt.Errorf("scan analytics device app: %w", err)
		}
		share := 0.0
		if deviceUsers[device] > 0 {
			share = float64(users) * 100 / float64(deviceUsers[device])
		}
		index := 0.0
		if out.ActiveUsers > 0 && deviceUsers[device] > 0 && appUsers[appID] > 0 {
			deviceShare := float64(users) / float64(deviceUsers[device])
			globalShare := float64(appUsers[appID]) / float64(out.ActiveUsers)
			index = deviceShare / globalShare
		}
		deviceApps[device] = append(deviceApps[device], DeviceApp{
			AppID: appID, Users: users, SharePct: share, Index: index,
		})
	}
	deviceAppRows.Close()
	for i := range out.Devices {
		apps := deviceApps[out.Devices[i].Device]
		sort.Slice(apps, func(a, b int) bool {
			if apps[a].Index == apps[b].Index {
				return apps[a].Users > apps[b].Users
			}
			return apps[a].Index > apps[b].Index
		})
		if len(apps) > 5 {
			apps = apps[:5]
		}
		out.Devices[i].TopApps = apps
	}

	planRows, err := s.pool.Query(ctx, `
		WITH users AS (
			SELECT user_id, bool_or(premium) AS premium,
			       count(DISTINCT day) AS active_days,
			       sum(active_seconds)::bigint AS active_seconds
			FROM activity_user_daily
			WHERE day >= current_date - ($1::int - 1)
			GROUP BY user_id
		)
		SELECT premium, count(*), count(*) FILTER (WHERE active_days > 1),
		       COALESCE(avg(active_days), 0), COALESCE(sum(active_seconds), 0)::bigint
		FROM users GROUP BY premium ORDER BY premium DESC
	`, days)
	if err != nil {
		return out, fmt.Errorf("analytics plans: %w", err)
	}
	for planRows.Next() {
		var premium bool
		var cohort PlanCohort
		if err := planRows.Scan(&premium, &cohort.Users, &cohort.ReturningUsers, &cohort.AvgActiveDays, &cohort.ActiveSeconds); err != nil {
			planRows.Close()
			return out, fmt.Errorf("scan analytics plan: %w", err)
		}
		cohort.Plan = "free"
		if premium {
			cohort.Plan = "premium"
		}
		if cohort.Users > 0 {
			cohort.ReturningPct = float64(cohort.ReturningUsers) * 100 / float64(cohort.Users)
		}
		out.Plans = append(out.Plans, cohort)
	}
	planRows.Close()
	return out, planRows.Err()
}
