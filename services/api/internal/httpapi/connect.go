package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"forgedesktop/api/internal/connect"
)

func (s *Server) handleConnectBootstrap(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	profile, err := s.connect.GetProfile(r.Context(), session)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	groups, err := s.connect.ListGroups(r.Context(), session, "mine", "", "active", "", 50)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	cursor, err := s.connect.HighWater(r.Context())
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"profile":     profile,
		"groups":      groups,
		"eventCursor": fmt.Sprintf("%d", cursor),
		"serverNow":   time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleConnectProfile(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	profile, err := s.connect.GetProfile(r.Context(), session)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": profile})
}

func (s *Server) handleConnectUpdateProfile(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	var input connect.ProfileInput
	if !decodeJSON(w, r, &input) {
		return
	}
	profile, err := s.connect.UpdateProfile(r.Context(), session, input)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": profile})
}

func (s *Server) handleConnectUploadAvatar(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4<<20)
	if err := r.ParseMultipartForm(4 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "avatar must be a JPEG or PNG under 2 MB")
		return
	}
	file, _, err := r.FormFile("avatar")
	if err != nil {
		writeError(w, http.StatusBadRequest, "avatar file is required")
		return
	}
	defer file.Close()
	profile, err := s.connect.UploadAvatar(r.Context(), session, file)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": profile})
}

func (s *Server) handleConnectDeleteAvatar(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	profile, err := s.connect.DeleteAvatar(r.Context(), session)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": profile})
}

func (s *Server) handleConnectUserProfile(w http.ResponseWriter, r *http.Request) {
	_, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	profile, err := s.connect.GetUserProfile(r.Context(), r.PathValue("id"))
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": profile})
}

func (s *Server) handleConnectAvatar(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAccount(w, r); !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	avatar, err := s.connect.AvatarFile(r.Context(), r.PathValue("id"))
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	if r.Header.Get("If-None-Match") == avatar.ETag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	file, err := os.Open(avatar.Path)
	if err != nil {
		writeError(w, http.StatusNotFound, "avatar not found")
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not read avatar")
		return
	}
	w.Header().Set("Content-Type", avatar.ContentType)
	w.Header().Set("Cache-Control", "private, max-age=300, must-revalidate")
	w.Header().Set("ETag", avatar.ETag)
	w.Header().Set("Cross-Origin-Resource-Policy", "cross-origin")
	http.ServeContent(w, r, info.Name(), info.ModTime(), file)
}

func (s *Server) handleConnectGroups(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	view := r.URL.Query().Get("view")
	if view != "mine" {
		view = "discover"
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	groups, err := s.connect.ListGroups(r.Context(), session, view, r.URL.Query().Get("query"), r.URL.Query().Get("sort"), r.URL.Query().Get("cursor"), limit)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"groups": groups})
}

func (s *Server) handleConnectCreateGroup(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	var input connect.GroupInput
	if !decodeJSON(w, r, &input) {
		return
	}
	group, err := s.connect.CreateGroup(r.Context(), session, input)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"group": group})
}

func (s *Server) handleConnectGroup(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	group, err := s.connect.GetGroup(r.Context(), session, r.PathValue("id"))
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"group": group})
}

func (s *Server) handleConnectUpdateGroup(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	var input connect.GroupUpdate
	if !decodeJSON(w, r, &input) {
		return
	}
	group, err := s.connect.UpdateGroup(r.Context(), session, r.PathValue("id"), input)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"group": group})
}

func (s *Server) handleConnectMembers(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	members, err := s.connect.ListMembers(r.Context(), session, r.PathValue("id"))
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"members": members})
}

func (s *Server) handleConnectJoinGroup(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	group, err := s.connect.JoinGroup(r.Context(), session, r.PathValue("id"))
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"group": group})
}

func (s *Server) handleConnectLeaveGroup(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	if err := s.connect.LeaveGroup(r.Context(), session, r.PathValue("id")); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleConnectMarkRead(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	var input struct {
		EventID int64 `json:"eventId"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	if err := s.connect.MarkGroupRead(r.Context(), session, r.PathValue("id"), input.EventID); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleConnectTransferGroup(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	var input struct {
		UserID string `json:"userId"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	if err := s.connect.TransferOwnership(r.Context(), session, r.PathValue("id"), input.UserID); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleConnectArchiveGroup(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	if err := s.connect.ArchiveGroup(r.Context(), session, r.PathValue("id")); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleConnectMemberRole(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	var input struct {
		Role string `json:"role"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	if err := s.connect.SetMemberRole(r.Context(), session, r.PathValue("id"), r.PathValue("userId"), input.Role); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleConnectRemoveMember(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	if err := s.connect.RemoveMember(r.Context(), session, r.PathValue("id"), r.PathValue("userId")); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleConnectInvites(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	invites, err := s.connect.ListInvites(r.Context(), session, r.PathValue("id"))
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"invites": invites})
}

func (s *Server) handleConnectCreateInvite(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	invite, err := s.connect.CreateInvite(r.Context(), session, r.PathValue("id"))
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"invite": invite})
}

func (s *Server) handleConnectRevokeInvite(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	if err := s.connect.RevokeInvite(r.Context(), session, r.PathValue("id"), r.PathValue("inviteId")); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleConnectRedeemInvite(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	var input struct {
		Token string `json:"token"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	group, err := s.connect.RedeemInvite(r.Context(), session, input.Token)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"group": group})
}

func (s *Server) handleConnectMessages(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	messages, err := s.connect.ListMessages(r.Context(), session, r.PathValue("id"), r.URL.Query().Get("before"), limit)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	for left, right := 0, len(messages)-1; left < right; left, right = left+1, right-1 {
		messages[left], messages[right] = messages[right], messages[left]
	}
	writeJSON(w, http.StatusOK, map[string]any{"messages": messages})
}

func (s *Server) handleConnectCreateMessage(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	var input struct {
		Body string `json:"body"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	message, err := s.connect.CreateMessage(r.Context(), session, r.PathValue("id"), input.Body)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"message": message})
}

func (s *Server) handleConnectUpdateMessage(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	var input struct {
		Body string `json:"body"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	message, err := s.connect.UpdateMessage(r.Context(), session, r.PathValue("id"), input.Body)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"message": message})
}

func (s *Server) handleConnectDeleteMessage(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	if err := s.connect.DeleteMessage(r.Context(), session, r.PathValue("id")); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleConnectActivity(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	activities, err := s.connect.ListActivity(r.Context(), session, r.URL.Query().Get("scope"), "", r.URL.Query().Get("before"), limit)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"activity": activities})
}

func (s *Server) handleConnectGroupActivity(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	activities, err := s.connect.ListActivity(r.Context(), session, "group", r.PathValue("id"), r.URL.Query().Get("before"), limit)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"activity": activities})
}

func (s *Server) handleConnectPublishActivity(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	var input connect.ActivityInput
	if !decodeJSON(w, r, &input) {
		return
	}
	activity, err := s.connect.PublishActivity(r.Context(), session, input)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	if activity == nil {
		writeJSON(w, http.StatusOK, map[string]any{"activity": nil, "deduplicated": true})
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"activity": activity})
}

func (s *Server) handleConnectDeleteActivity(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	if err := s.connect.DeleteActivity(r.Context(), session, r.PathValue("id")); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleConnectClearActivity(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	if err := s.connect.ClearActivity(r.Context(), session); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleConnectCreateReport(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	var input connect.ReportInput
	if !decodeJSON(w, r, &input) {
		return
	}
	report, err := s.connect.CreateReport(r.Context(), session, input)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"report": report})
}

func (s *Server) handleConnectBlock(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	if err := s.connect.BlockUser(r.Context(), session, r.PathValue("userId")); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleConnectUnblock(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	if err := s.connect.UnblockUser(r.Context(), session, r.PathValue("userId")); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleConnectSync(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	after := connectAfter(r)
	floor, err := s.connect.ReplayFloor(r.Context())
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	if after > 0 && (floor == 0 || after < floor-1) {
		high, _ := s.connect.HighWater(r.Context())
		writeJSON(w, http.StatusOK, map[string]any{"events": []connect.Event{}, "reset": true, "eventCursor": fmt.Sprintf("%d", high)})
		return
	}
	events, err := s.connect.EventsAfter(r.Context(), session, after, 200)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	high, _ := s.connect.HighWater(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{"events": events, "reset": false, "eventCursor": fmt.Sprintf("%d", high)})
}

func (s *Server) handleConnectStream(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "streaming is unavailable")
		return
	}
	controller := http.NewResponseController(w)
	_ = controller.SetWriteDeadline(time.Time{})
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	_, _ = io.WriteString(w, ": connected\n\n")
	flusher.Flush()
	after := connectAfter(r)
	high, err := s.connect.HighWater(r.Context())
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	if after == 0 {
		after = high
	}
	floor, err := s.connect.ReplayFloor(r.Context())
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	if after > 0 && (floor == 0 || after < floor-1) {
		_, _ = io.WriteString(w, "event: stream.reset\ndata: {\"reason\":\"replay_expired\"}\n\n")
		flusher.Flush()
		return
	}
	wake, unsubscribe := s.connect.Broker().Subscribe()
	defer unsubscribe()
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		events, err := s.connect.EventsAfter(r.Context(), session, after, 200)
		if err != nil {
			return
		}
		for _, event := range events {
			body, err := json.Marshal(event)
			if err != nil {
				continue
			}
			_, _ = fmt.Fprintf(w, "id: %s\nevent: connect\ndata: %s\n\n", event.ID, body)
			after, _ = strconv.ParseInt(event.ID, 10, 64)
		}
		if len(events) > 0 {
			flusher.Flush()
			continue
		}
		select {
		case <-r.Context().Done():
			return
		case <-wake:
			continue
		case <-ticker.C:
			_, _ = io.WriteString(w, ": keepalive\n\n")
			flusher.Flush()
		}
	}
}

func (s *Server) handleAdminConnectReports(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	reports, err := s.connect.ListReports(r.Context(), r.URL.Query().Get("status"), limit)
	if err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"reports": reports})
}

func (s *Server) handleAdminConnectResolveReport(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	var input struct {
		Status string `json:"status"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	if err := s.connect.ResolveReport(r.Context(), session.UserID, r.PathValue("id"), input.Status); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleAdminConnectDeleteMessage(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	if err := s.connect.DeleteMessage(r.Context(), session, r.PathValue("id")); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleAdminConnectArchiveGroup(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.connect == nil {
		writeError(w, http.StatusServiceUnavailable, "connect is unavailable")
		return
	}
	if err := s.connect.ArchiveGroup(r.Context(), session, r.PathValue("id")); err != nil {
		s.writeConnectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func connectAfter(r *http.Request) int64 {
	raw := strings.TrimSpace(r.Header.Get("Last-Event-ID"))
	if raw == "" {
		raw = strings.TrimSpace(r.URL.Query().Get("after"))
	}
	value, _ := strconv.ParseInt(raw, 10, 64)
	if value < 0 {
		return 0
	}
	return value
}

func (s *Server) writeConnectError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, connect.ErrNotFound):
		writeError(w, http.StatusNotFound, "not found")
	case errors.Is(err, connect.ErrForbidden), errors.Is(err, connect.ErrEmailNotVerified):
		writeError(w, http.StatusForbidden, err.Error())
	case errors.Is(err, connect.ErrInvalid):
		writeError(w, http.StatusBadRequest, "invalid connect request")
	case errors.Is(err, connect.ErrConflict):
		writeError(w, http.StatusConflict, "connect resource conflict")
	case errors.Is(err, connect.ErrRateLimited):
		writeError(w, http.StatusTooManyRequests, "connect rate limit reached")
	case errors.Is(err, connect.ErrOwnerMustTransfer):
		writeError(w, http.StatusConflict, err.Error())
	default:
		writeError(w, http.StatusInternalServerError, "connect service error")
	}
}
