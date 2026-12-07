CREATE TYPE "public"."PaymentMethod" AS ENUM('UPI', 'CASH');--> statement-breakpoint
ALTER TABLE "Payment" ADD COLUMN "method" "PaymentMethod" DEFAULT 'UPI' NOT NULL;