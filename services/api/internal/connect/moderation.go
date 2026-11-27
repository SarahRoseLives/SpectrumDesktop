package connect

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"forgedesktop/api/internal/auth"

	"github.com/jackc/pgx/v5"
)

type Report struct {
	ID         string     `json:"id"`
	ReporterID string     `json:"reporterId"`
	Reporter   string     `json:"reporter"`
	TargetType string     `json:"targetType"`
	TargetID   string     `json:"targetId"`
	Reason     string     `json:"reason"`
	Details    string     `json:"details"`
	Status     string     `json:"status"`
	ReviewedBy string     `json:"reviewedBy,omitempty"`
	ReviewedAt *time.Time `json:"reviewedAt,omitempty"`
	CreatedAt  time.Time  `json:"createdAt"`
}

type ReportInput struct {
	TargetType string `json:"targetType"`
	TargetID   string `json:"targetId"`
	Reason     string `json:"reason"`
	Details    string `json:"details"`
}

func (s *Service) BlockUser(ctx context.Context, session auth.Session, targetID string) error {
	if err := requireVerified(session); err != nil {
		return err
	}
	if !validUUID(targetID) || targetID == session.UserID {
		return ErrInvalid
	}
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE id = $1::uuid)`, targetID).Scan(&exists); err != nil {
		return fmt.Errorf("check block target: %w", err)
	}
	if !exists {
		return ErrNotFound
	}
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO connect_blocks (blocker_id, blocked_id) VALUES ($1::uuid, $2::uuid)
		ON CONFLICT DO NOTHING
	`, session.UserID, targetID); err != nil {
		return fmt.Errorf("block connect user: %w", err)
	}
	return nil
}

func (s *Service) UnblockUser(ctx context.Context, session auth.Session, targetID string) error {
	if !validUUID(targetID) {
		return ErrNotFound
	}
	_, err := s.pool.Exec(ctx, `
		DELETE FROM connect_blocks WHERE blocker_id = $1::uuid AND blocked_id = $2::uuid
	`, session.UserID, targetID)
	if err != nil {
		return fmt.Errorf("unblock connect user: %w", err)
	}
	return nil
}

func (s *Service) CreateReport(ctx context.Context, session auth.Session, input ReportInput) (Report, error) {
	if err := requireVerified(session); err != nil {
		return Report{}, err
	}
	if !s.allow(ctx, "connect.report.create", session.UserID, 10, 24*time.Hour) {
		return Report{}, ErrRateLimited
	}
	if !validUUID(input.TargetID) || (input.TargetType != "message" && input.TargetType != "group" && input.TargetType != "profile") {
		return Report{}, ErrInvalid
	}
	reason := cleanText(input.Reason, 80)
	if reason == "" {
		return Report{}, ErrInvalid
	}
	details := cleanText(input.Details, 1000)
	switch input.TargetType {
	case "message":
		var groupID string
		if err := s.pool.QueryRow(ctx, `SELECT group_id::text FROM connect_messages WHERE id = $1::uuid`, input.TargetID).Scan(&groupID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return Report{}, ErrNotFound
			}
			return Report{}, fmt.Errorf("read report message: %w", err)
		}
		if _, err := s.requireGroupMember(ctx, session, groupID); err != nil {
			return Report{}, ErrNotFound
		}
	case "group":
		if _, err := s.GetGroup(ctx, session, input.TargetID); err != nil {
			return Report{}, ErrNotFound
		}
	case "profile":
		var exists bool
		if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE id = $1::uuid)`, input.TargetID).Scan(&exists); err != nil || !exists {
			return Report{}, ErrNotFound
		}
	}
	var report Report
	err := s.pool.QueryRow(ctx, `
		INSERT INTO connect_reports (reporter_id, target_type, target_id, reason, details)
		VALUES ($1::uuid, $2, $3::uuid, $4, $5)
		RETURNING id::text, created_at
	`, session.UserID, input.TargetType, input.TargetID, reason, details).Scan(&report.ID, &report.CreatedAt)
	if err != nil {
		return Report{}, fmt.Errorf("create connect report: %w", err)
	}
	report.ReporterID = session.UserID
	report.Reporter = session.Name
	report.TargetType = input.TargetType
	report.TargetID = input.TargetID
	report.Reason = reason
	report.Details = details
	report.Status = "open"
	return report, nil
}

func (s *Service) ListReports(ctx context.Context, status string, limit int) ([]Report, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	if status == "" {
		status = "open"
	}
	if status != "open" && status != "resolved" && status != "dismissed" {
		return nil, ErrInvalid
	}
	rows, err := s.pool.Query(ctx, `
		SELECT r.id::text, r.reporter_id::text, u.name, r.target_type, r.target_id::text,
		       r.reason, r.details, r.status, COALESCE(r.reviewed_by::text, ''),
		       r.reviewed_at, r.created_at
		FROM connect_reports r
		JOIN users u ON u.id = r.reporter_id
		WHERE r.status = $1
		ORDER BY r.created_at DESC LIMIT $2
	`, status, limit)
	if err != nil {
		return nil, fmt.Errorf("list connect reports: %w", err)
	}
	defer rows.Close()
	reports := make([]Report, 0)
	for rows.Next() {
		var report Report
		if err := rows.Scan(&report.ID, &report.ReporterID, &report.Reporter, &report.TargetType,
			&report.TargetID, &report.Reason, &report.Details, &report.Status,
			&report.ReviewedBy, &report.ReviewedAt, &report.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan connect report: %w", err)
		}
		reports = append(reports, report)
	}
	return reports, rows.Err()
}

func (s *Service) ResolveReport(ctx context.Context, actorID, reportID, status string) error {
	if (status != "resolved" && status != "dismissed") || !validUUID(reportID) {
		return ErrInvalid
	}
	result, err := s.pool.Exec(ctx, `
		UPDATE connect_reports SET status = $2, reviewed_by = $3::uuid, reviewed_at = now()
		WHERE id = $1::uuid AND status = 'open'
	`, reportID, status, actorID)
	if err != nil {
		return fmt.Errorf("resolve connect report: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrNotFound
	}
	_, _ = s.pool.Exec(ctx, `
		INSERT INTO audit_log (actor_user_id, action, subject)
		VALUES ($1::uuid, 'admin.connect.report_resolve', $2)
	`, actorID, reportID+":"+status)
	return nil
}

func profileMention(name, callsign string) string {
	if strings.TrimSpace(callsign) != "" {
		return callsign
	}
	return name
}
