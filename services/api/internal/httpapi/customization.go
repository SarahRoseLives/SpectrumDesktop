package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"

	"forgedesktop/api/internal/auth"
	"forgedesktop/api/internal/customization"
)

func (s *Server) requirePremiumAccount(w http.ResponseWriter, r *http.Request) (auth.Session, bool) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return auth.Session{}, false
	}
	if !session.Premium {
		writeError(w, http.StatusPaymentRequired, "advanced customization requires an active premium subscription")
		return auth.Session{}, false
	}
	return session, true
}

func (s *Server) handleBackgroundGet(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requirePremiumAccount(w, r)
	if !ok {
		return
	}
	if s.customization == nil {
		writeError(w, http.StatusServiceUnavailable, "customization is unavailable")
		return
	}
	background, found, err := s.customization.GetBackground(r.Context(), session.UserID)
	if err != nil {
		s.writeCustomizationError(w, err)
		return
	}
	if !found {
		writeError(w, http.StatusNotFound, "background not found")
		return
	}
	absolute := filepath.Join(s.cfg.MediaDir, filepath.FromSlash(background.Path))
	file, err := os.Open(absolute)
	if err != nil {
		writeError(w, http.StatusNotFound, "background not found")
		return
	}
	defer file.Close()
	etag := `"` + background.ContentHash + `"`
	w.Header().Set("Content-Type", background.ContentType)
	w.Header().Set("Cache-Control", "private, max-age=86400")
	w.Header().Set("ETag", etag)
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	http.ServeContent(w, r, background.ContentHash, background.UpdatedAt, file)
}

func (s *Server) handleBackgroundUpload(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requirePremiumAccount(w, r)
	if !ok {
		return
	}
	if s.customization == nil {
		writeError(w, http.StatusServiceUnavailable, "customization is unavailable")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, customization.MaxUploadBytes+1024*1024)
	if err := r.ParseMultipartForm(customization.MaxUploadBytes); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "background must be under 10 MB")
			return
		}
		writeError(w, http.StatusBadRequest, "background upload is invalid")
		return
	}
	file, _, err := r.FormFile("background")
	if err != nil {
		writeError(w, http.StatusBadRequest, "background file is required")
		return
	}
	defer file.Close()
	background, err := s.customization.SaveBackground(r.Context(), session.UserID, io.Reader(file))
	if err != nil {
		s.writeCustomizationError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"background":    background,
		"backgroundUrl": "/api/v1/account/background?v=" + background.ContentHash,
	})
}

func (s *Server) handleBackgroundDelete(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requirePremiumAccount(w, r)
	if !ok {
		return
	}
	if s.customization == nil {
		writeError(w, http.StatusServiceUnavailable, "customization is unavailable")
		return
	}
	deleted, err := s.customization.DeleteBackground(r.Context(), session.UserID)
	if err != nil {
		s.writeCustomizationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted": deleted})
}

func (s *Server) handleWorkspacePresets(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requirePremiumAccount(w, r)
	if !ok {
		return
	}
	if s.customization == nil {
		writeError(w, http.StatusServiceUnavailable, "customization is unavailable")
		return
	}
	presets, err := s.customization.ListPresets(r.Context(), session.UserID)
	if err != nil {
		s.writeCustomizationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"presets": presets})
}

func (s *Server) handleCreateWorkspacePreset(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requirePremiumAccount(w, r)
	if !ok {
		return
	}
	if s.customization == nil {
		writeError(w, http.StatusServiceUnavailable, "customization is unavailable")
		return
	}
	var input struct {
		Name   string          `json:"name"`
		Layout json.RawMessage `json:"layout"`
	}
	if !decodeJSONLimit(w, r, &input, 320*1024) {
		return
	}
	preset, err := s.customization.CreatePreset(r.Context(), session.UserID, input.Name, input.Layout)
	if err != nil {
		s.writeCustomizationError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"preset": preset})
}

func (s *Server) handleWorkspacePreset(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requirePremiumAccount(w, r)
	if !ok {
		return
	}
	if s.customization == nil {
		writeError(w, http.StatusServiceUnavailable, "customization is unavailable")
		return
	}
	preset, err := s.customization.GetPreset(r.Context(), session.UserID, r.PathValue("id"))
	if err != nil {
		s.writeCustomizationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"preset": preset})
}

func (s *Server) handleDeleteWorkspacePreset(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requirePremiumAccount(w, r)
	if !ok {
		return
	}
	if s.customization == nil {
		writeError(w, http.StatusServiceUnavailable, "customization is unavailable")
		return
	}
	deleted, err := s.customization.DeletePreset(r.Context(), session.UserID, r.PathValue("id"))
	if err != nil {
		s.writeCustomizationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted": deleted})
}

func (s *Server) writeCustomizationError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, customization.ErrInvalid):
		writeError(w, http.StatusBadRequest, "invalid customization request")
	case errors.Is(err, customization.ErrTooLarge):
		writeError(w, http.StatusRequestEntityTooLarge, "background must be under 10 MB")
	case errors.Is(err, customization.ErrRateLimited):
		writeError(w, http.StatusTooManyRequests, "background upload rate limit reached")
	case errors.Is(err, customization.ErrNotFound):
		writeError(w, http.StatusNotFound, "workspace preset not found")
	case errors.Is(err, customization.ErrPresetLimit):
		writeError(w, http.StatusConflict, "workspace preset limit reached")
	case errors.Is(err, customization.ErrPresetDuplicate):
		writeError(w, http.StatusConflict, "workspace preset name already exists")
	default:
		writeError(w, http.StatusInternalServerError, "customization service error")
	}
}
