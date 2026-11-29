CREATE TABLE IF NOT EXISTS feedback_reports (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	kind text NOT NULL CHECK (kind IN ('bug', 'suggestion')),
	title text NOT NULL,
	details text NOT NULL,
	status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'triaged', 'planned', 'resolved', 'closed')),
	priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
	app_id text NOT NULL DEFAULT '',
	app_version text NOT NULL DEFAULT '',
	workspace integer NOT NULL DEFAULT 0,
	release_version text NOT NULL DEFAULT '',
	user_agent text NOT NULL DEFAULT '',
	viewport text NOT NULL DEFAULT '',
	context jsonb NOT NULL DEFAULT '{}'::jsonb,
	admin_reply text NOT NULL DEFAULT '',
	admin_reply_at timestamptz,
	admin_reply_by uuid REFERENCES users(id) ON DELETE SET NULL,
	internal_note text NOT NULL DEFAULT '',
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS feedback_reports_status_created_idx
	ON feedback_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS feedback_reports_reporter_created_idx
	ON feedback_reports (reporter_id, created_at DESC);
