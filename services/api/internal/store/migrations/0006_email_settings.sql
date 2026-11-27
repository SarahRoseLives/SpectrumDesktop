CREATE TABLE IF NOT EXISTS email_settings (
	id boolean PRIMARY KEY DEFAULT true CHECK (id),
	api_key_enc bytea,
	from_email text NOT NULL DEFAULT '',
	from_name text NOT NULL DEFAULT '',
	reply_to text NOT NULL DEFAULT '',
	updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO email_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
