-- Max 2026-12-19: "Remember this device for 30 days" at sign-in; only an office-class session uses it.
ALTER TABLE "identity"."session" ADD COLUMN "remember" boolean DEFAULT false NOT NULL;
