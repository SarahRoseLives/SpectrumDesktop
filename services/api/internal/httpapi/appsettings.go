package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"

	"forgedesktop/api/internal/appsettings"
)

func (s *Server) requireAppSettingsPremium(w http.ResponseWriter, r *http.Request) (string, bool) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return "", false
	}
	if !session.Premium {
		writeError(w, http.StatusPaymentRequired, "an active premium subscription is required for app settings sync")
		return "", false
	}
	if s.appSettings == nil {
		writeError(w, http.StatusServiceUnavailable, "app settings are unavailable")
		return "", false
	}
	return session.UserID, true
}

func (s *Server) handleAppSettingsList(w http.ResponseWriter, r *http.Request) {
	userID, ok := s.requireAppSettingsPremium(w, r)
	if !ok {
		return
	}
	items, err := s.appSettings.List(r.Context(), userID)
	if err != nil {
		s.writeAppSettingsError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"settings": items})
}

func (s *Server) handleAppSettingsGet(w http.ResponseWriter, r *http.Request) {
	userID, ok := s.requireAppSettingsPremium(w, r)
	if !ok {
		return
	}
	settings, found, err := s.appSettings.Get(r.Context(), userID, r.PathValue("appId"))
	if err != nil {
		s.writeAppSettingsError(w, err)
		return
	}
	if !found {
		writeJSON(w, http.StatusOK, map[string]any{"settings": nil})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"settings": settings})
}

func (s *Server) handleAppSettingsPut(w http.ResponseWriter, r *http.Request) {
	userID, ok := s.requireAppSettingsPremium(w, r)
	if !ok {
		return
	}
	var input struct {
		SchemaVersion int             `json:"schemaVersion"`
		Data          json.RawMessage `json:"data"`
	}
	if !decodeJSONLimit(w, r, &input, appsettings.MaxDataBytes+16*1024) {
		return
	}
	settings, err := s.appSettings.Put(
		r.Context(), userID, r.PathValue("appId"), input.SchemaVersion, input.Data,
	)
	if err != nil {
		s.writeAppSettingsError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"settings": settings})
}

func (s *Server) handleAppSettingsDelete(w http.ResponseWriter, r *http.Request) {
	userID, ok := s.requireAppSettingsPremium(w, r)
	if !ok {
		return
	}
	found, err := s.appSettings.Delete(r.Context(), userID, r.PathValue("appId"))
	if err != nil {
		s.writeAppSettingsError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted": found})
}

func (s *Server) writeAppSettingsError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, appsettings.ErrInvalid):
		writeError(w, http.StatusBadRequest, "invalid app settings")
	case errors.Is(err, appsettings.ErrTooLarge):
		writeError(w, http.StatusRequestEntityTooLarge, "app settings are too large")
	case errors.Is(err, appsettings.ErrAppNotFound):
		writeError(w, http.StatusNotFound, "app not found")
	default:
		writeError(w, http.StatusInternalServerError, "app settings service error")
	}
}
