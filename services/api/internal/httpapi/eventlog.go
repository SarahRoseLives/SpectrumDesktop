package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"forgedesktop/api/internal/eventlog"
)

func (s *Server) requireEventLog(w http.ResponseWriter, r *http.Request) (string, bool, bool) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return "", false, false
	}
	if s.eventLog == nil {
		writeError(w, http.StatusServiceUnavailable, "event viewer is unavailable")
		return "", false, false
	}
	return session.UserID, session.Premium, true
}

func (s *Server) handleEventLogCreate(w http.ResponseWriter, r *http.Request) {
	userID, premium, ok := s.requireEventLog(w, r)
	if !ok {
		return
	}
	if s.eventLogLimit != nil && !s.eventLogLimit.Allow(userID) {
		writeError(w, http.StatusTooManyRequests, "event log rate limit reached")
		return
	}
	var input struct {
		Events []struct {
			SchemaVersion    int             `json:"schemaVersion"`
			SourceAppID      string          `json:"sourceAppId"`
			SourceAppVersion string          `json:"sourceAppVersion"`
			EventType        string          `json:"eventType"`
			Level            string          `json:"level"`
			ObservedAt       time.Time       `json:"observedAt"`
			FrequencyHz      *int64          `json:"frequencyHz"`
			CenterHz         *int64          `json:"centerHz"`
			Channel          string          `json:"channel"`
			Protocol         string          `json:"protocol"`
			Summary          string          `json:"summary"`
			Data             json.RawMessage `json:"data"`
			Raw              string          `json:"raw"`
		} `json:"events"`
	}
	if !decodeJSONLimit(w, r, &input, 512*1024) {
		return
	}
	events := make([]eventlog.CreateInput, 0, len(input.Events))
	for _, entry := range input.Events {
		events = append(events, eventlog.CreateInput{
			SchemaVersion:    entry.SchemaVersion,
			SourceAppID:      entry.SourceAppID,
			SourceAppVersion: entry.SourceAppVersion,
			EventType:        entry.EventType,
			Level:            entry.Level,
			ObservedAt:       entry.ObservedAt,
			FrequencyHz:      entry.FrequencyHz,
			CenterHz:         entry.CenterHz,
			Channel:          entry.Channel,
			Protocol:         entry.Protocol,
			Summary:          entry.Summary,
			Data:             entry.Data,
			Raw:              entry.Raw,
		})
	}
	accepted, err := s.eventLog.CreateBatch(r.Context(), userID, premium, events)
	if err != nil {
		s.writeEventLogError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"accepted": accepted})
}

func (s *Server) handleEventLogList(w http.ResponseWriter, r *http.Request) {
	userID, premium, ok := s.requireEventLog(w, r)
	if !ok {
		return
	}
	query := eventlog.Query{
		Text:  r.URL.Query().Get("q"),
		AppID: r.URL.Query().Get("appId"),
		Level: r.URL.Query().Get("level"),
	}
	for key, target := range map[string]**time.Time{
		"from":   &query.From,
		"to":     &query.To,
		"before": &query.Before,
	} {
		if raw := r.URL.Query().Get(key); raw != "" {
			value, err := time.Parse(time.RFC3339Nano, raw)
			if err != nil {
				writeError(w, http.StatusBadRequest, key+" must be RFC3339")
				return
			}
			*target = &value
		}
	}
	if raw := r.URL.Query().Get("limit"); raw != "" {
		value, err := strconv.Atoi(raw)
		if err != nil {
			writeError(w, http.StatusBadRequest, "limit must be an integer")
			return
		}
		query.Limit = value
	}
	result, err := s.eventLog.List(r.Context(), userID, premium, query)
	if err != nil {
		s.writeEventLogError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleEventLogGet(w http.ResponseWriter, r *http.Request) {
	userID, premium, ok := s.requireEventLog(w, r)
	if !ok {
		return
	}
	event, err := s.eventLog.Get(r.Context(), userID, r.PathValue("id"), premium)
	if err != nil {
		s.writeEventLogError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"event": event})
}

func (s *Server) handleEventLogClear(w http.ResponseWriter, r *http.Request) {
	userID, _, ok := s.requireEventLog(w, r)
	if !ok {
		return
	}
	deleted, err := s.eventLog.Clear(r.Context(), userID)
	if err != nil {
		s.writeEventLogError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted": deleted})
}

func (s *Server) writeEventLogError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, eventlog.ErrInvalid):
		writeError(w, http.StatusBadRequest, "invalid event log entry")
	case errors.Is(err, eventlog.ErrNotFound):
		writeError(w, http.StatusNotFound, "event log entry not found")
	case errors.Is(err, eventlog.ErrAppNotFound):
		writeError(w, http.StatusBadRequest, "source app was not found")
	default:
		writeError(w, http.StatusInternalServerError, "event log service error")
	}
}
