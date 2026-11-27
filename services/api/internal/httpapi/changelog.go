package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"forgedesktop/api/internal/changelog"
)

func (s *Server) handleChangelog(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAccount(w, r); !ok {
		return
	}
	if s.changelog == nil {
		writeError(w, http.StatusServiceUnavailable, "changelog is unavailable")
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	var before time.Time
	if raw := r.URL.Query().Get("before"); raw != "" {
		parsed, err := time.Parse(time.RFC3339Nano, raw)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid changelog cursor")
			return
		}
		before = parsed
	}
	entries, nextCursor, err := s.changelog.List(r.Context(), before, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not load changelog")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": entries, "nextCursor": nextCursor})
}

func (s *Server) handleAdminChangelog(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if s.changelog == nil {
		writeError(w, http.StatusServiceUnavailable, "changelog is unavailable")
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	entries, err := s.changelog.ListAdmin(r.Context(), limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not load changelog")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": entries})
}

func (s *Server) handleAdminChangelogVisibility(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.changelog == nil {
		writeError(w, http.StatusServiceUnavailable, "changelog is unavailable")
		return
	}
	var input struct {
		Hidden bool `json:"hidden"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	if err := s.changelog.SetHidden(r.Context(), session.UserID, r.PathValue("id"), input.Hidden); err != nil {
		s.writeChangelogError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleAdminChangelogDelete(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.changelog == nil {
		writeError(w, http.StatusServiceUnavailable, "changelog is unavailable")
		return
	}
	if err := s.changelog.Delete(r.Context(), session.UserID, r.PathValue("id")); err != nil {
		s.writeChangelogError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) writeChangelogError(w http.ResponseWriter, err error) {
	if errors.Is(err, changelog.ErrEntryNotFound) {
		writeError(w, http.StatusNotFound, "changelog entry not found")
		return
	}
	writeError(w, http.StatusInternalServerError, "changelog service error")
}
