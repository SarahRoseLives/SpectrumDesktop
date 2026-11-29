ALTER TABLE users ADD COLUMN IF NOT EXISTS patreon_active boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS patreon_settings (
	id boolean PRIMARY KEY DEFAULT true CHECK (id),
	client_id text NOT NULL DEFAULT '',
	client_secret_enc bytea,
	campaign_id text NOT NULL DEFAULT '',
	creator_access_token_enc bytea,
	creator_refresh_token_enc bytea,
	creator_token_expires_at timestamptz,
	tiers jsonb NOT NULL DEFAULT '[]'::jsonb,
	tier_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
	webhook_id text NOT NULL DEFAULT '',
	webhook_secret_enc bytea,
	last_sync_at timestamptz,
	last_sync_error text NOT NULL DEFAULT '',
	updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO patreon_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS patreon_accounts (
	user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
	patreon_user_id text NOT NULL UNIQUE,
	patreon_name text NOT NULL DEFAULT '',
	patreon_email text NOT NULL DEFAULT '',
	patron_status text NOT NULL DEFAULT '',
	tier_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
	tier_names jsonb NOT NULL DEFAULT '[]'::jsonb,
	entitled_amount_cents integer NOT NULL DEFAULT 0,
	linked_at timestamptz NOT NULL DEFAULT now(),
	last_verified_at timestamptz,
	updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS patreon_accounts_patreon_user_idx ON patreon_accounts (patreon_user_id);
CREATE INDEX IF NOT EXISTS patreon_accounts_status_idx ON patreon_accounts (patron_status);

CREATE TABLE IF NOT EXISTS patreon_oauth_states (
	state_hash bytea PRIMARY KEY,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	return_to text NOT NULL DEFAULT '/',
	created_at timestamptz NOT NULL DEFAULT now(),
	expires_at timestamptz NOT NULL,
	consumed_at timestamptz
);

CREATE INDEX IF NOT EXISTS patreon_oauth_states_expires_idx ON patreon_oauth_states (expires_at);
