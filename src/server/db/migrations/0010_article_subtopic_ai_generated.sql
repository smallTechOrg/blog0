ALTER TABLE "article" ADD COLUMN "subtopic" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "article" ADD COLUMN "ai_generated" boolean DEFAULT false NOT NULL;