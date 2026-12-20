import { cn } from "../lib/cn";

/** A numbered part of a screenshot, in fractions (0 to 1) of the picture's width and height. */
export interface ImageMarker {
  n: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

const percent = (fraction: number) => `${Math.round(fraction * 10_000) / 100}%`;
/**
 * A box this close to the picture's left or top edge gets its number inside the
 * box, so the round badge is never cut off by the picture's edge.
 */
const EDGE = 0.04;

/**
 * A screenshot with numbered boxes over its parts (help articles, ADR-100).
 * The boxes are placed in percent, so they stay on their parts at any width.
 * The numbers match a numbered text list next to the picture, which is what
 * screen readers get; the overlay itself is decoration. When the caption
 * says the same as `alt`, the picture is left unnamed so it isn't read twice.
 */
export function ImageMarkers({
  src,
  alt,
  width,
  height,
  markers,
  caption,
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  markers: readonly ImageMarker[];
  /** Shown under the picture. */
  caption?: string;
}) {
  const sorted = [...markers].sort((a, b) => a.n - b.n);
  return (
    <figure className="flex flex-col gap-2">
      <div className="relative overflow-hidden rounded-md border border-border bg-surface-muted">
        {/* eslint-disable-next-line @next/next/no-img-element -- a static file; its size is known */}
        <img
          src={src}
          alt={caption === alt ? "" : alt}
          width={width}
          height={height}
          loading="lazy"
          decoding="async"
          className="block h-auto w-full"
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {sorted.map((m) => (
            <span
              key={m.n}
              data-marker={m.n}
              className="absolute rounded-sm outline-2 outline-primary"
              style={{
                left: percent(m.x),
                top: percent(m.y),
                width: percent(m.w),
                height: percent(m.h),
              }}
            >
              <span
                className={cn(
                  "absolute flex",
                  m.x < EDGE ? "start-0.5" : "-start-2.5",
                  m.y < EDGE ? "top-0.5" : "-top-2.5",
                  "size-5 items-center justify-center rounded-full bg-primary-solid text-secondary font-semibold text-on-primary numeric",
                )}
              >
                {m.n}
              </span>
            </span>
          ))}
        </div>
      </div>
      {caption ? (
        <figcaption className="text-secondary text-text-muted">{caption}</figcaption>
      ) : null}
    </figure>
  );
}
