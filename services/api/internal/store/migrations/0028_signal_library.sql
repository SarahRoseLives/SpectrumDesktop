CREATE TABLE IF NOT EXISTS signal_library_entries (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	schema_version integer NOT NULL DEFAULT 1,
	source_app_id text NOT NULL,
	source_app_version text NOT NULL DEFAULT '',
	observed_at timestamptz NOT NULL,
	saved_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	frequency_hz bigint NOT NULL CHECK (frequency_hz > 0),
	center_hz bigint CHECK (center_hz IS NULL OR center_hz > 0),
	signal_type text NOT NULL DEFAULT '',
	modulation text NOT NULL DEFAULT '',
	bandwidth_hz bigint CHECK (bandwidth_hz IS NULL OR bandwidth_hz > 0),
	title text NOT NULL DEFAULT '',
	notes text NOT NULL DEFAULT '',
	tags text[] NOT NULL DEFAULT '{}',
	metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS signal_library_entries_user_saved_idx
	ON signal_library_entries (user_id, saved_at DESC);

CREATE INDEX IF NOT EXISTS signal_library_entries_user_frequency_idx
	ON signal_library_entries (user_id, frequency_hz);

CREATE INDEX IF NOT EXISTS signal_library_entries_user_app_idx
	ON signal_library_entries (user_id, source_app_id);

CREATE INDEX IF NOT EXISTS signal_library_entries_tags_idx
	ON signal_library_entries USING gin (tags);
