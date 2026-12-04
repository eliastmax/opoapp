import { useId } from "react";

/** Renders the approved artwork unmodified; only the browser's color presentation changes. */
export function OpoNexusWordmark() {
  const filterId = useId();
  return (
    <svg
      className="opn-wordmark"
      viewBox="220 218 1630 260"
      width={1630}
      height={260}
      role="img"
      aria-label="OpoNexus"
    >
      <defs>
        <filter id={filterId} colorInterpolationFilters="sRGB">
          {/* Map the green channel of the two approved source inks to plum and violet.
              Keep alpha, letterforms and proportions of the source image. */}
          <feColorMatrix
            type="matrix"
            values="0 .54194 0 0 .08134  0 .26452 0 0 .09436  0 1.09032 0 0 .13839  0 0 0 1 0"
          />
        </filter>
      </defs>
      <image
        href="/brand/oponexus-original.webp"
        x={0}
        y={0}
        width={2048}
        height={682}
        filter={`url(#${filterId})`}
      />
    </svg>
  );
}
