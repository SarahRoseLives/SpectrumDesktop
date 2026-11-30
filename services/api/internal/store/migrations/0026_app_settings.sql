CREATE TABLE IF NOT EXISTS app_settings (
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	app_id text NOT NULL,
	schema_version integer NOT NULL DEFAULT 1,
	revision bigint NOT NULL DEFAULT 1,
	data jsonb NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (user_id, app_id),
	CHECK (jsonb_typeof(data) = 'object')
);

CREATE INDEX IF NOT EXISTS app_settings_updated_idx
	ON app_settings (updated_at DESC);
