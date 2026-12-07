ALTER TABLE "Request" ADD COLUMN IF NOT EXISTS "returnDueAt" timestamp(3);--> statement-breakpoint
ALTER TABLE "Request" ADD COLUMN IF NOT EXISTS "returnedAt" timestamp(3);--> statement-breakpoint
ALTER TABLE "Request" ADD COLUMN IF NOT EXISTS "fulfilledAt" timestamp(3);--> statement-breakpoint
ALTER TABLE "Request" ADD COLUMN IF NOT EXISTS "receivedByUserId" text;
