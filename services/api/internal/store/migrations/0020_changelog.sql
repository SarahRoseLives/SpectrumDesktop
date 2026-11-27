CREATE TABLE IF NOT EXISTS changelog_entries (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	kind text NOT NULL CHECK (kind IN ('shell_release', 'new_app', 'app_update')),
	source_key text NOT NULL UNIQUE,
	app_id text,
	version text NOT NULL,
	title text NOT NULL,
	bullets jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(bullets) = 'array'),
	published_at timestamptz NOT NULL DEFAULT now(),
	created_at timestamptz NOT NULL DEFAULT now(),
	hidden_at timestamptz,
	hidden_by uuid REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS changelog_entries_public_idx
	ON changelog_entries (published_at DESC, id DESC)
	WHERE hidden_at IS NULL;
