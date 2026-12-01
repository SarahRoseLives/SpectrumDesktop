ALTER TABLE activity_presence ADD COLUMN IF NOT EXISTS device text NOT NULL DEFAULT 'unknown';
ALTER TABLE activity_app_sessions ADD COLUMN IF NOT EXISTS device text NOT NULL DEFAULT 'unknown';
ALTER TABLE activity_user_daily ADD COLUMN IF NOT EXISTS premium boolean NOT NULL DEFAULT false;
