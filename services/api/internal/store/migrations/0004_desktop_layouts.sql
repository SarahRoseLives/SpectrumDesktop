CREATE TABLE IF NOT EXISTS desktop_layouts (
	user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
	layout jsonb NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);
