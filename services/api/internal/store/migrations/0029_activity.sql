CREATE TABLE IF NOT EXISTS activity_presence (
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
	client_id text NOT NULL,
	first_seen_at timestamptz NOT NULL DEFAULT now(),
	last_heartbeat_at timestamptz NOT NULL DEFAULT now(),
	last_active_at timestamptz NOT NULL DEFAULT now(),
	visibility text NOT NULL DEFAULT 'visible' CHECK (visibility IN ('visible', 'hidden')),
	workspace smallint NOT NULL DEFAULT 1 CHECK (workspace BETWEEN 1 AND 9),
	active_app_id text,
	active_window_id text,
	open_app_count integer NOT NULL DEFAULT 0,
	user_agent text,
	device text NOT NULL DEFAULT 'unknown',
	PRIMARY KEY (session_id, client_id)
);

CREATE INDEX IF NOT EXISTS activity_presence_heartbeat_idx
	ON activity_presence (last_heartbeat_at DESC);
CREATE INDEX IF NOT EXISTS activity_presence_user_idx
	ON activity_presence (user_id, last_heartbeat_at DESC);

CREATE TABLE IF NOT EXISTS activity_app_sessions (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	session_id uuid REFERENCES sessions(id) ON DELETE SET NULL,
	client_id text NOT NULL,
	window_id text NOT NULL,
	app_id text NOT NULL,
	workspace smallint NOT NULL DEFAULT 1 CHECK (workspace BETWEEN 1 AND 9),
	opened_at timestamptz NOT NULL DEFAULT now(),
	last_seen_at timestamptz NOT NULL DEFAULT now(),
	closed_at timestamptz,
	device text NOT NULL DEFAULT 'unknown',
	focused_seconds bigint NOT NULL DEFAULT 0 CHECK (focused_seconds >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS activity_app_sessions_open_idx
	ON activity_app_sessions (session_id, client_id, window_id)
	WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS activity_app_sessions_user_idx
	ON activity_app_sessions (user_id, opened_at DESC);
CREATE INDEX IF NOT EXISTS activity_app_sessions_app_idx
	ON activity_app_sessions (app_id, opened_at DESC);
CREATE INDEX IF NOT EXISTS activity_app_sessions_open_query_idx
	ON activity_app_sessions (user_id, closed_at, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS activity_user_daily (
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	day date NOT NULL,
	first_seen_at timestamptz NOT NULL DEFAULT now(),
	last_seen_at timestamptz NOT NULL DEFAULT now(),
	active_seconds bigint NOT NULL DEFAULT 0 CHECK (active_seconds >= 0),
	premium boolean NOT NULL DEFAULT false,
	launches bigint NOT NULL DEFAULT 0 CHECK (launches >= 0),
	PRIMARY KEY (user_id, day)
);

CREATE INDEX IF NOT EXISTS activity_user_daily_day_idx
	ON activity_user_daily (day DESC, user_id);

CREATE TABLE IF NOT EXISTS activity_app_daily (
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	day date NOT NULL,
	app_id text NOT NULL,
	launches bigint NOT NULL DEFAULT 0 CHECK (launches >= 0),
	open_seconds bigint NOT NULL DEFAULT 0 CHECK (open_seconds >= 0),
	focused_seconds bigint NOT NULL DEFAULT 0 CHECK (focused_seconds >= 0),
	PRIMARY KEY (user_id, day, app_id)
);

CREATE INDEX IF NOT EXISTS activity_app_daily_app_idx
	ON activity_app_daily (day DESC, app_id);
