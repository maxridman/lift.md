/**
 * Email HTML made inert before it is stored (ADR-065). The result is shown in a
 * sandboxed frame without scripts; this is the first of the two walls. Remote
 * images are kept only as `data-remote-src` (shown after "Show Images"),
 * inline ones as `data-cid` (resolved to the stored attachment), so opening a
 * message never tells the sender it was read.
 */
import sanitizeHtml from "sanitize-html";

const SAFE_STYLE = /^(?!.*(?:url|expression|image-set|var|attr)\s*\()(?!.*[<>\\])[^;]*$/is;
const STYLE_PROPS = [
  "color",
  "background-color",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "text-align",
  "text-decoration",
  "vertical-align",
  "line-height",
  "white-space",
  "width",
  "max-width",
  "height",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "border",
  "border-top",
  "border-right",
  "border-bottom",
  "border-left",
  "border-collapse",
  "border-color",
  "border-width",
  "border-style",
  "border-radius",
  "display",
];
const DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    ...sanitizeHtml.defaults.allowedTags,
    "img",
    "font",
    "center",
    "span",
    "u",
    "s",
    "strike",
    "small",
    "big",
    "sub",
    "sup",
  ],
  disallowedTagsMode: "discard",
  allowedAttributes: {
    "*": ["style", "align", "valign", "dir", "lang", "title", "width", "height", "bgcolor"],
    a: ["href", "name", "target", "rel"],
    img: ["src", "alt", "data-remote-src", "data-cid"],
    font: ["color", "face", "size"],
    table: ["border", "cellpadding", "cellspacing"],
    td: ["colspan", "rowspan"],
    th: ["colspan", "rowspan", "scope"],
    ol: ["start", "type"],
  },
  allowedStyles: { "*": Object.fromEntries(STYLE_PROPS.map((p) => [p, [SAFE_STYLE]])) },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesByTag: { img: ["data"] },
  allowProtocolRelative: false,
  // Comments can hide conditional markup for old Outlook; drop them.
  allowedClasses: {},
  enforceHtmlBoundary: true,
  nonTextTags: ["style", "script", "textarea", "option", "noscript", "title", "head"],
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: {
        // Absolute links only: a relative one would point into this app.
        ...(attribs.href && /^(https?:|mailto:|tel:)/i.test(attribs.href.trim())
          ? { href: attribs.href.trim() }
          : {}),
        target: "_blank",
        rel: "noopener noreferrer nofollow",
      },
    }),
    img: (tagName, attribs) => {
      const src = (attribs.src ?? "").trim();
      const out: Record<string, string> = {};
      if (attribs.alt) out.alt = attribs.alt;
      if (attribs.width) out.width = attribs.width;
      if (attribs.height) out.height = attribs.height;
      if (attribs.style) out.style = attribs.style;
      if (/^cid:/i.test(src)) out["data-cid"] = src.slice(4).replace(/^<|>$/g, "");
      else if (/^https?:\/\//i.test(src)) out["data-remote-src"] = src;
      else if (DATA_IMAGE.test(src)) out.src = src;
      return { tagName, attribs: out };
    },
  },
  exclusiveFilter: (frame) => frame.tag === "img" && Object.keys(frame.attribs).length === 0,
};

/** Inert HTML: no scripts, handlers, forms, frames, styles sheets or live remote loads. */
export function sanitizeEmailHtml(html: string): string {
  return sanitizeHtml(html, OPTIONS);
}

/** Signatures are ours to send, so their logo stays a live https image; the rest is as strict. */
const SIGNATURE_OPTIONS: sanitizeHtml.IOptions = {
  ...OPTIONS,
  allowedSchemesByTag: { img: ["https"] },
  transformTags: {
    ...OPTIONS.transformTags,
    img: (tagName, attribs) => {
      const { src = "", alt, width, height, style } = attribs;
      const kept = Object.entries({ alt, width, height, style }).filter(([, v]) => v);
      return {
        tagName,
        attribs: {
          ...Object.fromEntries(kept),
          ...(/^https:\/\//i.test(src.trim()) ? { src: src.trim() } : {}),
        },
      };
    },
  },
  exclusiveFilter: (frame) => frame.tag === "img" && !frame.attribs.src,
};

/** A signature's HTML made safe to send and to preview. */
export function sanitizeSignatureHtml(html: string): string {
  return sanitizeHtml(html, SIGNATURE_OPTIONS);
}

/** The text of an HTML-only message, for search and previews. */
export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|tr|li|h[1-6]|table|blockquote)\s*>/gi, "\n");
  const text = sanitizeHtml(withBreaks, {
    allowedTags: [],
    allowedAttributes: {},
    nonTextTags: ["style", "script", "textarea", "option", "noscript", "title", "head"],
  });
  return decodeEntities(text)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  nbsp: " ",
};

function decodeEntities(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => ENTITIES[e] ?? "");
}
