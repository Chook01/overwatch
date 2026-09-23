/**
 * The GEMA mark: a step-cut stone.
 *
 * A *gema* is an engraved gemstone — a cameo — which is the oldest form of the
 * trade this app serves, and the octagonal step cut is the shape those were
 * traditionally carved into. The brass facet is the cut itself.
 *
 * Drawn rather than loaded, so it takes the theme's colours and costs no
 * request on the login screen. Stroked rather than filled, and with one facet
 * rather than a full brilliant: at 24px in the sidebar a brilliant cut turns
 * into a smudge, which is how the first three attempts failed.
 */
export function GemaMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role="img"
      aria-label="GEMA"
      className="shrink-0"
      fill="none"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path
        d="M14 6h12l8 8v12l-8 8H14l-8-8V14z"
        strokeWidth="2.6"
        className="stroke-stone-500 dark:stroke-stone-400"
      />
      <path
        d="M11 15h18l-4.5 11h-9z"
        strokeWidth="2.2"
        className="stroke-brass-600 dark:stroke-brass-300"
      />
    </svg>
  );
}
