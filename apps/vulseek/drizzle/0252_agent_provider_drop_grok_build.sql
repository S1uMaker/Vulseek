-- PostgreSQL 16 has no ALTER TYPE ... DROP VALUE, so the enum must be
-- recreated. Any grok_build rows (none expected) remap to codex.
CREATE TYPE "agentProvider_new" AS ENUM('codex', 'claude_code', 'opencode');
ALTER TABLE "agent_profiles"
	ALTER COLUMN "provider" DROP DEFAULT,
	ALTER COLUMN "provider" TYPE "agentProvider_new"
		USING (CASE WHEN "provider"::text = 'grok_build'
			THEN 'codex' ELSE "provider"::text END)::"agentProvider_new",
	ALTER COLUMN "provider" SET DEFAULT 'codex';
DROP TYPE "agentProvider";
ALTER TYPE "agentProvider_new" RENAME TO "agentProvider";
