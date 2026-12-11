/**
 * lift/no-raw-design-values (docs/DESIGN-SYSTEM.md section 2).
 * Components style only through tokens: no arbitrary Tailwind values, no
 * palette colour classes and no literal colours or sizes in `style`.
 * Raw values belong in src/ui/theme/*.css only.
 */
const CLASS_CALLEES = new Set(["cn", "cva", "clsx", "twMerge"]);
// Arbitrary *values* that look like design values (digits, colours); attribute
// selectors such as data-[state=open] or [&_svg]:size-4 stay allowed.
const ARBITRARY = /-\[(?=[^\]\s]*[\d#])(?![^\]\s]*var\()[^\]\s]+\]/;
const PALETTE =
  /(?:^|\s|:)(?:text|bg|border|ring|fill|stroke|outline|from|to|via|divide|placeholder|decoration|shadow|accent|caret)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}(?:\/\d+)?(?=\s|$)/;
const RAW_STYLE = /#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch)\(|\d+(?:\.\d+)?px\b/i;

function classStringIssue(text) {
  if (ARBITRARY.test(text)) return "arbitrary";
  if (PALETTE.test(text)) return "palette";
  return undefined;
}

function isInClassContext(node) {
  let current = node.parent;
  while (current) {
    if (current.type === "JSXAttribute") {
      return current.name?.name === "className";
    }
    if (current.type === "CallExpression") {
      const callee = current.callee;
      const name = callee.type === "Identifier" ? callee.name : callee.property?.name;
      if (CLASS_CALLEES.has(name)) return true;
    }
    if (current.type === "Program") return false;
    current = current.parent;
  }
  return false;
}

/** @type {import("eslint").Rule.RuleModule} */
const rule = {
  meta: {
    type: "problem",
    docs: { description: "Style only through design tokens" },
    schema: [],
    messages: {
      arbitrary: "Arbitrary Tailwind value: use a token utility (docs/DESIGN-SYSTEM.md section 2).",
      palette:
        "Palette colour class: use a semantic colour token (text-text, bg-surface, text-danger...).",
      rawStyle: "Literal colour or size in style: use a token via var(--...) or a utility class.",
    },
  },
  create(context) {
    function checkClassText(node, text) {
      if (!isInClassContext(node)) return;
      const issue = classStringIssue(text);
      if (issue) context.report({ node, messageId: issue });
    }

    return {
      Literal(node) {
        if (typeof node.value === "string") checkClassText(node, node.value);
      },
      TemplateElement(node) {
        checkClassText(node, node.value.cooked ?? "");
      },
      JSXAttribute(node) {
        if (node.name?.name !== "style") return;
        const expression = node.value?.expression;
        if (expression?.type !== "ObjectExpression") return;
        for (const property of expression.properties) {
          if (property.type !== "Property") continue;
          const value = property.value;
          if (value.type !== "Literal") continue;
          if (typeof value.value === "number" && value.value !== 0) {
            context.report({ node: value, messageId: "rawStyle" });
          } else if (typeof value.value === "string" && RAW_STYLE.test(value.value)) {
            context.report({ node: value, messageId: "rawStyle" });
          }
        }
      },
    };
  },
};

export default rule;
