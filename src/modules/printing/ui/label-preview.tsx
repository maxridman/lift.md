import type { LabelPreview } from "../engine/zpl-preview";

/**
 * What the demo printer printed: one label drawn from its ZPL (ADR-072). The
 * label is white paper with black print in both themes, like the real
 * sticker, so it uses the paper colours rather than theme tokens (as
 * SafeHtmlFrame does for email).
 */
export function LabelPicture({ label, title }: { label: LabelPreview; title: string }) {
  return (
    <svg
      role="img"
      aria-label={title}
      viewBox={`0 0 ${label.width} ${label.height}`}
      className="h-auto w-full max-w-72 rounded-sm border border-border bg-white text-black"
    >
      {label.qrs.map((qr) => (
        <path
          key={`${qr.x},${qr.y}`}
          fill="currentColor"
          d={qr.rows
            .flatMap((row, r) =>
              [...row].map((cell, c) =>
                cell === "1"
                  ? `M${qr.x + c * qr.scale} ${qr.y + r * qr.scale}h${qr.scale}v${qr.scale}h-${qr.scale}z`
                  : "",
              ),
            )
            .join("")}
        />
      ))}
      {label.texts.map((text) => (
        <text
          key={`${text.x},${text.y}`}
          x={text.x}
          y={text.y + text.size * 0.8}
          fontSize={text.size}
          fill="currentColor"
          fontFamily="sans-serif"
        >
          {text.text}
        </text>
      ))}
    </svg>
  );
}
