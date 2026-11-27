CREATE TABLE IF NOT EXISTS guest_daily_access (
	ip_hash bytea NOT NULL,
	usage_date date NOT NULL,
	session_id uuid REFERENCES sessions(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (ip_hash, usage_date)
);

CREATE INDEX IF NOT EXISTS guest_daily_access_date_idx ON guest_daily_access (usage_date);
