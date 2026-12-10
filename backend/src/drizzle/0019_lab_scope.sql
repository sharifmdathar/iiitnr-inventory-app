-- Scope Lab Assistants to their assigned labs.
-- 1. Every component must belong to a lab. All existing stock is in IoT.
UPDATE "Component" SET "location" = 'IoT_Lab' WHERE "location" IS NULL;--> statement-breakpoint
ALTER TABLE "Component" ALTER COLUMN "location" SET NOT NULL;--> statement-breakpoint

-- 2. Snapshot the (single) lab on each request. Derive it from the items where
-- possible, then default legacy/no-item rows to IoT.
ALTER TABLE "Request" ADD COLUMN IF NOT EXISTS "lab" "Location";--> statement-breakpoint
UPDATE "Request" SET "lab" = items."location"
FROM (
  SELECT ri."requestId" AS "requestId", MIN(c."location"::text)::"Location" AS "location"
  FROM "RequestItem" ri
  JOIN "Component" c ON c."id" = ri."componentId"
  GROUP BY ri."requestId"
) items
WHERE "Request"."id" = items."requestId" AND "Request"."lab" IS NULL;--> statement-breakpoint
UPDATE "Request" SET "lab" = 'IoT_Lab' WHERE "lab" IS NULL;--> statement-breakpoint

-- 3. LA lab assignments. Many-to-many, backfilled so existing LAs keep working
-- in IoT without any action from an admin.
CREATE TABLE IF NOT EXISTS "user_lab" (
	"user_id" text NOT NULL,
	"lab" "Location" NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "user_lab_pkey" PRIMARY KEY ("user_id","lab")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_lab_lab_idx" ON "user_lab" ("lab");--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "user_lab" ADD CONSTRAINT "user_lab_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
INSERT INTO "user_lab" ("user_id", "lab", "created_at")
SELECT "id", 'IoT_Lab'::"Location", "createdAt" FROM "User"
WHERE "role" = 'LA'
ON CONFLICT ("user_id", "lab") DO NOTHING;
