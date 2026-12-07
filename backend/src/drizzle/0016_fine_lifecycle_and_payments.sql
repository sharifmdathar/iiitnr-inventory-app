-- Fine lifecycle + manual-verification payments, in one migration: the API
-- refuses to charge a fine unless it is frozen, so the columns, the tables and
-- the backfill must land together.
ALTER TABLE "Request" ADD COLUMN IF NOT EXISTS "fineFinalizedAt" timestamp(3);--> statement-breakpoint
ALTER TABLE "Request" ADD COLUMN IF NOT EXISTS "fineSettledAt" timestamp(3);--> statement-breakpoint
DO $$ BEGIN
  CREATE TYPE "public"."PaymentStatus" AS ENUM('PENDING', 'SUBMITTED', 'VERIFIED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
  CREATE TYPE "public"."PaymentRejectionReason" AS ENUM('UTR_NOT_FOUND', 'AMOUNT_MISMATCH', 'PROOF_UNCLEAR', 'DUPLICATE_PAYMENT', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "Payment" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"amount" integer NOT NULL,
	"status" "PaymentStatus" DEFAULT 'PENDING' NOT NULL,
	"utr" text,
	"proofFileName" text,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"submittedAt" timestamp(3),
	"verifiedAt" timestamp(3),
	"rejectedAt" timestamp(3),
	"verifiedByUserId" text,
	"rejectionReason" text,
	"rejectionReasonCode" "PaymentRejectionReason"
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "PaymentAllocation" (
	"id" text PRIMARY KEY NOT NULL,
	"paymentId" text NOT NULL,
	"requestId" text NOT NULL,
	"amount" integer NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "Payment" ADD CONSTRAINT "Payment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE cascade;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "Payment" ADD CONSTRAINT "Payment_verifiedByUserId_fkey" FOREIGN KEY ("verifiedByUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE cascade;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "public"."Payment"("id") ON DELETE cascade ON UPDATE cascade;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "public"."Request"("id") ON DELETE restrict ON UPDATE cascade;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "Payment_userId_idx" ON "Payment" USING btree ("userId" text_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "Payment_status_idx" ON "Payment" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "Payment_one_active_per_user" ON "Payment" USING btree ("userId" text_ops) WHERE status IN ('PENDING','SUBMITTED');--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "Payment_utr_active_key" ON "Payment" USING btree ("utr" text_ops) WHERE status IN ('SUBMITTED','VERIFIED');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "PaymentAllocation_paymentId_idx" ON "PaymentAllocation" USING btree ("paymentId" text_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "PaymentAllocation_requestId_idx" ON "PaymentAllocation" USING btree ("requestId" text_ops);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentAllocation_paymentId_requestId_key" ON "PaymentAllocation" USING btree ("paymentId" text_ops,"requestId" text_ops);
