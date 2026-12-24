/** The lyre of Olympus Night. */
export function LyreMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden>
      <g fill="none" stroke="currentColor" strokeLinecap="round">
        <path strokeWidth="3" d="M25 50C10 40 10 26 17 18c3-4 2-8-1-10M39 50c15-10 15-24 8-32-3-4-2-8 1-10" />
        <path strokeWidth="2.4" d="M15 18h34M23 50h18M26 56h12" />
        <path strokeWidth="1.3" d="M27 18v32M32 18v32M37 18v32" />
      </g>
    </svg>
  );
}
