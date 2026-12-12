import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });

async function ruleIds(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((message) => message.ruleId ?? "parse-error");
}

describe("layer boundaries (FRONTEND-ARCHITECTURE section 1)", () => {
  it("stops a primitive from importing the platform layer", async () => {
    const ids = await ruleIds(
      "src/ui/primitives/fixture.tsx",
      `import { serverEnv } from "@/platform/env";\nexport const x = serverEnv;\n`,
    );
    expect(ids).toContain("boundaries/dependencies");
  });

  it("stops the platform layer from importing UI", async () => {
    const ids = await ruleIds(
      "src/platform/fixture.ts",
      `import { cn } from "@/ui/lib/cn";\nexport const x = cn;\n`,
    );
    expect(ids).toContain("boundaries/dependencies");
  });

  it("stops a real page from importing dev-only preview code", async () => {
    const ids = await ruleIds(
      "src/app/[locale]/fixture/page.tsx",
      `import { previewMarker } from "@/dev/preview/marker";\nexport const x = previewMarker;\n`,
    );
    expect(ids).toContain("boundaries/dependencies");
  });

  it("lets a ui-preview route import dev-only preview code", async () => {
    const ids = await ruleIds(
      "src/app/[locale]/ui-preview/fixture/page.preview.tsx",
      `import { previewMarker } from "@/dev/preview/marker";\nexport const x = previewMarker;\n`,
    );
    expect(ids).not.toContain("boundaries/dependencies");
  });

  it("lets a page import the UI kit through its index", async () => {
    const ids = await ruleIds(
      "src/app/[locale]/fixture/page.tsx",
      `import { Button } from "@/ui";\nexport const x = Button;\n`,
    );
    expect(ids).not.toContain("boundaries/dependencies");
  });

  it("stops a page from deep-importing UI internals", async () => {
    const ids = await ruleIds(
      "src/app/[locale]/fixture/page.tsx",
      `import { Button } from "@/ui/primitives/button";\nexport const x = Button;\n`,
    );
    expect(ids).toContain("boundaries/dependencies");
  });

  it("stops dev preview code from deep-importing UI internals", async () => {
    const ids = await ruleIds(
      "src/dev/preview/fixture.tsx",
      `import { Button } from "@/ui/primitives/button";\nexport const x = Button;\n`,
    );
    expect(ids).toContain("boundaries/dependencies");
  });

  it("lets the theme layer use the class helper", async () => {
    const ids = await ruleIds(
      "src/ui/brand/fixture.tsx",
      `import { cn } from "@/ui/lib/cn";\nexport const x = cn;\n`,
    );
    expect(ids).toEqual([]);
  });

  it("allows the chart library only in the chart adapter", async () => {
    const outside = await ruleIds(
      "src/ui/charts/line.tsx",
      `import { LineChart } from "recharts";\nexport const x = LineChart;\n`,
    );
    expect(outside).toContain("no-restricted-imports");
    const adapter = await ruleIds(
      "src/ui/charts/adapter.tsx",
      `import { LineChart } from "recharts";\nexport const x = LineChart;\n`,
    );
    expect(adapter).not.toContain("no-restricted-imports");
  });

  it("keeps the billing engine pure: no database, no clock", async () => {
    const db = await ruleIds(
      "src/modules/billing/engine/fixture.ts",
      `import { getDb } from "@/platform/db";\nexport const x = getDb;\n`,
    );
    expect(db).toContain("no-restricted-imports");
    const clock = await ruleIds(
      "src/modules/billing/engine/fixture.ts",
      `export const now = () => Date.now();\n`,
    );
    expect(clock).toContain("no-restricted-globals");
    const own = await ruleIds(
      "src/modules/billing/engine/fixture.ts",
      `import { roundDiv } from "./arith";\nimport { createHash } from "node:crypto";\nexport const x = [roundDiv, createHash];\n`,
    );
    expect(own).not.toContain("no-restricted-imports");
  });
});
