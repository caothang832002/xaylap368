CREATE TABLE "schema_info" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"note" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
