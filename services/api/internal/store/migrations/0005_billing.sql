CREATE TABLE IF NOT EXISTS billing_settings (
	id boolean PRIMARY KEY DEFAULT true CHECK (id),
	publishable_key text NOT NULL DEFAULT '',
	secret_key_enc bytea,
	webhook_secret_enc bytea,
	updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO billing_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer_id text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_subscription_id text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_status text NOT NULL DEFAULT 'active';
ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_current_period_end timestamptz;

CREATE INDEX IF NOT EXISTS users_stripe_customer_idx ON users (stripe_customer_id);
CREATE INDEX IF NOT EXISTS users_stripe_subscription_idx ON users (stripe_subscription_id);

CREATE TABLE IF NOT EXISTS billing_registrations (
	token_hash bytea PRIMARY KEY,
	email text NOT NULL,
	name text NOT NULL,
	password_hash text NOT NULL,
	stripe_session_id text,
	user_id uuid REFERENCES users(id) ON DELETE SET NULL,
	status text NOT NULL DEFAULT 'pending',
	created_at timestamptz NOT NULL DEFAULT now(),
	expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS billing_registrations_email_idx ON billing_registrations (lower(email));
CREATE INDEX IF NOT EXISTS billing_registrations_expires_idx ON billing_registrations (expires_at);
