package mailer

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrNotConfigured = errors.New("resend email is not configured")
	ErrInvalidFrom   = errors.New("a valid from email is required")
	ErrInvalidTo     = errors.New("a valid recipient email is required")
	ErrResend        = errors.New("resend request failed")
)

type Service struct {
	pool       *pgxpool.Pool
	encryption []byte
	client     *http.Client
}

type SettingsInput struct {
	APIKey    string `json:"apiKey"`
	FromEmail string `json:"fromEmail"`
	FromName  string `json:"fromName"`
	ReplyTo   string `json:"replyTo"`
}

type AdminSettings struct {
	Configured bool   `json:"configured"`
	APIKeySet  bool   `json:"apiKeySet"`
	FromEmail  string `json:"fromEmail"`
	FromName   string `json:"fromName"`
	ReplyTo    string `json:"replyTo"`
}

type settings struct {
	APIKey    []byte
	FromEmail string
	FromName  string
	ReplyTo   string
}

func New(pool *pgxpool.Pool, sessionSecret []byte) *Service {
	sum := sha256.Sum256(append([]byte("spectrumdesktop-email-v1:"), sessionSecret...))
	return &Service{
		pool:       pool,
		encryption: sum[:],
		client:     &http.Client{Timeout: 20 * time.Second},
	}
}

func (s *Service) AdminSettings(ctx context.Context) (AdminSettings, error) {
	current, err := s.load(ctx)
	if err != nil {
		return AdminSettings{}, err
	}
	return AdminSettings{
		Configured: len(current.APIKey) > 0 && current.FromEmail != "",
		APIKeySet:  len(current.APIKey) > 0,
		FromEmail:  current.FromEmail,
		FromName:   current.FromName,
		ReplyTo:    current.ReplyTo,
	}, nil
}

func (s *Service) UpdateSettings(ctx context.Context, actorID string, input SettingsInput) (AdminSettings, error) {
	apiKey, err := s.sealOptional(input.APIKey)
	if err != nil {
		return AdminSettings{}, err
	}
	fromEmail := strings.TrimSpace(input.FromEmail)
	if fromEmail != "" {
		if _, err := mail.ParseAddress(fromEmail); err != nil {
			return AdminSettings{}, ErrInvalidFrom
		}
	}
	replyTo := strings.TrimSpace(input.ReplyTo)
	if replyTo != "" {
		if _, err := mail.ParseAddress(replyTo); err != nil {
			return AdminSettings{}, ErrInvalidTo
		}
	}
	_, err = s.pool.Exec(ctx, `
		UPDATE email_settings
		SET api_key_enc = COALESCE($1, api_key_enc),
		    from_email = CASE WHEN $2 <> '' THEN $2 ELSE from_email END,
		    from_name = CASE WHEN $3 <> '' THEN $3 ELSE from_name END,
		    reply_to = CASE WHEN $4 <> '' THEN $4 ELSE reply_to END,
		    updated_by = NULLIF($5, '')::uuid,
		    updated_at = now()
		WHERE id = true
	`, apiKey, fromEmail, strings.TrimSpace(input.FromName), replyTo, actorID)
	if err != nil {
		return AdminSettings{}, fmt.Errorf("save email settings: %w", err)
	}
	_, _ = s.pool.Exec(ctx, `
		INSERT INTO audit_log (actor_user_id, action, subject)
		VALUES (NULLIF($1, '')::uuid, 'admin.email.update', 'resend')
	`, actorID)
	return s.AdminSettings(ctx)
}

func (s *Service) Configured(ctx context.Context) (bool, error) {
	current, err := s.load(ctx)
	if err != nil {
		return false, err
	}
	return len(current.APIKey) > 0 && current.FromEmail != "", nil
}

func (s *Service) Send(ctx context.Context, recipient, subject, text string) error {
	current, err := s.load(ctx)
	if err != nil {
		return err
	}
	if len(current.APIKey) == 0 || current.FromEmail == "" {
		return ErrNotConfigured
	}
	recipient = strings.TrimSpace(recipient)
	if _, err := mail.ParseAddress(recipient); err != nil {
		return ErrInvalidTo
	}
	from := current.FromEmail
	if current.FromName != "" {
		from = fmt.Sprintf("%s <%s>", current.FromName, current.FromEmail)
	}
	payload := map[string]any{
		"from":    from,
		"to":      []string{recipient},
		"subject": subject,
		"text":    text,
	}
	if current.ReplyTo != "" {
		payload["reply_to"] = current.ReplyTo
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.resend.com/emails", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+string(current.APIKey))
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrResend, err)
	}
	defer resp.Body.Close()
	respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<16))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var resendErr struct {
			Message string `json:"message"`
		}
		_ = json.Unmarshal(respBody, &resendErr)
		if resendErr.Message != "" {
			return fmt.Errorf("%w: %s", ErrResend, resendErr.Message)
		}
		return fmt.Errorf("%w: status %d", ErrResend, resp.StatusCode)
	}
	return nil
}

func (s *Service) SendTest(ctx context.Context, recipient string) error {
	if err := s.Send(ctx, recipient, "SpectrumDesktop email test", "Resend is configured for SpectrumDesktop. This is a test message."); err != nil {
		return err
	}
	_, _ = s.pool.Exec(ctx, `
		INSERT INTO audit_log (action, subject)
		VALUES ('admin.email.test', $1)
	`, recipient)
	return nil
}

func (s *Service) load(ctx context.Context) (settings, error) {
	var current settings
	var encryptedKey []byte
	err := s.pool.QueryRow(ctx, `
		SELECT api_key_enc, from_email, from_name, reply_to
		FROM email_settings WHERE id = true
	`).Scan(&encryptedKey, &current.FromEmail, &current.FromName, &current.ReplyTo)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return settings{}, nil
		}
		return settings{}, fmt.Errorf("load email settings: %w", err)
	}
	if len(encryptedKey) > 0 {
		current.APIKey, err = s.open(encryptedKey)
		if err != nil {
			return settings{}, fmt.Errorf("decrypt resend key: %w", err)
		}
	}
	return current, nil
}

func (s *Service) sealOptional(value string) ([]byte, error) {
	if strings.TrimSpace(value) == "" {
		return nil, nil
	}
	return s.seal(strings.TrimSpace(value))
}

func (s *Service) seal(value string) ([]byte, error) {
	block, err := aes.NewCipher(s.encryption)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return gcm.Seal(nonce, nonce, []byte(value), nil), nil
}

func (s *Service) open(value []byte) ([]byte, error) {
	block, err := aes.NewCipher(s.encryption)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(value) < gcm.NonceSize() {
		return nil, errors.New("invalid encrypted value")
	}
	return gcm.Open(nil, value[:gcm.NonceSize()], value[gcm.NonceSize():], nil)
}
