package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"forgedesktop/api/internal/signallibrary"
)

func (s *Server) requireSignalLibrary(w http.ResponseWriter, r *http.Request) (string, bool, bool) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return "", false, false
	}
	if s.signalLibrary == nil {
		writeError(w, http.StatusServiceUnavailable, "signal library is unavailable")
		return "", false, false
	}
	return session.UserID, session.Premium, true
}

func (s *Server) handleSignalLibraryList(w http.ResponseWriter, r *http.Request) {
	userID, premium, ok := s.requireSignalLibrary(w, r)
	if !ok {
		return
	}
	query := signallibrary.Query{
		Text:  r.URL.Query().Get("q"),
		AppID: r.URL.Query().Get("appId"),
		Tag:   r.URL.Query().Get("tag"),
	}
	if raw := r.URL.Query().Get("minHz"); raw != "" {
		value, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			writeError(w, http.StatusBadRequest, "minHz must be an integer")
			return
		}
		query.MinHz = &value
	}
	if raw := r.URL.Query().Get("maxHz"); raw != "" {
		value, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			writeError(w, http.StatusBadRequest, "maxHz must be an integer")
			return
		}
		query.MaxHz = &value
	}
	if raw := r.URL.Query().Get("limit"); raw != "" {
		value, err := strconv.Atoi(raw)
		if err != nil {
			writeError(w, http.StatusBadRequest, "limit must be an integer")
			return
		}
		query.Limit = value
	}
	result, err := s.signalLibrary.List(r.Context(), userID, premium, query)
	if err != nil {
		s.writeSignalLibraryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleSignalLibraryCreate(w http.ResponseWriter, r *http.Request) {
	userID, premium, ok := s.requireSignalLibrary(w, r)
	if !ok {
		return
	}
	var input struct {
		SchemaVersion    int             `json:"schemaVersion"`
		SourceAppID      string          `json:"sourceAppId"`
		SourceAppVersion string          `json:"sourceAppVersion"`
		ObservedAt       time.Time       `json:"observedAt"`
		FrequencyHz      int64           `json:"frequencyHz"`
		CenterHz         *int64          `json:"centerHz"`
		SignalType       string          `json:"signalType"`
		Modulation       string          `json:"modulation"`
		BandwidthHz      *int64          `json:"bandwidthHz"`
		Title            string          `json:"title"`
		Notes            string          `json:"notes"`
		Tags             []string        `json:"tags"`
		Metadata         json.RawMessage `json:"metadata"`
	}
	if !decodeJSONLimit(w, r, &input, signallibrary.MaxMetadata+32*1024) {
		return
	}
	entry, err := s.signalLibrary.Create(r.Context(), userID, premium, signallibrary.CreateInput{
		SchemaVersion:    input.SchemaVersion,
		SourceAppID:      input.SourceAppID,
		SourceAppVersion: input.SourceAppVersion,
		ObservedAt:       input.ObservedAt,
		FrequencyHz:      input.FrequencyHz,
		CenterHz:         input.CenterHz,
		SignalType:       input.SignalType,
		Modulation:       input.Modulation,
		BandwidthHz:      input.BandwidthHz,
		Title:            input.Title,
		Notes:            input.Notes,
		Tags:             input.Tags,
		Metadata:         input.Metadata,
	})
	if err != nil {
		s.writeSignalLibraryError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"entry": entry})
}

func (s *Server) handleSignalLibraryGet(w http.ResponseWriter, r *http.Request) {
	userID, _, ok := s.requireSignalLibrary(w, r)
	if !ok {
		return
	}
	entry, err := s.signalLibrary.Get(r.Context(), userID, r.PathValue("id"))
	if err != nil {
		s.writeSignalLibraryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entry": entry})
}

func (s *Server) handleSignalLibraryUpdate(w http.ResponseWriter, r *http.Request) {
	userID, _, ok := s.requireSignalLibrary(w, r)
	if !ok {
		return
	}
	var input struct {
		Title string   `json:"title"`
		Notes string   `json:"notes"`
		Tags  []string `json:"tags"`
	}
	if !decodeJSONLimit(w, r, &input, 32*1024) {
		return
	}
	entry, err := s.signalLibrary.Update(r.Context(), userID, r.PathValue("id"), signallibrary.UpdateInput{
		Title: input.Title,
		Notes: input.Notes,
		Tags:  input.Tags,
	})
	if err != nil {
		s.writeSignalLibraryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entry": entry})
}

func (s *Server) handleSignalLibraryDelete(w http.ResponseWriter, r *http.Request) {
	userID, _, ok := s.requireSignalLibrary(w, r)
	if !ok {
		return
	}
	deleted, err := s.signalLibrary.Delete(r.Context(), userID, r.PathValue("id"))
	if err != nil {
		s.writeSignalLibraryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted": deleted})
}

func (s *Server) writeSignalLibraryError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, signallibrary.ErrInvalid):
		writeError(w, http.StatusBadRequest, "invalid signal library entry")
	case errors.Is(err, signallibrary.ErrNotFound):
		writeError(w, http.StatusNotFound, "signal library entry not found")
	case errors.Is(err, signallibrary.ErrQuotaExceeded):
		writeError(w, http.StatusForbidden, "signal library quota reached")
	case errors.Is(err, signallibrary.ErrAppNotFound):
		writeError(w, http.StatusBadRequest, "source app was not found")
	default:
		writeError(w, http.StatusInternalServerError, "signal library service error")
	}
}
