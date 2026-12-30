/** An elevator going between four floors and opening its doors. Decorative; stands still under reduced motion. */
export function ElevatorAnimation() {
  return (
    <svg
      viewBox="0 0 64 128"
      aria-hidden="true"
      data-slot="elevator-animation"
      className="h-32 w-16 shrink-0"
    >
      <rect
        x="17"
        y="2"
        width="30"
        height="124"
        rx="4"
        strokeWidth="1.5"
        className="fill-surface-muted stroke-border-strong"
      />
      <path d="M18 32h28M18 62h28M18 92h28" className="stroke-border" />
      <g fontSize="11" className="fill-text-muted font-semibold">
        <text x="4" y="21">
          4
        </text>
        <text x="4" y="51">
          3
        </text>
        <text x="4" y="81">
          2
        </text>
        <text x="4" y="111">
          1
        </text>
      </g>
      <svg x="17" y="3" width="30" height="122" viewBox="17 3 30 122">
        <g className="elevator-cab">
          <path d="M32 -100V96" strokeWidth="1.5" className="stroke-border-strong" />
          <rect x="20" y="95" width="24" height="28" rx="2" className="fill-text" />
          <rect x="23" y="98" width="18" height="25" className="fill-warning-subtle" />
          <rect
            x="21.5"
            y="98"
            width="10.2"
            height="25"
            className="elevator-door-left fill-primary-solid"
          />
          <rect
            x="32.3"
            y="98"
            width="10.2"
            height="25"
            className="elevator-door-right fill-primary-solid"
          />
        </g>
      </svg>
    </svg>
  );
}
