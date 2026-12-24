import css from "./TvTemple.module.css";

/** One bunch of grapes per player; it ripens (`data-in` on a parent) when they have acted. */
export function Grapes() {
  return (
    <svg viewBox="0 0 30 34" aria-hidden className={css.grapes}>
      <path d="M15 8C15 4 17 2 21 2M15 7c-4-5-9-4-11-2 3 4 7 5 11 2Z" className={css.leaf} />
      {[[8, 13], [15, 12.5], [22, 13], [11.5, 19], [18.5, 19], [15, 25], [15, 18]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="4.1" />)}
    </svg>
  );
}
