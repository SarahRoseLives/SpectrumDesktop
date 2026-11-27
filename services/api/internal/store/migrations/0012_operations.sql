CREATE TABLE IF NOT EXISTS stripe_webhook_events (
	event_id text PRIMARY KEY,
	event_type text NOT NULL,
	received_at timestamptz NOT NULL DEFAULT now(),
	processed_at timestamptz
);

CREATE INDEX IF NOT EXISTS stripe_webhook_events_received_idx
	ON stripe_webhook_events (received_at);

CREATE TABLE IF NOT EXISTS rate_limits (
	bucket text NOT NULL,
	window_start timestamptz NOT NULL,
	count integer NOT NULL DEFAULT 1,
	PRIMARY KEY (bucket, window_start)
);

CREATE INDEX IF NOT EXISTS rate_limits_window_idx ON rate_limits (window_start);
