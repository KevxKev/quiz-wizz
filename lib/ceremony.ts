// The victory ceremony of the Hall of Champions. It is timed from the moment the database ended
// the last round, so the TV and every phone know, to the second, what may be told already.

/** One place of the podium: at `roll` its block rises without a name, to a drum roll; at `told`
    the flame lights and the name appears. The waits are those of podium.mp3 and victory.mp3. */
type Honour = { roll: number; told: number };
const honour = (roll: number, wait: number): Honour => ({ roll, told: roll + wait });

/** The ceremony, in seconds from the end of the last round: third, a pause, second, a longer
    pause, and the champion after the longest drum roll. */
function ceremony(players: number) {
  const begin = 4.7, wait = 1.8;
  const third = honour(begin, wait), second = honour(players > 2 ? 8.1 : begin, wait);
  const first = honour(players > 2 ? 11.6 : players > 1 ? 8.2 : begin, 2.8);
  const plan = { third, second, first, tablets: first.told + 1.5, crown: first.told + 3.6 };
  const { tablets, crown } = plan;
  // A place nobody takes counts as told from the start, so the marks are always in order.
  const of = (place: Honour, exists: boolean) => (exists ? [place.roll, place.told] : [0, 0]);
  return { ...plan, marks: [...of(third, players > 2), ...of(second, players > 1), first.roll, first.told, tablets + 0.9, crown] as readonly number[] };
}
const CEREMONIES = [0, 1, 2, 3].map(ceremony);
export const ceremonyFor = (players: number) => CEREMONIES[Math.min(3, players)];

/** Phones speak a moment after the TV, so a small difference between the clocks can never make
    them the first to name the champion. */
const AFTER_TV = 0.4;
const PHONE_MARKS = CEREMONIES.map((plan) => plan.marks.slice(0, 6).map((mark) => mark + AFTER_TV) as readonly number[]);
/** third: block, name; second: block, name; champion: drum roll, name. */
export const phoneMarksFor = (players: number) => PHONE_MARKS[Math.min(3, players)];
