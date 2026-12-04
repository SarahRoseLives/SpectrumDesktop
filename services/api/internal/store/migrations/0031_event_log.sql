CREATE TABLE IF NOT EXISTS event_log_events (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	schema_version integer NOT NULL DEFAULT 1,
	source_app_id text NOT NULL,
	source_app_version text NOT NULL DEFAULT '',
	event_type text NOT NULL,
	level text NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warning', 'error')),
	observed_at timestamptz NOT NULL,
	received_at timestamptz NOT NULL DEFAULT now(),
	frequency_hz bigint CHECK (frequency_hz IS NULL OR frequency_hz > 0),
	center_hz bigint CHECK (center_hz IS NULL OR center_hz > 0),
	channel text NOT NULL DEFAULT '',
	protocol text NOT NULL DEFAULT '',
	summary text NOT NULL DEFAULT '',
	data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(data) = 'object'),
	raw text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS event_log_events_user_received_idx
	ON event_log_events (user_id, received_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS event_log_events_user_app_received_idx
	ON event_log_events (user_id, source_app_id, received_at DESC);

CREATE INDEX IF NOT EXISTS event_log_events_user_level_received_idx
	ON event_log_events (user_id, level, received_at DESC);
