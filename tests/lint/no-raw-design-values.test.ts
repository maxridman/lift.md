import { RuleTester } from "eslint";
import tseslint from "typescript-eslint";

import rule from "../../tools/eslint-rules/no-raw-design-values.mjs";

const tester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

tester.run("no-raw-design-values", rule, {
  valid: [
    { code: `<div className="bg-surface text-text h-control-md rounded-lg" />` },
    { code: `cn("text-body", isActive && "bg-primary-subtle")` },
    { code: `cva("inline-flex", { variants: { tone: { danger: "text-danger" } } })` },
    { code: `<div style={{ width: column.getSize() }} />` },
    { code: `<div style={{ color: "var(--primary)" }} />` },
    { code: `const id = "#section-2";` },
    { code: `<a href="#main">skip</a>` },
    {
      code: `<div className="data-[state=open]:bg-surface [&_svg]:size-4 in-data-[slot=group]:rounded-md" />`,
    },
    { code: `<div className="w-[var(--anchor-width)]" />` },
  ],
  invalid: [
    { code: `<div className="p-[13px]" />`, errors: [{ messageId: "arbitrary" }] },
    { code: `<div className="text-[#ff0000]" />`, errors: [{ messageId: "arbitrary" }] },
    { code: `cn("h-[42px]")`, errors: [{ messageId: "arbitrary" }] },
    { code: `<div className="text-gray-500" />`, errors: [{ messageId: "palette" }] },
    { code: `cva("bg-blue-600")`, errors: [{ messageId: "palette" }] },
    { code: `<div className={\`border-red-300 \${x}\`} />`, errors: [{ messageId: "palette" }] },
    { code: `<div style={{ color: "#fff" }} />`, errors: [{ messageId: "rawStyle" }] },
    { code: `<div style={{ padding: "12px" }} />`, errors: [{ messageId: "rawStyle" }] },
    { code: `<div style={{ marginTop: 8 }} />`, errors: [{ messageId: "rawStyle" }] },
    { code: `<div style={{ background: "rgb(0 0 0)" }} />`, errors: [{ messageId: "rawStyle" }] },
  ],
});
