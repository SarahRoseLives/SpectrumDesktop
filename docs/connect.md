# Spectrum Connect

Spectrum Connect is the group-centered community application for SpectrumDesktop. It is a catalog app, not a built-in shell surface.

Status: v1 specification approved on 2026-11-27. The v1 core is implemented and published as an admin-only candidate in release 33; it is not promoted to all users. See `docs/status.md` for live state.

## Product decisions

Connect is free for all accounts. Verified email is required for writes.

Groups are the primary experience. The primary navigation is:

1. My Groups
2. Discover Groups
3. Group Conversations
4. Group Activity
5. My Profile

The general community activity feed is secondary to group discovery, group conversations, and group activity.

Explicitly out of scope for v1:

- Direct messages
- Chat attachments
- Typing indicators
- Voice/video
- Online presence
- Follower graph
- Callsign verification

## Profiles

- Display name comes from the account.
- Callsign is optional, unique, case-insensitive, normalized uppercase, 3-16 letters/numbers/slashes, and self-reported/unverified.
- Maidenhead grid is optional and supports 4, 6, or 8 characters.
- Bio is plain text up to 280 characters.
- Avatar is optional. Accept JPEG/PNG up to 2 MB, decode and re-encode to 256x256 JPEG, strip metadata, and fall back to initials.
- Activity preferences are private by default and independent of group participation.
- Profiles, callsigns, grid locators, and public-group member lists are visible to signed-in users. Private-group membership is members-only.

## Groups

Public groups are listed, searchable, and immediately joinable by verified accounts. Private groups are unlisted, invite-only, and return a uniform not-found response to non-members.

- Verified accounts may own up to 3 groups; admins are unlimited.
- Group name and description are editable by the owner.
- Visibility is immutable after creation in v1.
- Invitations are private-group-only, hashed, single-use, expiring, and revocable.
- Group details are returned only after successful invitation redemption.
- Private groups must not be enumerable through search, IDs, member IDs, invitation IDs, counts, or error differences.

### Roles and permissions

| Operation | Owner | Moderator | Member | Verified non-member | Admin |
| --- | --- | --- | --- | --- | --- |
| View public group details/members | yes | yes | yes | yes | yes |
| View private group details/members | yes | yes | yes | no, uniform 404 | yes |
| Join public group | n/a | n/a | n/a | yes | yes |
| Redeem private invite | n/a | n/a | n/a | yes | yes |
| Leave group | transfer/archive first | yes | yes | n/a | n/a |
| Edit name/description | yes | no | no | no | yes |
| Change visibility | no, immutable in v1 | no | no | no | no |
| Transfer ownership | yes | no | no | no | no |
| Promote/demote moderator | yes | no | no | no | no |
| Remove ordinary member | yes | yes | no | no | yes |
| Remove moderator | yes | no | no | no | yes |
| Create/revoke private invites | yes | yes | no | no | yes |
| Delete any message | yes | yes | no | no | yes |
| Edit/delete own message | yes | yes | yes | no | yes |
| View conversation/activity | yes | yes | yes | no | yes |
| Archive group | yes | no | no | no | yes |

Ownership transfer is only to a member; the former owner becomes a moderator unless they leave. Moderators cannot remove the owner or other moderators.

## Conversations

- Group text chat only.
- Plain text 1-2000 characters, no HTML or Markdown.
- Safe linkification for `http`/`https` only.
- Paginated history, edit/delete own messages, moderators/owners delete any message.
- Unread state tracks the last-read durable event.
- Blocked users' messages are hidden from the blocker; mentions are suppressed.

## Activity

Activity is private by default and opt-in by category. Participation works with every category disabled.

Categories and sharing previews must state exactly what is shared:

| Category | Example | Shared fields |
| --- | --- | --- |
| App launches | Opened Predict | app id, display name |
| Satellite tracking | Started tracking ISS (ZARYA); completed a pass of SO-50 | action, satellite name, NORAD id |
| Profile updates | Updated profile | change flag only |
| Group membership | Joined group APRS | group name; private groups remain group-only |

Never expose exact coordinates, Maidenhead grid, observer location, pass maximum elevation, radio frequencies, equipment details, or serial numbers through automatic activity.

Allowed event kinds:

- `app.launched`
- `satellite.tracked`
- `satellite.pass_completed`
- `profile.updated`
- `group.joined`
- `group.left`

Events use fixed schemas and server-generated summaries. Apps cannot supply display text. Future apps use the same validated interface.

Confirmed throttles and dedupe:

- `app.launched`: one per user/app per 30 minutes; max 10/day.
- `satellite.tracked`: one per user/satellite per 24 hours.
- `satellite.pass_completed`: one per user/satellite per 3 hours.
- `profile.updated`: one per user per 6 hours.
- `group.joined` / `group.left`: short-window dedupe plus group write limits.
- Global cap: 50 activity events per user per 24 hours.

Dedupe key: `(user_id, kind, subject_key, time_bucket)` or equivalent transactional check. Users can delete entries and clear history.

Surfaces:

- My Profile: complete history, including private entries.
- Group Activity: group-scoped events plus opted-in member activity visible to members.
- Community Activity: secondary signed-in feed of opted-in activity.
- Activity history retention: 90 days.

## Realtime delivery

Server-Sent Events provide live updates. PostgreSQL `LISTEN/NOTIFY` provides cross-instance wake-ups only.

- Notifications are wake-up signals; persisted events are the source of truth.
- In-memory fan-out is only a connected-client optimization.
- `connect_events` stores durable, monotonically increasing `event_id` values (bigint, serialized as strings in JavaScript).
- Events have type, scope, entity reference, and creation time.
- Clients process ascending event IDs; IDs are gap-tolerant, not contiguous.
- Per-group message order follows durable event order.
- Bootstrap returns the high-water event ID. Reconnect uses `Last-Event-ID`, with an `after` query for initial recovery.
- Replay is authorization-filtered: private-group events only to members, private activity only to its owner.
- Delivery events are retained 7 days. If a cursor predates retention or replay is unavailable, send `stream.reset`; clients reload bootstrap, active conversation, and activity.
- Clients dedupe by event ID; message/activity mutations are idempotent.
- SSE reconnects automatically. After repeated failure or 30 seconds, poll `connect/sync?after=<cursor>` every 5 seconds until SSE recovers.
- PostgreSQL notification payloads contain only a minimal event identifier. Each API instance fetches the persisted event and fans out.
- Blue/green switches and API restarts must not lose events.

## Architecture

- App: `apps/connect-app`, id `connect`, version `0.1.0`, category `social`.
- Backend: `services/api/internal/connect`.
- Migrations: start at `0018`.
- Media: `FORGE_MEDIA_DIR` for avatars; backup/restore includes Connect media.
- Add `social` to shell and API categories.
- Admin app gets Connect moderation.
- Publish as an admin-only candidate; promote after two-account QA and gradual rollout.

### API origin and CORS

Connect runs on the app origin while the API is on the apex origin.

- Exact-origin CORS with credentials for `/api/v1/connect/*`.
- Add the app origin to `FORGE_ALLOWED_ORIGINS`.
- `Access-Control-Allow-Credentials: true`, `Vary: Origin`, explicit methods/headers, and `OPTIONS`.
- Cookie auth only; never put session tokens in URLs.
- Keep app origin on the SpectrumDesktop site for SameSite=Lax cookies.
- Configure Caddy to stream SSE without buffering.
- Preserve existing CSP, CORP, COOP/COEP, and deployment requirements.

## Data model

- `connect_profiles`: user, callsign, normalized callsign, grid, bio, avatar media, activity preferences.
- `connect_groups`: id, slug, name, description, visibility, owner, archived.
- `connect_group_members`: group, user, role, last-read event, joined.
- `connect_group_invites`: hashed token, inviter, expiry, single-use, revoked.
- `connect_messages`: group, author, body, timestamps, deletion.
- `connect_activity`: actor, app, kind, payload, visibility, created.
- `connect_blocks`: blocker, blocked.
- `connect_reports`: reporter, target, reason, status, reviewer.
- `connect_avatar_media`: content hash, dimensions, MIME, path.
- `connect_events`: durable event log.

## API surface

Profiles and activity:

- `GET /api/v1/connect/bootstrap`
- `GET/PUT /api/v1/connect/profile`
- `POST/DELETE /api/v1/connect/profile/avatar`
- `GET /api/v1/connect/activity?scope=community|me`
- `POST /api/v1/connect/activity`
- `DELETE /api/v1/connect/activity/{id}`
- `DELETE /api/v1/connect/activity`
- `GET /api/v1/connect/sync?after=<eventId>`
- `GET /api/v1/connect/stream`

Groups and discovery:

- `GET /api/v1/connect/groups?view=mine|discover&query=&sort=&cursor=`
- `POST /api/v1/connect/groups`
- `GET /api/v1/connect/groups/{id}`
- `PATCH /api/v1/connect/groups/{id}`
- `GET /api/v1/connect/groups/{id}/members?cursor=`
- `POST /api/v1/connect/groups/{id}/join`
- `POST /api/v1/connect/groups/{id}/leave`
- `POST /api/v1/connect/groups/{id}/read`
- `POST /api/v1/connect/groups/{id}/transfer`
- `POST /api/v1/connect/groups/{id}/archive`
- `PATCH /api/v1/connect/groups/{id}/members/{userId}`
- `DELETE /api/v1/connect/groups/{id}/members/{userId}`
- `GET/POST /api/v1/connect/groups/{id}/invites`
- `DELETE /api/v1/connect/groups/{id}/invites/{inviteId}`
- `POST /api/v1/connect/invites/redeem`

Conversations and group activity:

- `GET/POST /api/v1/connect/groups/{id}/messages`
- `PATCH/DELETE /api/v1/connect/messages/{id}`
- `GET /api/v1/connect/groups/{id}/activity?cursor=`

Moderation:

- `POST /api/v1/connect/reports`
- `POST/DELETE /api/v1/connect/blocks/{userId}`
- Admin report/removal/archive endpoints under `/api/v1/admin/connect/...`

## Local development

Use `http://127.0.0.1:5173` for the shell and keep the default app origin `http://127.0.0.1:8080`. The SvelteKit dev server redirects `localhost:5173` to `127.0.0.1:5173`; mixing hosts makes the app-origin API requests omit the host-scoped session cookie and Connect reports `no active session`.

## Security and moderation

- Verified email for group creation, messages, reports, invitations, and uploads.
- Shared PostgreSQL rate limits for writes.
- One SSE connection per account by default.
- Avatar validation and metadata stripping; reject SVG/GIF.
- Text-only message rendering; safe linkification.
- Private groups excluded from search, counts, feeds, and member enumeration.
- Hashed single-use invite tokens.
- Users can report messages/profiles/groups and block users.
- Owners/moderators/admins can remove messages under the permissions matrix.
- Admins archive groups, remove messages, resolve reports; actions audited.
- Account deletion cascades through Connect rows and avatar ownership.
- Suspended accounts cannot write.
- Load-test SSE before gradual rollout.

## Delivery plan

1. Product specification, data model, CORS/SSE spike, media/backup decision.
2. Profiles, group discovery/management, memberships, roles, invitations, redemption.
3. Group messages, pagination, unread, durable event IDs, SSE replay, reconnect.
4. Activity preferences, previews, allowlist, throttling, server events, Predict integration.
5. Connect app UI with group-first navigation.
6. Reporting, blocking, admin moderation, audit.
7. Avatar uploads, backup/restore, multi-account E2E.
8. Admin-only candidate, two-account QA, gradual rollout.

## Confirmed decisions

- Opted-in activity is visible to the signed-in community.
- Group Activity includes group-scoped events and opted-in member activity visible to members.
- Visibility is immutable after creation.
- Moderators create/revoke private invitations and remove ordinary members; not owners or other moderators.
- Former owner becomes moderator.
- Delivery events retained 7 days; activity 90 days.
- Throttles above are confirmed.
- Private group details only after redemption.
- Public profiles/callsigns/grids/member lists visible to signed-in users; private membership members-only.
