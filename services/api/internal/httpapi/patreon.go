package httpapi

import (
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"

	"forgedesktop/api/internal/patreon"
)

func (s *Server) handleAccountPatreon(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.patreon == nil {
		writeError(w, http.StatusServiceUnavailable, "patreon linking is not configured")
		return
	}
	status, err := s.patreon.Status(r.Context(), session.UserID)
	if err != nil {
		s.writePatreonError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, status)
}

func (s *Server) handleAccountPatreonStart(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.patreon == nil {
		writeError(w, http.StatusServiceUnavailable, "patreon linking is not configured")
		return
	}
	target, err := s.patreon.Begin(r.Context(), session.UserID, r.URL.Query().Get("return"))
	if err != nil {
		s.writePatreonError(w, err)
		return
	}
	http.Redirect(w, r, target, http.StatusFound)
}

func (s *Server) handlePatreonCallback(w http.ResponseWriter, r *http.Request) {
	token, ok := s.sessionToken(r)
	if !ok {
		redirectPatreon(w, r, "/", "error")
		return
	}
	session, err := s.auth.LookupSession(r.Context(), token)
	if err != nil || session.Mode != "account" || session.UserID == "" {
		redirectPatreon(w, r, "/", "error")
		return
	}
	if s.patreon == nil {
		redirectPatreon(w, r, "/", "error")
		return
	}
	returnTo, err := s.patreon.Complete(r.Context(), session.UserID, r.URL.Query().Get("state"), r.URL.Query().Get("code"))
	if err != nil {
		status := "error"
		if errors.Is(err, patreon.ErrAlreadyLinked) {
			status = "already-linked"
		}
		slog.Warn("patreon callback failed", "error", err)
		redirectPatreon(w, r, "/", status)
		return
	}
	redirectPatreon(w, r, returnTo, "linked")
}

func (s *Server) handleAccountPatreonDisconnect(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.patreon == nil {
		writeError(w, http.StatusServiceUnavailable, "patreon linking is not configured")
		return
	}
	if err := s.patreon.Disconnect(r.Context(), session.UserID); err != nil {
		s.writePatreonError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleAccountPatreonSync(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.patreon == nil {
		writeError(w, http.StatusServiceUnavailable, "patreon linking is not configured")
		return
	}
	status, err := s.patreon.SyncUser(r.Context(), session.UserID)
	if err != nil {
		s.writePatreonError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, status)
}

func (s *Server) handlePatreonWebhook(w http.ResponseWriter, r *http.Request) {
	if s.patreon == nil {
		writeError(w, http.StatusServiceUnavailable, "patreon is not configured")
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<20))
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "webhook payload is too large")
			return
		}
		writeError(w, http.StatusBadRequest, "could not read webhook")
		return
	}
	if err := s.patreon.HandleWebhook(
		r.Context(),
		body,
		r.Header.Get("X-Patreon-Signature"),
		r.Header.Get("X-Patreon-Event"),
	); err != nil {
		if errors.Is(err, patreon.ErrWebhook) {
			writeError(w, http.StatusUnauthorized, "invalid patreon webhook")
			return
		}
		slog.Warn("patreon webhook failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not process webhook")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleAdminPatreon(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if s.patreon == nil {
		writeError(w, http.StatusServiceUnavailable, "patreon is not configured")
		return
	}
	settings, err := s.patreon.AdminSettings(r.Context())
	if err != nil {
		s.writePatreonError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleAdminPatreonUpdate(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.patreon == nil {
		writeError(w, http.StatusServiceUnavailable, "patreon is not configured")
		return
	}
	var input patreon.SettingsInput
	if !decodeJSON(w, r, &input) {
		return
	}
	settings, err := s.patreon.UpdateSettings(r.Context(), session.UserID, input)
	if err != nil {
		s.writePatreonError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleAdminPatreonCampaigns(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.patreon == nil {
		writeError(w, http.StatusServiceUnavailable, "patreon is not configured")
		return
	}
	var input struct {
		CreatorAccessToken string `json:"creatorAccessToken"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	campaigns, err := s.patreon.ListCampaigns(r.Context(), session.UserID, input.CreatorAccessToken)
	if err != nil {
		s.writePatreonError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, campaigns)
}

func (s *Server) handleAdminPatreonRefreshTiers(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.patreon == nil {
		writeError(w, http.StatusServiceUnavailable, "patreon is not configured")
		return
	}
	settings, err := s.patreon.RefreshTiers(r.Context(), session.UserID)
	if err != nil {
		s.writePatreonError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleAdminPatreonSaveTiers(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.patreon == nil {
		writeError(w, http.StatusServiceUnavailable, "patreon is not configured")
		return
	}
	var input struct {
		TierIDs []string `json:"tierIds"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	settings, err := s.patreon.SaveTiers(r.Context(), session.UserID, input.TierIDs)
	if err != nil {
		s.writePatreonError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleAdminPatreonWebhook(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.patreon == nil {
		writeError(w, http.StatusServiceUnavailable, "patreon is not configured")
		return
	}
	settings, err := s.patreon.EnsureWebhook(r.Context(), session.UserID)
	if err != nil {
		s.writePatreonError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleAdminPatreonSync(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.patreon == nil {
		writeError(w, http.StatusServiceUnavailable, "patreon is not configured")
		return
	}
	result, err := s.patreon.SyncMembers(r.Context(), session.UserID)
	if err != nil {
		s.writePatreonError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) writePatreonError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, patreon.ErrNotConfigured):
		writeError(w, http.StatusServiceUnavailable, "patreon is not configured")
	case errors.Is(err, patreon.ErrAlreadyLinked):
		writeError(w, http.StatusConflict, "that Patreon account is already linked")
	case errors.Is(err, patreon.ErrInvalidState):
		writeError(w, http.StatusBadRequest, "patreon oauth state is invalid or expired")
	case errors.Is(err, patreon.ErrNoTier):
		writeError(w, http.StatusBadRequest, "select at least one Patreon tier")
	case errors.Is(err, patreon.ErrNoCampaigns):
		writeError(w, http.StatusBadRequest, "no Patreon campaigns found for this creator token")
	case errors.Is(err, patreon.ErrIncomplete):
		writeError(w, http.StatusBadRequest, "enter the Patreon client ID, client secret, and campaign ID")
	case errors.Is(err, patreon.ErrWebhook), errors.Is(err, patreon.ErrAPI):
		slog.Warn("patreon request failed", "error", err)
		writeError(w, http.StatusBadGateway, "patreon request failed")
	default:
		slog.Warn("patreon operation failed", "error", err)
		writeError(w, http.StatusInternalServerError, "patreon operation failed")
	}
}

func redirectPatreon(w http.ResponseWriter, r *http.Request, target, status string) {
	target = strings.TrimSpace(target)
	if target == "" {
		target = "/"
	}
	parsed, err := url.Parse(target)
	if err != nil || parsed.IsAbs() || parsed.Host != "" {
		parsed = &url.URL{Path: "/"}
	}
	query := parsed.Query()
	query.Set("patreon", status)
	parsed.RawQuery = query.Encode()
	http.Redirect(w, r, parsed.String(), http.StatusFound)
}
