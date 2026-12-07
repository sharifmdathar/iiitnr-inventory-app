DO $$ BEGIN
  CREATE TYPE "public"."PaymentMethod" AS ENUM('UPI', 'CASH');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "method" "PaymentMethod" DEFAULT 'UPI' NOT NULL;
