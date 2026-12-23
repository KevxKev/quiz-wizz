// Plays one complete 5-round game in real browsers (1 TV + 3 phones) on the LOCAL database.
// Needs `npm run db:start` and `npm run dev` running first. Usage: npm run test:game
// Add --show to watch the browsers.
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";


const SCREENSHOTS = "test-results";
const env = Object.fromEntries(
  readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const BASE_URL = env.NEXT_PUBLIC_SITE_URL;
const API = env.NEXT_PUBLIC_SUPABASE_URL;
if (new URL(API).hostname !== "127.0.0.1") throw new Error("This test only runs against the local database.");
const status = JSON.parse(execSync("npx supabase status --output json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const secretKey = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;

const db = async (path, options = {}) => {
  const response = await fetch(`${API}/rest/v1/${path}`, { ...options, headers: { apikey: secretKey } });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.status === 204 ? null : response.json();
};
const asPhone = (path) => fetch(`${API}/rest/v1/${path}`, { headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY } });

const startedAt = Date.now();
let failures = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "  ok " : "FAIL "} ${((Date.now() - startedAt) / 1000).toFixed(0).padStart(3)}s  ${label}${detail ? `  (${detail})` : ""}`);
};
const until = async (label, fn, timeoutMs = 12000) => {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

mkdirSync(SCREENSHOTS, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "chrome",
  headless: !process.argv.includes("--show"),
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const hosts = new Map(); // address -> number of requests
const forbidden = [];
const openScreen = async (name, viewport) => {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const screen = { name, page, loads: 0, liveUpdates: 0, liveReady: false, errors: [] };
  const track = (url) => {
    const { host, protocol } = new URL(url);
    if (!/^(https?|wss?):$/.test(protocol)) return;
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
    if (/supabase\.(co|com|in)$/.test(host)) forbidden.push(url);
  };
  // Hosted Supabase addresses are recorded AND blocked.
  await context.route(/supabase\.(co|com|in)\//, (route) => route.abort());
  context.on("request", (request) => track(request.url()));
  page.on("websocket", (socket) => {
    track(socket.url());
    if (!socket.url().includes("/realtime/")) return;
    socket.on("framereceived", ({ payload }) => {
      if (String(payload).includes("Subscribed to PostgreSQL")) screen.liveReady = true;
      if (String(payload).includes("postgres_changes") && String(payload).includes("commit_timestamp")) screen.liveUpdates += 1;
    });
  });
  page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) screen.loads += 1; });
  page.on("pageerror", (error) => screen.errors.push(error.message));
  return screen;
};
const sees = (screen, text, timeout = 12000) => screen.page.getByText(text).first().waitFor({ timeout }).then(() => true, () => false);

const tv = await openScreen("TV", { width: 1600, height: 900 });
const phones = [];
let roomId = null;

try {
  console.log("\nHost login");
  await tv.page.goto(`${BASE_URL}/host`);
  await tv.page.getByLabel("USERNAME").fill(env.DEV_HOST_USERNAME);
  await tv.page.getByLabel("PASSWORD").fill("wrong-password");
  await tv.page.getByRole("button", { name: "SIGN IN" }).click();
  check("wrong password is refused", await sees(tv, "Wrong username or password."));
  await tv.page.getByLabel("PASSWORD").fill(env.DEV_HOST_PASSWORD);
  await tv.page.getByRole("button", { name: "SIGN IN" }).click();
  await tv.page.getByRole("button", { name: "CREATE ROOM" }).click();
  const code = await until("room code on TV", async () => (await tv.page.locator("body").innerText()).match(/ROOM CODE\s+([A-Z2-9]{5})\b/)?.[1]);
  roomId = (await db(`rooms?code=eq.${code}&select=id`))[0].id;
  check("host signs in and creates a room", true, code);

  // The TV misses players who join before its live connection is up (it catches up on the
  // next change), so wait for it like a real party would, and report how long it took.
  const connecting = Date.now();
  await until("TV live connection", () => tv.liveReady, 30000);
  check("TV live connection is ready", true, `${((Date.now() - connecting) / 1000).toFixed(1)}s after the room`);

  console.log("\nJoining");
  for (const name of ["Zeus", "Hera", "Ares"]) {
    const phone = await openScreen(name, { width: 390, height: 844 });
    phones.push(phone);
    await phone.page.goto(`${BASE_URL}/join?room=${code}`);
    if (name === "Ares") {
      await phone.page.getByPlaceholder("Enter nickname").fill("zeus");
      await phone.page.getByRole("button", { name: /enter olympus/i }).click();
      check("a name already in use is refused", await sees(phone, "Nickname already taken"));
    }
    await phone.page.getByPlaceholder("Enter nickname").fill(name);
    await phone.page.getByRole("button", { name: /enter olympus/i }).click();
    await phone.page.waitForURL("**/answer");
    check(`${name} joins and appears on the TV live`, await sees(tv, name));
  }
  const [zeus, hera, ares] = phones;
  for (const phone of phones) await phone.page.getByRole("button", { name: /I.M READY/ }).click();
  check("TV shows everyone ready", await sees(tv, "3 of 3 ready"));
  await tv.page.screenshot({ path: `${SCREENSHOTS}/1-lobby.png` });
  const loadsBefore = [tv, ...phones].map((s) => s.loads);

  await tv.page.getByRole("button", { name: "START GAME" }).click();
  const room = async () => (await db(`rooms?id=eq.${roomId}`))[0];
  const waitStatus = (wanted, timeout) => until(`status ${wanted}`, async () => { const r = await room(); return r.status === wanted && r; }, timeout);
  const options = (phone) => phone.page.getByRole("button", { name: /^[A-D]\s/ });
  const answer = (phone, letter) => phone.page.getByRole("button", { name: new RegExp(`^${letter}\\s`) }).click();
  const seenSongs = new Set();

  for (let number = 1; number <= 5; number += 1) {
    console.log(`\nRound ${number}`);
    const current = await until("round starts", async () => { const r = await room(); return r.current_round_number === number && r.status === "clip_playing" && r; }, 15000);
    const roundId = current.current_round_id;
    const [secret] = await db(`round_secrets?round_id=eq.${roundId}`);
    const right = secret.correct_answer;
    const wrong = right === "A" ? "B" : "A";
    seenSongs.add(secret.youtube_video_id);
    await Promise.all(phones.map((phone) => until(`${phone.name} sees the question`, async () => (await options(phone).count()) === 4 && options(phone).first().isEnabled())));
    const [visible] = await (await asPhone(`rounds?id=eq.${roundId}`)).json();
    check("question reaches all phones; answer still hidden from them", visible.correct_answer === null && visible.youtube_video_id === null && visible.entry_title === null);
    if (number === 1) {
      check("phones cannot read the song list", [401, 403].includes((await asPhone("quiz_entries?select=*")).status));
      const video = await until("video plays", async () => {
        for (const frame of tv.page.frames()) {
          if (!frame.url().includes("youtube")) continue;
          const time = await frame.evaluate(() => document.querySelector("video")?.currentTime ?? 0).catch(() => 0);
          if (time > 0) return time;
        }
      }, 10000).catch(() => 0);
      check("TV plays the video clip", video > 0, `at ${video.toFixed(1)}s`);
      await tv.page.screenshot({ path: `${SCREENSHOTS}/2-question-tv.png` });
      await zeus.page.screenshot({ path: `${SCREENSHOTS}/2-question-phone.png` });
    }

    // Zeus: always right, first. Hera: right but slower, wrong in round 5. Ares: wrong, silent in round 4.
    await answer(zeus, right);
    check("phone locks the answer", await sees(zeus, "LOCKED IN"));
    await tv.page.waitForTimeout(1200);
    await answer(hera, number === 5 ? wrong : right);
    if (number !== 4) await answer(ares, wrong);
    await waitStatus("revealed", number === 4 ? 20000 : 6000);
    check(number === 4 ? "unanswered round closes when time runs out" : "round closes as soon as everyone answered", true);
    const saved = await db(`answers?round_id=eq.${roundId}`);
    check("answers saved", saved.length === (number === 4 ? 2 : 3), `${saved.length}`);
    const [title] = await db(`rounds?id=eq.${roundId}&select=entry_title,correct_answer`);
    check("reveal shows the song on the TV", title.correct_answer === right && (await sees(tv, title.entry_title)), title.entry_title);

    if (number === 1) {
      await tv.page.screenshot({ path: `${SCREENSHOTS}/3-reveal-tv.png` });
      const begin = Date.now();
      await until("auto next round", async () => (await room()).current_round_number === 2, 20000);
      check("next round starts by itself after the 15 s reveal", true, `${((Date.now() - begin) / 1000).toFixed(1)}s after the checks`);
    } else if (number === 2) {
      for (const phone of [zeus, hera]) await phone.page.getByRole("button", { name: "WORTHY", exact: true }).click({ timeout: 5000 }).catch(() => {});
      await waitStatus("worthy_playing", 8000);
      check("worthy vote plays the full song", await sees(zeus, "WORTHY!"));
      await tv.page.getByRole("button", { name: "CONTINUE" }).click();
    } else {
      await tv.page.getByRole("button", { name: "SKIP" }).click();
    }
  }

  console.log("\nResults");
  await waitStatus("finished", 10000);
  check("5 different songs", seenSongs.size === 5);
  // Scores recalculated here, separately from the app: 100 + up to 50 for speed.
  const rounds = new Map((await db(`rounds?room_id=eq.${roomId}`)).map((r) => [r.id, r]));
  const members = await db(`room_players?room_id=eq.${roomId}&is_host=eq.false`);
  const expected = Object.fromEntries(members.map((m) => [m.nickname, 0]));
  const nameOf = new Map(members.map((m) => [m.player_id, m.nickname]));
  for (const a of await db(`answers?room_id=eq.${roomId}`)) {
    const r = rounds.get(a.round_id);
    if (a.answer_text !== r.correct_answer) continue;
    const bonusWindow = (r.clip_end_seconds - r.clip_start_seconds + 6 - 2) * 1000;
    expected[nameOf.get(a.player_id)] += Math.round(100 + Math.max(0, 50 * (1 - a.answered_after_ms / bonusWindow)));
  }
  console.log(`       expected scores: ${JSON.stringify(expected)}`);
  check("ranking is Zeus, Hera, Ares", expected.Zeus > expected.Hera && expected.Hera > expected.Ares && expected.Ares === 0);
  check("stored winner is Zeus", (await room()).winner_name === "Zeus");
  for (const screen of [tv, ...phones]) {
    const shown = await until(`${screen.name} results`, async () => {
      const text = (await screen.page.locator("body").innerText()).replace(/,/g, "");
      // The TV lists everyone; phones show the champion's score only.
      const scores = screen === tv ? Object.values(expected) : [expected.Zeus];
      return /CHAMPION OF OLYMPUS\s+ZEUS/i.test(text) && scores.every((score) => new RegExp(`(?<!\\d)${score}\\s*pts`, "i").test(text));
    }).catch(() => false);
    check(`${screen.name} shows the winner and correct scores`, shown);
  }
  await tv.page.screenshot({ path: `${SCREENSHOTS}/4-results-tv.png` });
  await zeus.page.screenshot({ path: `${SCREENSHOTS}/4-results-phone.png` });

  for (const phone of phones) await phone.page.getByRole("button", { name: /PLAY AGAIN/ }).click();
  await until("new game", async () => { const r = await room(); return r.current_round_number === 1 && r.status !== "finished"; });
  check("everyone votes play again: a new game starts", true);

  console.log("\nLive sync and isolation");
  [tv, ...phones].forEach((screen, i) => {
    check(`${screen.name} updated live, without reloading`, screen.liveUpdates > 0 && screen.loads === loadsBefore[i], `${screen.liveUpdates} live updates`);
    check(`${screen.name} had no page errors`, screen.errors.length === 0, screen.errors[0]);
  });
  check("no request to any hosted Supabase database", forbidden.length === 0, forbidden[0]);
  console.log("       addresses contacted:", [...hosts].map(([host, count]) => `${host} ×${count}`).join(", "));
} catch (error) {
  check(error.message.split("\n")[0], false);
  for (const screen of [tv, ...phones]) await screen.page.screenshot({ path: `${SCREENSHOTS}/failure-${screen.name}.png` }).catch(() => {});
} finally {
  await browser.close();
  if (roomId) {
    const members = await db(`room_players?room_id=eq.${roomId}&select=player_id`);
    await db(`rooms?id=eq.${roomId}`, { method: "DELETE" });
    if (members.length) await db(`players?id=in.(${members.map((m) => m.player_id).join(",")})`, { method: "DELETE" });
  }
}
console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
process.exit(failures ? 1 : 0);
