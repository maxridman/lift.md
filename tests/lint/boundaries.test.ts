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
});
