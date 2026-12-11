ALTER TABLE "RequestItem" ADD COLUMN "consumedQuantity" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "RequestItem" ADD COLUMN "lostQuantity" integer DEFAULT 0 NOT NULL;
