ALTER TABLE feedback_reports
	ADD COLUMN IF NOT EXISTS last_message_at timestamptz,
	ADD COLUMN IF NOT EXISTS last_message_role text
		CHECK (last_message_role IN ('reporter', 'admin'));

CREATE TABLE IF NOT EXISTS feedback_messages (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	report_id uuid NOT NULL REFERENCES feedback_reports(id) ON DELETE CASCADE,
	author_id uuid REFERENCES users(id) ON DELETE SET NULL,
	author_role text NOT NULL CHECK (author_role IN ('reporter', 'admin')),
	body text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS feedback_messages_report_created_idx
	ON feedback_messages (report_id, created_at, id);

INSERT INTO feedback_messages (report_id, author_id, author_role, body, created_at)
SELECT f.id, f.admin_reply_by, 'admin', f.admin_reply, COALESCE(f.admin_reply_at, f.updated_at)
FROM feedback_reports f
WHERE f.admin_reply <> ''
	AND NOT EXISTS (
		SELECT 1 FROM feedback_messages m
		WHERE m.report_id = f.id AND m.author_role = 'admin' AND m.body = f.admin_reply
	);

UPDATE feedback_reports
SET last_message_at = COALESCE(admin_reply_at, updated_at),
    last_message_role = 'admin'
WHERE admin_reply <> '' AND last_message_at IS NULL;
