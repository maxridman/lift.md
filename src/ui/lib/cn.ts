import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * Class merging aware of our custom type scale, so `text-body` (font size) and
 * `text-text` (colour) don't override each other.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "page-title",
            "section-title",
            "card-title",
            "body",
            "nav",
            "table",
            "table-head",
            "label",
            "secondary",
            "kpi",
            "input-touch",
            "logo-hero",
          ],
        },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
