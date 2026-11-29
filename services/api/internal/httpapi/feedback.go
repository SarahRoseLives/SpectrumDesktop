package httpapi

import (
	"errors"
	"net/http"
	"strconv"

	"forgedesktop/api/internal/feedback"
)

func (s *Server) handleCreateFeedback(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.feedback == nil {
		writeError(w, http.StatusServiceUnavailable, "feedback is unavailable")
		return
	}
	var input feedback.CreateInput
	if !decodeJSON(w, r, &input) {
		return
	}
	report, err := s.feedback.Create(r.Context(), session.UserID, input)
	if err != nil {
		s.writeFeedbackError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"report": report})
}

func (s *Server) handleAccountFeedback(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.feedback == nil {
		writeError(w, http.StatusServiceUnavailable, "feedback is unavailable")
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	reports, err := s.feedback.ListForUser(r.Context(), session.UserID, limit)
	if err != nil {
		s.writeFeedbackError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"reports": reports})
}

func (s *Server) handleAdminFeedback(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if s.feedback == nil {
		writeError(w, http.StatusServiceUnavailable, "feedback is unavailable")
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	reports, err := s.feedback.ListAdmin(r.Context(), r.URL.Query().Get("status"), r.URL.Query().Get("kind"), limit)
	if err != nil {
		s.writeFeedbackError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"reports": reports})
}

func (s *Server) handleAdminFeedbackSummary(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if s.feedback == nil {
		writeError(w, http.StatusServiceUnavailable, "feedback is unavailable")
		return
	}
	summary, err := s.feedback.Summary(r.Context())
	if err != nil {
		s.writeFeedbackError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"summary": summary})
}

func (s *Server) handleAdminFeedbackUpdate(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.feedback == nil {
		writeError(w, http.StatusServiceUnavailable, "feedback is unavailable")
		return
	}
	var input feedback.UpdateInput
	if !decodeJSON(w, r, &input) {
		return
	}
	report, err := s.feedback.UpdateAdmin(r.Context(), session.UserID, r.PathValue("id"), input)
	if err != nil {
		s.writeFeedbackError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"report": report})
}

func (s *Server) writeFeedbackError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, feedback.ErrInvalid):
		writeError(w, http.StatusBadRequest, "invalid feedback request")
	case errors.Is(err, feedback.ErrRateLimited):
		writeError(w, http.StatusTooManyRequests, "feedback rate limit reached")
	case errors.Is(err, feedback.ErrNotFound):
		writeError(w, http.StatusNotFound, "feedback report not found")
	default:
		writeError(w, http.StatusInternalServerError, "feedback service error")
	}
}
