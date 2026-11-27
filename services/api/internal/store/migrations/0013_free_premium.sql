ALTER TABLE apps ADD COLUMN IF NOT EXISTS premium boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS app_trial_usage (
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	app_id text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
	usage_date date NOT NULL,
	seconds_used integer NOT NULL DEFAULT 0 CHECK (seconds_used >= 0),
	updated_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (user_id, app_id, usage_date)
);

CREATE TABLE IF NOT EXISTS app_trial_sessions (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	app_id text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
	started_at timestamptz NOT NULL DEFAULT now(),
	ended_at timestamptz,
	usage_date date NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS app_trial_sessions_active_idx
	ON app_trial_sessions (user_id, app_id)
	WHERE ended_at IS NULL;

CREATE INDEX IF NOT EXISTS app_trial_sessions_usage_idx
	ON app_trial_sessions (user_id, app_id, usage_date);
