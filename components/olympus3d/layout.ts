// Where things stand in the sanctuary, in three.js axes (x right, y up, z towards the
// camera). The first group repeats numbers from art/olympus/build_sanctuary.py; change
// both together.

const STEP = 7;
const RISE = 2.8;
const BRAZIER_X = [9.4, 7.6, 6.4, 5.5];

export type Vec3 = [number, number, number];

/** One brazier per player place, in joining order: nearest pair first, left then right. */
export const BRAZIERS: Vec3[] = Array.from({ length: 8 }, (_, i) => {
  const k = Math.floor(i / 2);
  return [(i % 2 ? 1 : -1) * BRAZIER_X[k], RISE * k + 2.4, -(1.5 + STEP * k)];
});

export const PLACES = BRAZIERS.length;

export const DOORWAY = { center: [0, 13.9, -40.2] as Vec3, width: 5, height: 8 };

/** Full scale of the baked light textures (LIGHT_MAX in the Blender script). */
export const LIGHT_RANGE = 2;

// ── Framing ──────────────────────────────────────────────────────────────────
export const CAMERA = {
  fov: 40,
  designAspect: 16 / 9,
  home: [0, 7.4, 30.5] as Vec3,
  /** The way to the lobby when nothing leads there from the menu: on a circle round `pivot` to
      `home`. Angle in degrees from the front, clockwise from above; the flight begins at the
      part `from` of it. (The whole circle is the main menu's opening, see CameraRig.) */
  arrival: { seconds: 16, from: 0.6, angle: 148, radius: 142, height: 28, pivot: [0, 13, -45] as Vec3 },
  /** Screen position of the stair axis and of eye level (0–1). The left third of the
      screen belongs to the join panel, so the temple stands right of centre. */
  axisX: 0.625,
  eyeY: 0.535,
};

/** The game's opening, in seconds. The database decides how long it lasts in total
    (migration 20261223200000); the walk through the amphitheatre fills what is left. */
export const OPENING = { enter: 4.6, countdown: 3 };

// The Temple of Dionysus, from art/olympus/build_theatre.py; change both together. The front
// of its facade is the plane z = 0, where `unit` page units (see --u in the CSS) are 1 unit.
export const THEATRE = {
  unit: 50,
  middle: 9, // height shown at the centre of the screen
  eye: [0, 8.4, 27.7] as Vec3,
  entrance: { at: [6, 21, 67] as Vec3, middle: 9.5, wide: 1.55 },
  picture: { center: [0, 11.28, -0.04] as Vec3, width: 17.2, height: 9.36 },
  corners: [[-12.93, 2.4, 3], [12.93, 2.4, 3]] as Vec3[],
  braziers: [[-8.2, 21.39, -1.4], [8.2, 21.39, -1.4], [-19.01, 2.4, 17.43], [19.01, 2.4, 17.43]] as Vec3[],
  roof: [0, 20.2, -1.4] as Vec3,
  seats: { center: [0, 22] as [number, number], radius: 17, rows: 14, deep: 2.1, rise: 0.95 },
};

/** The four answer panels, in page units on the 1600 × 900 board (left, top, width, height). */
export const ANSWER_PANELS = [[130, 636], [810, 636], [130, 744], [810, 744]].map(([x, y]) => ({ x, y, width: 660, height: 92 }));

/** The marble tablet of the standings, from art/olympus/build_tablet.py: the middle of its text
    panel. The page's tablet has the same place and size, in page units. It comes from the sky. */
export const TABLET = { center: [13.4, 10.86, 0.76] as Vec3, sky: 17 };

/** What the screen shows of the facade: the page point at its centre and the enlargement. The
    page's board follows the same numbers, so text and marble move as one. `eye` only changes how
    the things in front of and behind the facade look. */
export type Framing = { zoom: number; x: number; y: number; eye: Vec3 };
export const FRAMINGS = {
  question: { zoom: 1, x: 800, y: 450, eye: THEATRE.eye },
  /** Makes room for the tablet on the right. */
  reveal: { zoom: 0.95, x: 856, y: 446, eye: [1.7, 7.2, 26.2] as Vec3 },
  /** The whole temple with its dancers. */
  party: { zoom: 0.64, x: 800, y: 236, eye: [0, 6.4, 34] as Vec3 },
  /** The video as large as it gets with the golden columns beside it. */
  film: { zoom: 1.45, x: 800, y: 306, eye: [0, 9.4, 30] as Vec3 },
} satisfies Record<string, Framing>;

/** Seconds from the start of the celebration until the camera goes to the video, and how long
    it takes. The song plays from the start; none of this delays the game. */
export const WORTHY = { party: 3.4, approach: 2.1 };

// ── The Hall of Champions, from art/olympus/build_hall.py; change both together ─────────────
// Its page plane is z = 0 too, with the same 50 page units to 1 unit.
const page = (x: number, y: number, z: number): Vec3 => [(x - 800) / 50, 9 + (450 - y) / 50, z];
export type Place3 = "First" | "Second" | "Third";
export const HALL = {
  /** Where the flames of the top three burn, and how far each block has to rise. */
  podium: {
    First: { flame: [0, 9.25, -1.3] as Vec3, rise: 8.4 },
    Second: { flame: [-4.86, 7.45, -1.3] as Vec3, rise: 6.6 },
    Third: { flame: [4.86, 6.65, -1.3] as Vec3, rise: 5.8 },
  } satisfies Record<Place3, { flame: Vec3; rise: number }>,
  crown: [0, 11.55, -1.75] as Vec3,
  halo: [0, 12.63, -9] as Vec3,
  /** The eclipse behind the champion; it lines up with the halo seen from `rest`. */
  eclipse: { center: [0, 18.7, -62] as Vec3, radius: 8.2 },
  braziers: [[-7.81, 19.45, -20.7], [7.81, 19.45, -20.7], [-12.5, 3.2, 9.5], [12.5, 3.2, 9.5]] as Vec3[],
  /** The text panels of the two steles, in page units; they rise only as high as needed. */
  stele: { left: 44, right: 1196, width: 360, top: 186, bottom: 776 },
  top: page(800, 490, 0)[1],
};

const HEAD = 58; // height of a stele's title, in page units
/** Which places the ranking shows and how high its rows and the steles are. Up to 16 players,
    everyone is listed; beyond that the podium already shows the first three, and very large
    groups get several pages. */
export function hallRanking(players: number) {
  const from = players > 16 ? 3 : 0, most = 17;
  const rows = Math.min(most, players - from), full = HALL.stele.bottom - HALL.stele.top;
  const row = Math.min(44, (full - HEAD) / Math.max(1, rows));
  return { from, rows, row, pages: Math.max(1, Math.ceil((players - from) / most)), height: Math.max(350, HEAD + rows * row) };
}

export { ceremonyFor } from "@/lib/ceremony";

/** Nothing but stars: the temple sinks out of this view and the hall rises into it. */
const STARS: Framing = { zoom: 1, x: 800, y: -1080, eye: [0, 8.4, 28] };
export const HALL_FRAMINGS = {
  stars: STARS,
  afar: { zoom: 0.6, x: 800, y: 440, eye: [-9, 14, 46] as Vec3 },
  third: { zoom: 1.42, x: 960, y: 566, eye: [-1.5, 6.8, 25] },
  second: { zoom: 1.42, x: 640, y: 566, eye: [1.5, 6.8, 25] },
  champion: { zoom: 1.3, x: 800, y: 494, eye: [-1.6, 6.4, 25] },
  rest: { zoom: 1, x: 800, y: 450, eye: [0, 8.4, 28] },
} satisfies Record<string, Framing>;
/** From place to place, in seconds: up to the stars, which all places share, or into the clouds. */
export const FLIGHTS = { rise: 2.1, clouds: 0.6 };

export const MOON = { center: [0, 51, -190] as Vec3, radius: 41 };

/** Colours of the Celestial Olympus world, linear and above 1 where they should glow. */
export const LIGHT = {
  joined: [0.3, 0.68, 1.0] as Vec3,
  ready: [1.0, 0.62, 0.2] as Vec3,
  fog: "#0d1433",
  haze: 0.0062,
};

// ── The way to Olympus, from art/olympus/build_gateway.py; change both together ─────────────
// One axis leads from the main menu's camera through the Divine Gate, past the altar of the
// Summoning, to the stair of the temple. All of it floats in front of the sanctuary.
export type RealmView = "menu" | "harbour" | "vault" | "gate" | "altar";
export type Spot = { at: Vec3; turn: number; scale: number };
export const DESTINATIONS = ["join", "host", "entry"] as const;
export type Destination = (typeof DESTINATIONS)[number];

export const REALM = {
  altar: { at: [0, -9, 56], turn: 0, scale: 1 } as Spot,
  gate: { at: [0, -12, 88], turn: 0, scale: 1 } as Spot,
  /** The treasury of songs stands behind the same kind of gate. */
  vault: { at: [46, 3, -22], turn: -0.62, scale: 0.72 } as Spot,
  harbour: { at: [-58, 6, 36], turn: 0.2, scale: 0.9 } as Spot,
  door: { half: 4.6, height: 13.5, floor: 1.2, depth: -0.5 },
  gateFlames: [[-7.6, 3.35, 8.6], [7.6, 3.35, 8.6], [-16.2, 12.55, -0.4], [16.2, 12.55, -0.4]] as Vec3[],
  harbourFlames: [[0, 4.1, 0], [-2.08, 1.85, 7.4], [2.08, 1.85, 7.4], [-2.08, 1.85, 15.4], [2.08, 1.85, 15.4]] as Vec3[],
  /** Rock around the foot of the sanctuary's forecourt, which the lobby never shows. */
  foot: [0, -7.5, 2] as Vec3,
  footFlames: [[-13.4, 8.05, 20.85], [13.4, 8.05, 20.85]] as Vec3[],
  /** The centrepiece above the altar, and the bowls on the colonnade; from the altar's own floor. */
  star: 6.9,
  altarFlames: [42, 114, -42, -114].map((a): Vec3 => [Math.sin((a * Math.PI) / 180) * 9.3, 9.05, -Math.cos((a * Math.PI) / 180) * 9.3]),
  /** Where the names of the destinations stand in the main menu. */
  signs: { join: [-57, 3.6, 50], host: [-21, -9, 24], entry: [36.5, 1.6, -13] } as Record<Destination, Vec3>,
  /** Cinema: there is only one Athena, on her harbour, and one pair of dancers on their islet. Both
      stand elsewhere for the main menu than for the Summoning and the lobby. They change places
      while the camera passes the gate and its marble fills the picture (`Realm.tsx`, atGate). */
  mooring: { at: [50.5, 22, -101], turn: -0.5, scale: 1.15 } as Spot,
  dancers: { menu: { at: [66, 17, -128], turn: 0.4, scale: 1.45 } as Spot, lobby: { at: [-66, 36, -150], turn: 2.2, scale: 1.5 } as Spot },
  /** Islands that only the main menu sees; copies of the sanctuary's islet. */
  far: [
    { at: [104, 4, -92], turn: 1.4, scale: 1.7 }, { at: [96, 32, -150], turn: 0.2, scale: 2.6 },
  ] as Spot[],
};

/** How each stop is looked at. The gates have theirs in their own measure, so both gates fill
    the screen alike. `x`, `y`: where the axis and eye level stand on screen; `drift`: how far
    the camera breathes; `fog`: how soon the distance disappears in the night. */
export type Stop = { eye: Vec3; look: Vec3; fov: number; x: number; y: number; drift: number; fog: number };
const atGate: Stop = { eye: [0, 6.6, 40], look: [0, 6.6, 0], fov: 40, x: 0.635, y: 0.715, drift: 0.6, fog: 0.0045 };
export const STOPS: Record<RealmView, Stop> = {
  menu: { eye: [-54, 27, 116], look: [-13, 3, -40], fov: 33, x: 0.5, y: 0.5, drift: 2.2, fog: 0.0026 },
  /** Low over the landing where Athena stands, with the great temple beyond. The page's still of
      this view (public/olympus/harbour.webp) follows `x`: see TvHarbour.module.css. */
  harbour: { eye: [-68, 11.4, 69], look: [-45, 11, 0], fov: 36.5, x: 0.62, y: 0.55, drift: 0, fog: 0.0035 },
  vault: { ...atGate, x: 0.5 }, // behind the bronze panel, which hangs in the middle
  gate: atGate,
  altar: { eye: [0, -2.4, 80], look: [0, -2.4, 56], fov: 40, x: 0.5, y: 0.44, drift: 0.5, fog: 0.0045 },
};

// ── The Library of the Muses, from art/olympus/build_muses.py; change both together ──────────
// Inside the treasury, in the same measure as the gate in front of it (REALM.vault): the floor lies
// at 1.2, the nave leads towards -z into the round hall, whose middle is `center`.
export const LIBRARY = {
  center: [0, 1.2, -34] as Vec3,
  wall: 12.9,
  /** Directions of the great windows, in degrees from straight ahead, clockwise from above. */
  windows: [-60, -30, 0],
  lamps: {
    nave: [-1, 1].flatMap((s) => [5.9, 11.1, 16.3, 21.5].map((y): Vec3 => [s * 6.18, 6.5, -y])),
    hall: [[-6.92, 6.5, -27.08], [-9.45, 6.5, -31.47], [-9.45, 6.5, -36.53], [-6.92, 6.5, -40.92], [-2.53, 6.5, -43.45], [2.53, 6.5, -43.45], [6.92, 6.5, -40.92], [9.45, 6.5, -36.53], [9.45, 6.5, -31.47], [6.92, 6.5, -27.08]] as Vec3[],
    archive: [[-0.68, 3.75, -40.46], [5.26, 3.75, -30.18], [-5.26, 3.75, -37.82], [0.68, 3.75, -27.54]] as Vec3[],
    desk: [-14.53, 3.68, -23.97] as Vec3,
  },
  lyre: [0, 6.8, -34] as Vec3,
};
export type LibraryView = "archive" | "desk";
export const LIBRARY_STOPS: Record<LibraryView, Stop> = {
  archive: { eye: [4.4, 5.6, -26.4], look: [-5, 5.6, -42.7], fov: 50, x: 0.5, y: 0.5, drift: 0.12, fog: 0.0026 },
  desk: { eye: [-11.1, 5.2, -27.6], look: [-17.3, 5.2, -24], fov: 48, x: 0.5, y: 0.4, drift: 0.05, fog: 0.0026 },
};
/** Seen from the main menu, the moon stands behind the great temple. */
export const MENU_MOON: Vec3 = [74, 0, 30];
