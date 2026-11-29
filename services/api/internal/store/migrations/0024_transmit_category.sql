ALTER TABLE apps DROP CONSTRAINT IF EXISTS apps_category_check;
ALTER TABLE apps ADD CONSTRAINT apps_category_check
	CHECK (category IN ('receive', 'transmit', 'decode', 'control', 'track', 'social', 'utilities', 'diagnostics', 'system'));
