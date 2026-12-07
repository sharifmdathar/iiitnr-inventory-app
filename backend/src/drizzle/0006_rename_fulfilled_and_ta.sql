-- RENAME VALUE has no IF NOT EXISTS; only rename when the old label is still
-- present so the migration can be re-applied safely.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'RequestStatus' AND e.enumlabel = 'FULFILLED'
  ) THEN
    ALTER TYPE "public"."RequestStatus" RENAME VALUE 'FULFILLED' TO 'ISSUED';
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'UserRole' AND e.enumlabel = 'TA'
  ) THEN
    ALTER TYPE "public"."UserRole" RENAME VALUE 'TA' TO 'LA';
  END IF;
END $$;
