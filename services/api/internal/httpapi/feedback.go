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

func (s *Server) handleAccountFeedbackMessage(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	s.feedbackMessage(w, r, func(reportID, body string) (feedback.Message, error) {
		return s.feedback.AddReporterMessage(r.Context(), session.UserID, reportID, body)
	})
}

func (s *Server) handleAdminFeedbackMessage(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	s.feedbackMessage(w, r, func(reportID, body string) (feedback.Message, error) {
		return s.feedback.AddAdminMessage(r.Context(), session.UserID, reportID, body)
	})
}

func (s *Server) feedbackMessage(w http.ResponseWriter, r *http.Request, add func(string, string) (feedback.Message, error)) {
	if s.feedback == nil {
		writeError(w, http.StatusServiceUnavailable, "feedback is unavailable")
		return
	}
	var input struct {
		Body string `json:"body"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	message, err := add(r.PathValue("id"), input.Body)
	if err != nil {
		s.writeFeedbackError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"message": message})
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
	case errors.Is(err, feedback.ErrClosed):
		writeError(w, http.StatusConflict, "feedback report is closed")
	default:
		writeError(w, http.StatusInternalServerError, "feedback service error")
	}
}
