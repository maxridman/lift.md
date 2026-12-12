import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  out: "./drizzle",
  schema: ["./src/modules/*/db/schema.ts", "./src/platform/db/schema.ts"],
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
