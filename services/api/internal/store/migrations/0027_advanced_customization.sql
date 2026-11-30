ALTER TABLE account_preferences
	ADD COLUMN IF NOT EXISTS window_opacity integer NOT NULL DEFAULT 100
	CHECK (window_opacity BETWEEN 70 AND 100);

CREATE TABLE IF NOT EXISTS account_backgrounds (
	user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
	content_hash text NOT NULL,
	path text NOT NULL,
	content_type text NOT NULL DEFAULT 'image/jpeg',
	bytes integer NOT NULL,
	width integer NOT NULL,
	height integer NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS desktop_workspace_presets (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	name text NOT NULL,
	layout jsonb NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS desktop_workspace_presets_user_name_idx
	ON desktop_workspace_presets (user_id, lower(name));

CREATE INDEX IF NOT EXISTS desktop_workspace_presets_user_updated_idx
	ON desktop_workspace_presets (user_id, updated_at DESC);
