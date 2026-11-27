CREATE TABLE IF NOT EXISTS account_preferences (
	user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
	desktop_mode text NOT NULL DEFAULT 'tiling' CHECK (desktop_mode IN ('tiling', 'windowed')),
	desktop_gap integer NOT NULL DEFAULT 20 CHECK (desktop_gap BETWEEN 0 AND 48),
	accent text NOT NULL DEFAULT '#22d3ee',
	onboarding_completed boolean NOT NULL DEFAULT false,
	updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO account_preferences (user_id, onboarding_completed)
SELECT id, true FROM users
ON CONFLICT (user_id) DO NOTHING;
