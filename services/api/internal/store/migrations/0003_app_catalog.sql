CREATE TABLE IF NOT EXISTS apps (
	id text PRIMARY KEY,
	name text NOT NULL,
	summary text NOT NULL DEFAULT '',
	icon text NOT NULL DEFAULT 'package',
	accent text NOT NULL DEFAULT 'var(--forge-cyan)',
	enabled boolean NOT NULL DEFAULT true,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_releases (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	app_id text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
	version text NOT NULL,
	manifest jsonb NOT NULL,
	bundle_path text NOT NULL,
	bundle_sha256 text NOT NULL,
	visibility text NOT NULL DEFAULT 'admin' CHECK (visibility IN ('admin', 'all')),
	rollout_percent integer NOT NULL DEFAULT 0 CHECK (rollout_percent BETWEEN 0 AND 100),
	status text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'disabled')),
	published_at timestamptz NOT NULL DEFAULT now(),
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (app_id, version)
);

CREATE INDEX IF NOT EXISTS app_releases_app_id_idx ON app_releases (app_id);
