// Plays one complete 5-round game in real browsers (1 TV + 3 phones) on the LOCAL database.
// Needs `npm run db:start` and `npm run dev` running first. Usage: npm run test:game
// Add --show to watch the browsers. Add --stand-in to replace YouTube with a small stand-in
// player: YouTube sometimes refuses to send video to automated browsers, and this still
// checks everything the game itself does with the player.
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";

import { STAND_IN_API } from "./youtube-stand-in.mjs";

const STAND_IN = process.argv.includes("--stand-in");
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
  const response = await fetch(`${API}/rest/v1/${path}`, { ...options, headers: { apikey: secretKey, "Content-Type": "application/json" } });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.status === 204 ? null : response.json();
};
const asPhone = (path) => fetch(`${API}/rest/v1/${path}`, { headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY } });
/** What the database tells this phone about the game, read the way the phone reads it. */
const pictureOn = async (phone) => {
  const me = await phone.page.evaluate(() => JSON.parse(localStorage.getItem("quiz-wizz-player-session")));
  const response = await fetch(`${API}/rest/v1/rpc/player_state`, { method: "POST", headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ p_room_player_id: me.roomPlayerId, p_secret: me.secret }) });
  return response.json();
};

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
const openScreen = async (name, viewport, { phone = false, clockOff = 0 } = {}) => {
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone });
  const page = await context.newPage();
  // `clockOff`: a phone whose own clock is wrong by so many seconds. Vibrations are written down.
  await page.addInitScript((seconds) => {
    if (seconds) { const now = Date.now.bind(Date); Date.now = () => now() + seconds * 1000; }
    window.__felt = [];
    navigator.vibrate = (pattern) => { window.__felt.push(pattern); return true; };
    // The moment each screen names the champion, on a clock that cannot be wrong.
    const real = () => performance.timeOrigin + performance.now();
    window.__watchChampion = () => {
      window.__namedAt = null;
      const look = () => {
        const tv = document.querySelector("header[class*=title][data-shown]"), phone = document.querySelector("main header[class*=champion]");
        if (tv || phone) window.__namedAt = real(); else requestAnimationFrame(look);
      };
      look();
    };
  }, clockOff);
  // Keeps hold of the background music, which is not part of the page itself.
  await page.addInitScript(() => {
    const Original = window.Audio;
    window.Audio = function (...args) { return (window.__music = new Original(...args)); };
  });
  const screen = { name, page, loads: 0, liveUpdates: 0, liveReady: false, errors: [] };
  const track = (url) => {
    const { host, protocol } = new URL(url);
    if (!/^(https?|wss?):$/.test(protocol)) return;
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
    if (/supabase\.(co|com|in)$/.test(host)) forbidden.push(url);
  };
  // Hosted Supabase addresses are recorded AND blocked.
  await context.route(/supabase\.(co|com|in)\//, (route) => route.abort());
  if (STAND_IN) await context.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({ contentType: "text/javascript", body: STAND_IN_API }));
  context.on("request", (request) => track(request.url()));
  page.on("websocket", (socket) => {
    track(socket.url());
    if (!socket.url().includes("/realtime/")) return;
    socket.on("framereceived", ({ payload }) => {
      const message = String(payload);
      if (/realtime:(host|room):/.test(message) && message.includes("phx_reply") && message.includes('"ok"')) screen.liveReady = true;
      if (message.includes("changed") && message.includes("revision")) screen.liveUpdates += 1;
    });
  });
  page.on("domcontentloaded", () => { screen.loads += 1; }); // real page loads only
  page.on("pageerror", (error) => screen.errors.push(error.message));
  return screen;
};
const sees = (screen, text, timeout = 12000) => screen.page.getByText(text).first().waitFor({ timeout }).then(() => true, () => false);

const tv = await openScreen("TV", { width: 1600, height: 900 });
const phones = [];
// One round per playback mode. New rounds copy the mode of their song, so all songs are
// switched just before the next round is made, and put back at the end.
const songs = await db("quiz_entries?select=id,playback_mode");
const playSongsAs = (mode, ids = songs.map((song) => song.id)) => db(`quiz_entries?id=in.(${ids.join(",")})`, { method: "PATCH", body: JSON.stringify({ playback_mode: mode }) });
const music = () => tv.page.evaluate(() => window.__music && { silent: window.__music.paused || window.__music.volume === 0, volume: window.__music.volume });
let roomId = null;
let strangerId = null;

try {
  console.log("\nThe main menu leads to the altar");
  await tv.page.goto(BASE_URL);
  const enter = tv.page.getByRole("button", { name: "ENTER OLYMPUS" });
  check("Olympus waits behind ENTER OLYMPUS", await enter.waitFor({ timeout: 10000 }).then(() => true, () => false));
  await until("menu picture", () => tv.page.evaluate(() => /ready|flat/.test(document.querySelector("[data-scene]")?.dataset.scene)), 40000);
  await enter.click();
  await tv.page.keyboard.press("Shift"); // no patience for the flight
  const menu = tv.page.getByRole("navigation", { name: "Main menu" });
  await menu.getByRole("link").nth(2).waitFor({ timeout: 10000 }); // they appear one after another
  const wanted = { "JOIN A GAME": "/join", "HOST A GAME": "/host", "LIBRARY OF THE MUSES": "/entries" };
  const links = await menu.getByRole("link").evaluateAll((all) => all.map((a) => [a.querySelector("strong").textContent, a.getAttribute("href")]));
  check("the menu links to hosting, joining and the library", JSON.stringify(Object.fromEntries(links)) === JSON.stringify(wanted));
  await until("menu music", async () => !(await music())?.silent, 6000).catch(() => null);
  check("music plays in the main menu", (await music())?.silent === false);
  await tv.page.screenshot({ path: `${SCREENSHOTS}/0-menu.png` });
  const song = await tv.page.evaluateHandle(() => window.__music);
  const canvas = await tv.page.evaluateHandle(() => document.querySelector("canvas"));
  await tv.page.keyboard.press("ArrowRight"); // the middle one: HOST A GAME
  check("the arrow keys reach HOST A GAME", (await tv.page.evaluate(() => document.activeElement?.getAttribute("href"))) === "/host");
  const before = await song.evaluate((audio) => audio.currentTime);
  await tv.page.keyboard.press("Enter");
  await tv.page.waitForURL("**/host", { timeout: 20000 });
  await tv.page.getByRole("button", { name: "CREATE ROOM" }).waitFor({ timeout: 15000 });
  check("the same 3D world and the same song go on across the page change", await tv.page.evaluate(([audio, view]) => window.__music === audio && !audio.paused && document.querySelector("canvas") === view, [song, canvas]) && (await song.evaluate((audio) => audio.currentTime)) > before);

  console.log("\nTV opens without a login");
  await tv.page.getByRole("button", { name: "CREATE ROOM" }).click();
  const code = await until("room code on TV", async () => (await tv.page.locator("body").innerText()).match(/ROOM CODE\s+([A-Z2-9]{5})\b/)?.[1]);
  roomId = (await db(`rooms?code=eq.${code}&select=id`))[0].id;
  check("the TV creates a room without username or password", (await tv.page.locator("input[type=password]").count()) === 0, code);

  // Another browser with its own guest pass must not control this room, nor see the songs.
  const pass = await (await fetch(`${API}/auth/v1/signup`, { method: "POST", headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "Content-Type": "application/json" }, body: "{}" })).json();
  strangerId = pass.user.id;
  const asStranger = (path, options = {}) => fetch(`${API}/rest/v1/${path}`, { ...options, headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, Authorization: `Bearer ${pass.access_token}`, "Content-Type": "application/json", Prefer: "return=representation" } });
  const isEmpty = async (response) => response.status === 401 || response.status === 403 || (response.ok && (await response.json()).length === 0);
  const start = await asStranger("rpc/start_game", { method: "POST", body: JSON.stringify({ p_room_id: roomId, p_total_rounds: 5 }) });
  const advance = await asStranger("rpc/advance_room", { method: "POST", body: JSON.stringify({ p_room_id: roomId, p_from_status: "lobby", p_round_id: null }) });
  check("another guest cannot start or advance this room", !start.ok && (await advance.text()).includes("not_allowed"));
  check("another guest cannot change this room", await isEmpty(await asStranger(`rooms?id=eq.${roomId}`, { method: "PATCH", body: JSON.stringify({ status: "finished" }) })));
  check("another guest cannot read, add, change or delete songs", await isEmpty(await asStranger("quiz_entries?select=id")) && await isEmpty(await asStranger("quiz_entries", { method: "POST", body: JSON.stringify({ title: "intruder" }) })) && await isEmpty(await asStranger(`quiz_entries?id=eq.${songs[0].id}`, { method: "PATCH", body: JSON.stringify({ title: "intruder" }) })) && await isEmpty(await asStranger(`quiz_entries?id=eq.${songs[0].id}`, { method: "DELETE" })) && (await db("quiz_entries?select=id")).length === songs.length);
  const vault = await openScreen("Vault", { width: 1200, height: 800 });
  await vault.page.goto(`${BASE_URL}/entries`);
  check("without an account the library shows an invitation and no songs", await vault.page.getByRole("heading", { name: "A LIBRARY OF YOUR OWN" }).waitFor({ timeout: 12000 }).then(() => true, () => false) && (await vault.page.getByRole("list", { name: "Songs" }).count()) === 0);
  check("the library had no page errors", vault.errors.length === 0, vault.errors[0]);
  await vault.page.context().close();

  // Everything also arrives without the live connection, only a little later.
  const connecting = Date.now();
  await until("TV live connection", () => tv.liveReady, 30000);
  check("TV live connection is ready", true, `${((Date.now() - connecting) / 1000).toFixed(1)}s after the room`);

  console.log("\nJoining");
  // Hera's phone is 40 seconds fast, Ares's 40 seconds slow: only the database's clock counts.
  for (const [name, clockOff] of [["Zeus", 0], ["Hera", 40], ["Ares", -40]]) {
    const phone = await openScreen(name, { width: 390, height: 844 }, { phone: true, clockOff });
    phones.push(phone);
    await phone.page.goto(`${BASE_URL}/join?room=${code}`);
    if (name === "Ares") {
      await phone.page.getByPlaceholder("Enter nickname").fill("zeus");
      await phone.page.getByRole("button", { name: /enter olympus/i }).click();
      check("a name already in use is not given away, only offered back through the host", await sees(phone, "is already on Olympus") && await phone.page.evaluate(() => localStorage.getItem("quiz-wizz-player-session")) === null);
      await phone.page.getByRole("button", { name: "USE ANOTHER NAME" }).click();
    }
    await phone.page.getByPlaceholder("Enter nickname").fill(name);
    await phone.page.getByRole("button", { name: /enter olympus/i }).click();
    await phone.page.waitForURL("**/answer");
    check(`${name} joins and appears on the TV live`, await sees(tv, name));
  }
  const [zeus, hera, ares] = phones;
  await tv.page.getByRole("button", { name: "START GAME" }).click();
  check("while somebody is not ready, the TV asks before it starts", await sees(tv, "START ANYWAY") && await sees(tv, "Not ready yet: 3") && (await db(`rooms?id=eq.${roomId}`))[0].status === "lobby");
  for (const phone of phones) await phone.page.getByRole("button", { name: /I.M READY/ }).click();
  check("TV shows everyone ready", await sees(tv, "3 of 3 ready"));
  check("no phone has a start button or a choice of rounds", (await Promise.all(phones.map(async (p) => await sees(p, "The game starts on the TV") && (await p.page.getByRole("button", { name: /START|^(5|12|25|50)$/ }).count()) === 0))).every(Boolean));
  const byPhone = await zeus.page.evaluate(() => JSON.parse(localStorage.getItem("quiz-wizz-player-session")));
  const tried = await asStranger("rpc/start_game", { method: "POST", body: JSON.stringify({ p_room_id: roomId, p_total_rounds: 5, p_room_player_id: byPhone.roomPlayerId, p_secret: byPhone.secret }) });
  check("the database refuses a start from a player's phone", !tried.ok && (await tried.text()).includes("not_allowed") && (await db(`rooms?id=eq.${roomId}`))[0].status === "lobby");
  check("phones count the ready flames with the TV", await sees(ares, "3 of 3 flames are gold"));
  const loaded = await zeus.page.evaluate(() => performance.getEntriesByType("resource").map((entry) => entry.name).filter((url) => /\.(glb|mp3|wasm)|draco/.test(url)));
  check("phones load no 3D world and no sound", loaded.length === 0, loaded[0]);
  await zeus.page.screenshot({ path: `${SCREENSHOTS}/1-lobby-phone.png` });
  await tv.page.screenshot({ path: `${SCREENSHOTS}/1-lobby.png` });
  const loadsBefore = [tv, ...phones].map((s) => s.loads);

  await until("lobby music", async () => !(await music()).silent, 5000).catch(() => null);
  check("music plays in the lobby", !(await music()).silent);
  await playSongsAs("audio-video");
  await tv.page.getByRole("button", { name: "START GAME" }).click();
  const room = async () => (await db(`rooms?id=eq.${roomId}`))[0];
  const waitStatus = (wanted, timeout) => until(`status ${wanted}`, async () => { const r = await room(); return r.status === wanted && r; }, timeout);
  const options = (phone) => phone.page.getByRole("button", { name: /^[A-D]\s/ });
  const answer = (phone, letter) => phone.page.getByRole("button", { name: new RegExp(`^${letter}\\s`) }).click();
  // Scores recalculated here, separately from the app: 100 + up to 50 for speed.
  const expectedScores = async () => {
    const rounds = new Map((await db(`rounds?room_id=eq.${roomId}`)).map((r) => [r.id, r]));
    const members = await db(`room_players?room_id=eq.${roomId}&is_host=eq.false`);
    const expected = Object.fromEntries(members.map((m) => [m.nickname, 0]));
    const nameOf = new Map(members.map((m) => [m.player_id, m.nickname]));
    for (const a of await db(`answers?room_id=eq.${roomId}`)) {
      const r = rounds.get(a.round_id);
      if (a.answer_text !== r.correct_answer) continue;
      const bonusWindow = (r.clip_end_seconds - r.clip_start_seconds + 6 - 2) * 1000;
      expected[nameOf.get(a.player_id)] += Math.round(Math.round((100 + Math.max(0, 50 * (1 - a.answered_after_ms / bonusWindow))) * 100) / 100); // first to hundredths, then to whole points
    }
    return expected;
  };
  const seenSongs = new Set();

  console.log("\nOpening");
  const intro = await waitStatus("playing", 5000);
  const introSeconds = (new Date(intro.phase_ends_at) - new Date(intro.phase_started_at)) / 1000;
  check("the first round begins with a 12 s opening", introSeconds === 12, `${introSeconds}s`);
  check("phones are told to look at the TV", await sees(zeus, "Look at the TV"));
  check("the TV shows no question yet", !(await tv.page.locator("body").innerText()).includes("SKIP TO ANSWER"));
  check("title of the temple appears", await tv.page.locator("[data-phase=opening] [data-shown]").waitFor({ timeout: 11000 }).then(() => true, () => false));
  await tv.page.screenshot({ path: `${SCREENSHOTS}/1b-opening.png` });
  const counted = await until("phone countdown", async () => { const n = await hera.page.getByRole("timer").innerText().catch(() => ""); return /^[123]$/.test(n) && { n: Number(n), left: (new Date(intro.phase_ends_at) - Date.now()) / 1000 }; }, 12000).catch(() => null);
  check("a phone with a wrong clock counts 3, 2, 1 with the TV", counted !== null && Math.abs(counted.n - counted.left) < 1.4, counted && `${counted.n} with ${counted.left.toFixed(1)}s left`);
  await until("countdown", async () => new Date(intro.phase_ends_at) - Date.now() < 700, 12000);
  check("music has faded out before the clip", (await music()).silent, `volume ${(await music()).volume}`);

  for (let number = 1; number <= 5; number += 1) {
    console.log(`\nRound ${number}`);
    const current = await until("round starts", async () => { const r = await room(); return r.current_round_number === number && r.status === "clip_playing" && r; }, 15000);
    const roundId = current.current_round_id;
    const [timing] = await db(`rounds?id=eq.${roundId}&select=clip_start_seconds,clip_end_seconds,playback_mode`);
    const given = (new Date(current.phase_ends_at) - new Date(current.phase_started_at)) / 1000;
    check(`full question time (${timing.playback_mode})`, given === Math.max(5, timing.clip_end_seconds - timing.clip_start_seconds), `${given}s`);
    const [secret] = await db(`round_secrets?round_id=eq.${roundId}`);
    const right = secret.correct_answer;
    const wrong = right === "A" ? "B" : "A";
    seenSongs.add(secret.youtube_video_id);
    await Promise.all(phones.map((phone) => until(`${phone.name} sees the question`, async () => (await options(phone).count()) === 4 && options(phone).first().isEnabled())));
    const ring = await zeus.page.locator("[role=timer] circle").last().evaluate((circle) => parseFloat(getComputedStyle(circle).animationDuration));
    check("the phone's ring empties in the time this round really has", Math.abs(ring - given) < 0.05, `${ring}s`);
    if (number === 1) check("another guest cannot read the answer", await isEmpty(await asStranger(`round_secrets?round_id=eq.${roundId}`)));
    const picture = await pictureOn(ares), visible = picture.rounds.find((r) => r.id === roundId);
    check("question reaches all phones; answer still hidden from them", visible.answer_options.length === 4 && visible.correct_answer === null && !visible.youtube_video_id && !visible.entry_title && !picture.answers.some(([n]) => n === number));
    if (number === 1) {
      const closed = await Promise.all(["quiz_entries", "rooms", "rounds", "answers", "room_players", "players", "round_secrets", "player_secrets", "return_requests", "game_songs", "songs", "authored_questions", "profiles"].map((table) => asPhone(`${table}?select=*`)));
      check("phones cannot read any table, the song list included", closed.every((response) => [401, 403].includes(response.status)), closed.map((r) => r.status).join());
      const video = await until("video plays", async () => {
        if (STAND_IN) return tv.page.evaluate(() => window.__video?.state === 1 && window.__video.time);
        for (const frame of tv.page.frames()) {
          if (!frame.url().includes("youtube")) continue;
          const time = await frame.evaluate(() => document.querySelector("video")?.currentTime ?? 0).catch(() => 0);
          if (time > 0) return time;
        }
      }, 10000).catch(() => 0);
      check(STAND_IN ? "TV plays the video clip (stand-in)" : "TV plays the video clip", video > 0, `at ${video.toFixed(1)}s`);
      await tv.page.screenshot({ path: `${SCREENSHOTS}/2-question-tv.png` });
      await zeus.page.screenshot({ path: `${SCREENSHOTS}/2-question-phone.png` });
    }

    const board = tv.page.locator("[data-phase=question]");
    const texts = (await db(`rounds?id=eq.${roundId}&select=answer_options`))[0].answer_options;
    const shown = await board.innerText({ timeout: 5000 }).catch(() => "");
    check("TV shows the question, four answers and nobody answered yet", texts.every((text) => shown.includes(text)) && /ANSWERED\s+0\s*\/\s*3/.test(shown));
    const pictureShown = () => board.locator("[data-on]").count();
    if (STAND_IN) {
      await until("clip runs", () => tv.page.evaluate(() => window.__video?.state === 1), 5000).catch(() => null);
      await tv.page.waitForTimeout(400);
      const clip = await tv.page.evaluate(() => ({ ...window.__video }));
      if (number <= 2 && timing.playback_mode !== "audio-only") check("the clip ran ahead unseen, so its picture is there at once, free of YouTube's buttons", clip.plays === 1 && (await pictureShown()) === 1, `${clip.plays} start(s)`);
      if (timing.playback_mode !== "audio-only") await until("picture", async () => (await pictureShown()) === 1, 5500).catch(() => null);
      check("no pointer reaches the video", await tv.page.evaluate(() => { const box = document.querySelector("[data-video]").getBoundingClientRect(), hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2); return getComputedStyle(document.querySelector("[data-video] > div")).pointerEvents === "none" && getComputedStyle(hit).cursor === "none"; }));
      check("clip starts at its chosen second", clip.time >= timing.clip_start_seconds - 1.5 && clip.time < timing.clip_start_seconds + 4, `${clip.time.toFixed(1)}s of ${timing.clip_start_seconds}s`);
      check("sound and picture follow the mode", clip.muted === (timing.playback_mode === "video-only") && (await pictureShown()) === (timing.playback_mode === "audio-only" ? 0 : 1), timing.playback_mode);
      await tv.page.screenshot({ path: `${SCREENSHOTS}/2-question-${timing.playback_mode}.png` });
    }
    if (timing.playback_mode === "audio-only") check("sound only: the picture stays hidden", (await pictureShown()) === 0 && shown.includes("LISTEN"));

    // The song's position and the moment it was read, to see later whether it jumped.
    const position = () => tv.page.evaluate(() => ({ ...window.__video, at: performance.now() }));
    const before = STAND_IN ? await position() : null;
    // Zeus: always right, first. Hera: right but slower, wrong in round 5. Ares: wrong, silent in round 4.
    await answer(zeus, right);
    check("phone locks the answer", await sees(zeus, "LOCKED IN"));
    check("the phone does not say whether it is right", !/CORRECT|NOT QUITE|POINTS/.test(await zeus.page.locator("body").innerText()));
    if (number === 1) {
      await zeus.page.reload();
      zeus.reloads = 1;
      check("a phone that reloads finds its answer again", await sees(zeus, "LOCKED IN") && (await zeus.page.locator("[data-chosen]").innerText()).trim().startsWith(right));
    }
    await tv.page.waitForTimeout(1200);
    check("TV shows who has answered", (await board.locator("li[data-in]").allInnerTexts()).join().includes("Zeus"));
    await answer(hera, number === 5 ? wrong : right);
    if (number !== 4) await answer(ares, wrong);
    await waitStatus("revealed", number === 4 ? 20000 : 6000);
    check(number === 4 ? "unanswered round closes when time runs out" : "round closes as soon as everyone answered", true);
    const saved = await db(`answers?round_id=eq.${roundId}`);
    check("answers saved", saved.length === (number === 4 ? 2 : 3), `${saved.length}`);
    const said = { zeus: await sees(zeus, "CORRECT", 4000), ares: await sees(ares, number === 4 ? "TIME'S UP" : "NOT QUITE", 4000) };
    check("each phone shows its own result, with the right answer", said.zeus && said.ares && (await ares.page.locator("main h2").first().innerText()).includes(texts["ABCD".indexOf(right)]));
    const [title] = await db(`rounds?id=eq.${roundId}&select=entry_title,correct_answer`);
    check("reveal shows the song on the TV", title.correct_answer === right && (await sees(tv, title.entry_title)), title.entry_title);
    const stage = tv.page.locator("[data-phase=reveal]");
    const lit = await stage.locator("[data-verdict=right]").innerText({ timeout: 4000 }).catch(() => "");
    check("the right answer lights up, the others step back", lit.includes(texts["ABCD".indexOf(right)] ?? right) && (await stage.locator("[data-verdict=wrong]").count()) === 3);
    if (STAND_IN) {
      // The rule: the song goes on from where it is; only the time that went by is added.
      const clip = await position(), expected = before.time + (clip.at - before.at) / 1000;
      check("the song goes on into the reveal from where it was, without a jump or a new load", clip.state === 1 && clip.number === before.number && clip.plays === before.plays && Math.abs(clip.time - expected) < 1.2, `${clip.time.toFixed(1)}s, expected ${expected.toFixed(1)}s`);
    }
    const scores = Object.entries(await expectedScores());
    const listed = () => stage.locator("[aria-label=Standings][data-shown] li").evaluateAll((rows) => rows.sort((a, b) => a.dataset.place - b.dataset.place).map((row) => row.innerText.replace(/,/g, "")));
    const standings = await until("standings", async () => { const rows = await listed(); return rows.length === 3 && rows[0].includes("Zeus") && scores.every(([name, score]) => rows.some((row) => row.includes(name) && new RegExp(`(^|\\s)${score}$`).test(row.trim()))) && rows; }, 6000).catch(() => null);
    check("standings inside the reveal show everyone's new score", standings !== null, (standings ?? await listed()).join(" | ").replace(/\s+/g, " "));

    await playSongsAs({ 1: "audio-only", 2: "video-only" }[number] ?? "audio-video");
    if (number === 1) {
      const begin = Date.now();
      if (STAND_IN) {
        await until("last seconds of the reveal", async () => { const r = await room(); return r.current_round_number === 1 && new Date(r.phase_ends_at) - Date.now() < 1500; }, 20000);
        check("the song lasts until the end of the reveal", (await position()).state === 1);
      }
      await until("auto next round", async () => (await room()).current_round_number === 2, 20000);
      check("next round starts by itself after the 15 s reveal", true, `${((Date.now() - begin) / 1000).toFixed(1)}s after the checks`);
    } else if (number === 2 || number === 3) {
      const vote = (phone) => phone.page.getByRole("button", { name: "WORTHY", exact: true }).click({ timeout: 5000 }).catch(() => {});
      await vote(zeus);
      check("a worthy vote fills the chalice on the TV", await until("vote", async () => /1\s*\/\s*2/.test(await stage.locator("[aria-label='Worthy votes']").innerText()), 4000).catch(() => false));
      await tv.page.screenshot({ path: `${SCREENSHOTS}/3-reveal-tv.png` });
      await vote(hera);
      await waitStatus("worthy_playing", 8000);
      check("worthy vote plays the full song", await sees(zeus, "WORTHY!"));
      const worthy = tv.page.locator("[data-phase=worthy]");
      check("the TV announces it", await worthy.getByText("THE GODS HAVE SPOKEN").first().waitFor({ timeout: 4000 }).then(() => true, () => false));
      if (STAND_IN) {
        const song = await until("full song", () => tv.page.evaluate(() => window.__video?.state === 1 && window.__video), 6000).catch(() => null);
        const picture = await until("its picture", async () => (await worthy.locator("[data-on]").count()) === 1, 6000).catch(() => false); // once YouTube's buttons have left it
        check("the full song plays from its beginning, with picture and sound", song !== null && song.time < 5 && !song.muted && picture, song ? `at ${song.time.toFixed(1)}s` : "not playing");
      }
      await tv.page.waitForTimeout(6000);
      await tv.page.screenshot({ path: `${SCREENSHOTS}/3b-worthy-tv.png` });
      check("the song is not cut short", (await room()).status === "worthy_playing");
      if (STAND_IN && number === 3) {
        await tv.page.evaluate(() => window.__video.finish());
        check("the game goes on by itself when the song ends", await until("next round", async () => (await room()).current_round_number === 4, 6000).catch(() => false));
      } else await tv.page.getByRole("button", { name: "CONTINUE" }).click();
    } else {
      await tv.page.getByRole("button", { name: "SKIP" }).click();
    }
  }

  console.log("\nResults");
  await waitStatus("finished", 10000);
  const watch = (screens) => Promise.all(screens.map((screen) => screen.page.evaluate(() => window.__watchChampion())));
  const namedAt = (screen, timeout = 22000) => until(`${screen.name} names the champion`, () => screen.page.evaluate(() => window.__namedAt), timeout).catch(() => null);
  await watch([tv, ...phones]);
  check("phones send everyone to the TV for the ceremony", await sees(zeus, "Look at the TV"));
  // Reloading in the middle must not give it away either.
  await tv.page.waitForTimeout(3000);
  await ares.page.reload();
  ares.reloads = 1;
  await watch([ares]);
  await sees(ares, "Look at the TV", 5000);
  const suspense = await Promise.all(phones.map(async (phone) => (await phone.page.locator("main").innerText().catch(() => "")).toUpperCase()));
  check("during the ceremony no phone names the champion, a score or a rank", suspense.every((text) => !text.includes("ZEUS") && !text.includes("CHAMPION OF") && !/\bPTS\b/.test(text)), suspense.map((t) => t.replace(/\s+/g, " ").slice(0, 40)).join(" | "));
  await zeus.page.screenshot({ path: `${SCREENSHOTS}/4-ceremony-phone.png` });
  const onTv = await namedAt(tv);
  for (const phone of phones) {
    const later = ((await namedAt(phone)) ?? NaN) - onTv;
    check(`${phone.name}'s phone names the champion just after the TV`, onTv !== null && later > 0 && later < 1500, `${Math.round(later)} ms later`);
  }
  check("5 different songs", seenSongs.size === 5);
  const expected = await expectedScores();
  console.log(`       expected scores: ${JSON.stringify(expected)}`);
  check("ranking is Zeus, Hera, Ares", expected.Zeus > expected.Hera && expected.Hera > expected.Ares && expected.Ares === 0);
  check("stored winner is Zeus", (await room()).winner_name === "Zeus");
  for (const screen of [tv, ...phones]) {
    const shown = await until(`${screen.name} results`, async () => {
      const text = (await screen.page.locator("body").innerText()).replace(/,/g, "");
      // The TV lists everyone; the winner's phone carries the title, the others only say who won.
      const scores = screen === tv ? Object.values(expected) : [expected.Zeus];
      const titled = /CHAMPION OF OLYMPUS/i.test(text);
      if (screen !== tv && screen !== zeus) return !titled && /Zeus won with/i.test(text) && text.includes(`${expected.Zeus} pts`);
      return /CHAMPION OF OLYMPUS\s+ZEUS/i.test(text) && scores.every((score) => new RegExp(`(?<!\\d)${score}\\s*pts`, "i").test(text));
    }, 22000).catch(() => false);
    check(`${screen.name} shows the winner and correct scores`, shown);
  }
  check("the champion is crowned on their own phone", await sees(zeus, "You are the champion!"));
  check("the others see their own place and score", await sees(hera, "2 of 3") && await sees(ares, "3 of 3") && await until("own score", async () => (await hera.page.locator("main").innerText()).includes(`${expected.Hera} pts`), 4000).catch(() => false));
  const felt = await zeus.page.evaluate(() => window.__felt.length);
  check("the phone vibrated for the big moments", felt > 0, `${felt}×`);
  await zeus.page.getByRole("button", { name: "Vibration" }).click();
  const hall = tv.page.locator("[aria-label=Podium]:not([aria-hidden=true] *)");
  check("the podium shows first, second and third", /I\s+Zeus[\s\S]*II\s+Hera[\s\S]*III\s+Ares/.test(await hall.innerText()));
  check("PLAY AGAIN and BACK TO THE LOBBY are there from the start", await tv.page.getByRole("button", { name: "PLAY AGAIN" }).isEnabled() && await tv.page.getByRole("button", { name: "BACK TO THE LOBBY" }).isEnabled());
  check("the music waits for the fanfare", (await music()).silent);
  const ranked = tv.page.locator("[aria-label='Final ranking'][data-shown]");
  await ranked.waitFor({ timeout: 20000 }).catch(() => {});
  const places = (await ranked.locator("li").allInnerTexts().catch(() => [])).map((row) => row.replace(/,/g, "").replace(/\s+/g, " ").trim());
  check("the full ranking lists everyone in order", places.length === 3 && ["Zeus", "Hera", "Ares"].every((name, i) => places[i].includes(`${name} ${expected[name]}`)), places.join(" | "));
  await tv.page.waitForTimeout(3500);
  await tv.page.screenshot({ path: `${SCREENSHOTS}/4-results-tv.png` });
  check("the music returns after the ceremony", await until("music", async () => !(await music()).silent, 9000).catch(() => false));
  await zeus.page.screenshot({ path: `${SCREENSHOTS}/4-results-phone.png` });

  await zeus.page.evaluate(() => { window.__felt = []; });
  await zeus.page.getByRole("button", { name: /PLAY AGAIN/ }).click();
  check("vibration stays off once switched off", (await zeus.page.evaluate(() => window.__felt.length)) === 0);
  check("a vote for another game appears on the TV", await until("vote", async () => /1\s*\/\s*3/.test(await tv.page.locator("[aria-label='Play-again votes']").innerText()), 5000).catch(() => false));
  check("one vote is not enough to start", (await room()).status === "finished");
  for (const phone of [hera, ares]) await phone.page.getByRole("button", { name: /PLAY AGAIN/ }).click();
  await until("new game", async () => { const r = await room(); return r.current_round_number === 1 && r.status !== "finished"; });
  check("everyone votes play again: a new game starts", true);
  check("the new game begins with the opening", (await until("opening", () => tv.page.locator("[data-phase=opening]").count(), 5000).catch(() => 0)) === 1);

  // The end of a game once more, reached directly in the database, for the other two buttons.
  const finishNow = async () => {
    await db(`room_players?room_id=eq.${roomId}`, { method: "PATCH", body: JSON.stringify({ is_ready: false }) });
    await db(`rooms?id=eq.${roomId}`, { method: "PATCH", body: JSON.stringify({ status: "finished", phase_started_at: new Date().toISOString(), phase_ends_at: null }) });
    await hall.waitFor({ state: "attached", timeout: 6000 });
  };
  await finishNow();
  await tv.page.getByRole("button", { name: "PLAY AGAIN" }).click();
  check("PLAY AGAIN works during the ceremony", await until("rematch", async () => { const r = await room(); return r.status === "playing" && r.current_round_number === 1; }, 6000).catch(() => false));
  await finishNow();
  await watch([tv, ...phones]);
  // Someone who joins during the ceremony waits for the champion like everybody else.
  const late = await openScreen("Late", { width: 360, height: 640 }, { phone: true });
  await late.page.goto(`${BASE_URL}/join?room=${code}`);
  await late.page.getByPlaceholder("Enter nickname").fill("Late");
  await late.page.getByRole("button", { name: /enter olympus/i }).click();
  await late.page.waitForURL("**/answer");
  check("a late guest joins the ceremony without a spoiler", await sees(late, "Look at the TV") && !(await late.page.locator("main").innerText()).includes("CHAMPION OF"));
  await watch([late]);
  await tv.page.getByRole("button", { name: "SKIP CEREMONY" }).click();
  const skipped = await namedAt(tv, 3000), told = await Promise.all([...phones, late].map((phone) => namedAt(phone, 5000)));
  check("SKIP CEREMONY on the TV tells the phones too, after the TV", skipped !== null && told.every((at) => at !== null && at > skipped), told.map((at) => `${Math.round(at - skipped)} ms`).join(", "));
  check("the late guest had no page errors", late.errors.length === 0, late.errors[0]);
  await late.page.context().close();
  await tv.page.getByRole("button", { name: "BACK TO THE LOBBY" }).click();
  check("BACK TO THE LOBBY leads there with everyone in it", await sees(tv, "0 of 4 ready") && (await room()).status === "lobby" && (await sees(zeus, /I.M READY/)));
  await tv.page.waitForTimeout(1000);
  await tv.page.keyboard.press("Shift");
  check("any key cuts the flight round Olympus short", await tv.page.waitForFunction(() => { const el = document.querySelector("[class*=stage]:has(ul[aria-label=Players])"); return el && !el.inert && Number(getComputedStyle(el).opacity) > 0.9; }, null, { timeout: 7000 }).then(() => true, () => false));

  console.log("\nLive sync and isolation");
  [tv, ...phones].forEach((screen, i) => {
    check(`${screen.name} updated live, without reloading`, screen.liveUpdates > 0 && screen.loads === loadsBefore[i] + (screen.reloads ?? 0), `${screen.liveUpdates} live updates`);
    check(`${screen.name} had no page errors`, screen.errors.length === 0, screen.errors[0]);
  });
  check("no request to any hosted Supabase database", forbidden.length === 0, forbidden[0]);
  console.log("       addresses contacted:", [...hosts].map(([host, count]) => `${host} ×${count}`).join(", "));
} catch (error) {
  check(error.message.split("\n")[0], false);
  for (const screen of [tv, ...phones]) await screen.page.screenshot({ path: `${SCREENSHOTS}/failure-${screen.name}.png` }).catch(() => {});
} finally {
  await browser.close();
  for (const mode of new Set(songs.map((song) => song.playback_mode))) await playSongsAs(mode, songs.filter((song) => song.playback_mode === mode).map((song) => song.id));
  const removeGuest = (id) => fetch(`${API}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: { apikey: secretKey, Authorization: `Bearer ${secretKey}` } });
  if (strangerId) await removeGuest(strangerId);
  if (roomId) {
    const [{ host_user_id: guestId }] = await db(`rooms?id=eq.${roomId}&select=host_user_id`);
    const members = await db(`room_players?room_id=eq.${roomId}&select=player_id`);
    await db(`rooms?id=eq.${roomId}`, { method: "DELETE" });
    if (members.length) await db(`players?id=in.(${members.map((m) => m.player_id).join(",")})`, { method: "DELETE" });
    if (guestId) await removeGuest(guestId);
  }
}
console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
process.exit(failures ? 1 : 0);
