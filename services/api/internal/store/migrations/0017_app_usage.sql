CREATE TABLE IF NOT EXISTS app_usage (
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	app_id text NOT NULL,
	launch_count bigint NOT NULL DEFAULT 0 CHECK (launch_count >= 0),
	last_used_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (user_id, app_id)
);

CREATE INDEX IF NOT EXISTS app_usage_top_idx
	ON app_usage (user_id, launch_count DESC, last_used_at DESC);
