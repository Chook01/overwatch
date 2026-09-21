/**
 * The Graver Elite mark: a brown G, a brass E, and the engraver's beam under
 * it. Drawn rather than loaded so it inherits the current theme's colours and
 * needs no network request on the login screen.
 */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size * (40 / 44)}
      viewBox="0 0 44 40"
      role="img"
      aria-label="Graver Elite"
      className="shrink-0"
    >
      <path
        d="M23.8 11.5A9 9 0 1 0 23.8 20.5L23.8 16.5 17.4 16.5"
        fill="none"
        strokeWidth="3.6"
        className="stroke-stone-500 dark:stroke-stone-400"
      />
      <path
        d="M30.6 6.2V25.8M30.6 7.9H40M30.6 16H37.6M30.6 24.1H40"
        fill="none"
        strokeWidth="3.4"
        className="stroke-brass-600 dark:stroke-brass-300"
      />
      <path
        d="M32.2 27.4h4.4L34.4 33z"
        className="fill-brass-600 dark:fill-brass-300"
      />
    </svg>
  );
}
