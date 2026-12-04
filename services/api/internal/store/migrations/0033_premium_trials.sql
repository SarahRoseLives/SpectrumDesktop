ALTER TABLE users
	ADD COLUMN IF NOT EXISTS premium_trial_started_at timestamptz,
	ADD COLUMN IF NOT EXISTS premium_trial_ends_at timestamptz,
	ADD COLUMN IF NOT EXISTS premium_trial_notice_seen_at timestamptz,
	ADD COLUMN IF NOT EXISTS premium_trial_eligible boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS users_premium_trial_ends_idx
	ON users (premium_trial_ends_at)
	WHERE premium_trial_ends_at IS NOT NULL;
