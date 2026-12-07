DO $$ BEGIN
  CREATE TYPE "public"."RequestEmailKind" AS ENUM('RENEWAL_CHASE', 'EXPIRY_NOTICE', 'LATE_FEE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "RequestEmail" (
	"id" text PRIMARY KEY NOT NULL,
	"requestId" text NOT NULL,
	"recipientId" text NOT NULL,
	"kind" "RequestEmailKind" NOT NULL,
	"variant" text NOT NULL,
	"subject" text,
	"metadata" jsonb,
	"sentAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
ALTER TABLE "Request" ADD COLUMN IF NOT EXISTS "renewalRequestedAt" timestamp(3);--> statement-breakpoint
ALTER TABLE "Request" ADD COLUMN IF NOT EXISTS "lateFeeAccrued" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "RequestEmail" ADD CONSTRAINT "RequestEmail_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "public"."Request"("id") ON DELETE cascade ON UPDATE cascade;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "RequestEmail" ADD CONSTRAINT "RequestEmail_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "public"."User"("id") ON DELETE cascade ON UPDATE cascade;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "RequestEmail_dedupe_key" ON "RequestEmail" USING btree ("requestId" text_ops,"recipientId" text_ops,"kind","variant" text_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "RequestEmail_requestId_idx" ON "RequestEmail" USING btree ("requestId" text_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "RequestEmail_sentAt_idx" ON "RequestEmail" USING btree ("sentAt");
