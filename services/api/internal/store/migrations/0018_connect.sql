CREATE TABLE IF NOT EXISTS connect_profiles (
	user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
	callsign text,
	callsign_normalized text,
	grid text,
	bio text NOT NULL DEFAULT '',
	avatar_media_id uuid,
	share_app_activity boolean NOT NULL DEFAULT false,
	share_satellite_activity boolean NOT NULL DEFAULT false,
	share_profile_activity boolean NOT NULL DEFAULT false,
	share_group_activity boolean NOT NULL DEFAULT false,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	CHECK (callsign IS NULL OR length(callsign) BETWEEN 3 AND 16),
	CHECK (grid IS NULL OR length(grid) IN (4, 6, 8)),
	CHECK (length(bio) <= 280)
);

CREATE UNIQUE INDEX IF NOT EXISTS connect_profiles_callsign_idx
	ON connect_profiles (callsign_normalized)
	WHERE callsign_normalized IS NOT NULL;

CREATE TABLE IF NOT EXISTS connect_avatar_media (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	content_hash text NOT NULL,
	path text NOT NULL,
	content_type text NOT NULL,
	bytes integer NOT NULL CHECK (bytes > 0),
	width integer NOT NULL CHECK (width > 0),
	height integer NOT NULL CHECK (height > 0),
	created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS connect_avatar_media_user_idx
	ON connect_avatar_media (user_id, created_at DESC);

ALTER TABLE connect_profiles
	DROP CONSTRAINT IF EXISTS connect_profiles_avatar_media_fk;
ALTER TABLE connect_profiles
	ADD CONSTRAINT connect_profiles_avatar_media_fk
	FOREIGN KEY (avatar_media_id) REFERENCES connect_avatar_media(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS connect_groups (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	slug text NOT NULL,
	name text NOT NULL,
	description text NOT NULL DEFAULT '',
	visibility text NOT NULL CHECK (visibility IN ('public', 'private')),
	owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	archived_at timestamptz,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	CHECK (length(name) BETWEEN 2 AND 64),
	CHECK (length(description) <= 500)
);

CREATE UNIQUE INDEX IF NOT EXISTS connect_groups_slug_idx ON connect_groups (lower(slug));
CREATE INDEX IF NOT EXISTS connect_groups_public_idx
	ON connect_groups (visibility, updated_at DESC)
	WHERE archived_at IS NULL;

CREATE TABLE IF NOT EXISTS connect_group_members (
	group_id uuid NOT NULL REFERENCES connect_groups(id) ON DELETE CASCADE,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	role text NOT NULL CHECK (role IN ('owner', 'moderator', 'member')),
	last_read_event_id bigint NOT NULL DEFAULT 0,
	joined_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS connect_group_members_user_idx
	ON connect_group_members (user_id, joined_at DESC);
CREATE INDEX IF NOT EXISTS connect_group_members_role_idx
	ON connect_group_members (group_id, role);

CREATE TABLE IF NOT EXISTS connect_group_invites (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	group_id uuid NOT NULL REFERENCES connect_groups(id) ON DELETE CASCADE,
	created_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	token_hash bytea NOT NULL UNIQUE,
	expires_at timestamptz NOT NULL,
	used_at timestamptz,
	used_by uuid REFERENCES users(id) ON DELETE SET NULL,
	revoked_at timestamptz,
	created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS connect_group_invites_group_idx
	ON connect_group_invites (group_id, created_at DESC);

CREATE TABLE IF NOT EXISTS connect_messages (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	group_id uuid NOT NULL REFERENCES connect_groups(id) ON DELETE CASCADE,
	author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	body text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	edited_at timestamptz,
	deleted_at timestamptz,
	CHECK (length(body) BETWEEN 1 AND 2000)
);

CREATE INDEX IF NOT EXISTS connect_messages_group_idx
	ON connect_messages (group_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS connect_activity (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	app_id text,
	kind text NOT NULL,
	subject_key text NOT NULL,
	payload jsonb NOT NULL DEFAULT '{}'::jsonb,
	scope text NOT NULL DEFAULT 'community' CHECK (scope IN ('private', 'community', 'group')),
	group_id uuid REFERENCES connect_groups(id) ON DELETE CASCADE,
	dedupe_key text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS connect_activity_dedupe_idx
	ON connect_activity (user_id, dedupe_key);
CREATE INDEX IF NOT EXISTS connect_activity_community_idx
	ON connect_activity (created_at DESC, id DESC)
	WHERE scope = 'community';
CREATE INDEX IF NOT EXISTS connect_activity_user_idx
	ON connect_activity (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS connect_activity_group_idx
	ON connect_activity (group_id, created_at DESC, id DESC)
	WHERE group_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS connect_blocks (
	blocker_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	created_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (blocker_id, blocked_id),
	CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS connect_blocks_blocked_idx ON connect_blocks (blocked_id);

CREATE TABLE IF NOT EXISTS connect_reports (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	target_type text NOT NULL CHECK (target_type IN ('message', 'group', 'profile')),
	target_id uuid NOT NULL,
	reason text NOT NULL,
	details text NOT NULL DEFAULT '',
	status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
	reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
	reviewed_at timestamptz,
	created_at timestamptz NOT NULL DEFAULT now(),
	CHECK (length(reason) BETWEEN 1 AND 80),
	CHECK (length(details) <= 1000)
);

CREATE INDEX IF NOT EXISTS connect_reports_open_idx
	ON connect_reports (status, created_at DESC);

CREATE TABLE IF NOT EXISTS connect_events (
	id bigserial PRIMARY KEY,
	event_type text NOT NULL,
	scope_type text NOT NULL CHECK (scope_type IN ('user', 'group', 'community')),
	scope_id uuid,
	entity_type text NOT NULL,
	entity_id uuid NOT NULL,
	payload jsonb NOT NULL DEFAULT '{}'::jsonb,
	created_at timestamptz NOT NULL DEFAULT now(),
	CHECK ((scope_type = 'community' AND scope_id IS NULL) OR (scope_type <> 'community' AND scope_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS connect_events_scope_idx
	ON connect_events (scope_type, scope_id, id);
CREATE INDEX IF NOT EXISTS connect_events_created_idx
	ON connect_events (created_at);
