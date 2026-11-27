ALTER TABLE users ADD COLUMN IF NOT EXISTS billing_exempt boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS account_invites (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	token_hash bytea NOT NULL UNIQUE,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	expires_at timestamptz NOT NULL,
	used_at timestamptz,
	used_by uuid REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS account_invites_created_at_idx ON account_invites (created_at DESC);
CREATE INDEX IF NOT EXISTS account_invites_expires_at_idx ON account_invites (expires_at);
