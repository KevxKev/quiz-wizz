// Travels through Olympus in every direction: harbour, library, Scriptorium, lobby, game and hall, with
// the buttons and with the browser's own, again and again. Runs on the LOCAL database in about a
// minute and three quarters and needs a graphics card.
//   npm run test:world                            the address in .env.local
//   npm run test:world -- http://localhost:4101   another one; a production build is best
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

import { STAND_IN_API } from "./youtube-stand-in.mjs";

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]));
const BASE = process.argv.find((a) => a.startsWith("http")) ?? env.NEXT_PUBLIC_SITE_URL, API = env.NEXT_PUBLIC_SUPABASE_URL;
if (new URL(API).hostname !== "127.0.0.1") throw new Error("This test only runs against the local database.");
const status = JSON.parse(execSync("npx supabase status --output json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const secretKey = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
const db = async (path, options = {}) => {
  const response = await fetch(`${API}/rest/v1/${path}`, { ...options, headers: { apikey: secretKey, "Content-Type": "application/json" } });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.status === 204 ? null : response.json().catch(() => null);
};
const rpc = async (name, body) => (await fetch(`${API}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) })).json().catch(() => null);

const startedAt = Date.now(), sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let failures = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "  ok " : "FAIL "} ${String(Math.round((Date.now() - startedAt) / 1000)).padStart(3)}s  ${label}${detail !== "" ? `  (${detail})` : ""}`);
};
const within = async (ms, test) => { for (const end = Date.now() + ms; ;) { if (await Promise.resolve(test()).catch(() => false)) return true; if (Date.now() > end) return false; await sleep(80); } };
const seen = (locator, ms = 8000) => locator.first().waitFor({ timeout: ms }).then(() => true, () => false);

const HEAVY = /\/olympus\/.*\.(glb|ktx2)|\/basis\/|\/draco\//;
async function screen(browser, path, options = {}, { known = true, before } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...options });
  await context.route(/supabase\.(co|com|in)\//, (route) => route.abort());
  await context.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({ contentType: "text/javascript", body: STAND_IN_API }));
  const page = await context.newPage();
  page.problems = []; page.files = [];
  page.on("pageerror", (error) => page.problems.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && /THREE|WebGL|hydrat|shader/i.test(message.text())) page.problems.push(message.text().slice(0, 200)); });
  page.on("request", (request) => { const { pathname } = new URL(request.url()); if (HEAVY.test(pathname)) page.files.push(pathname); });
  await page.addInitScript(() => {
    window.__contexts = 0;
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { if (kind === "webgl2") window.__contexts += 1; return get.call(this, kind, ...rest); };
  });
  if (known) await page.addInitScript(() => sessionStorage.setItem("olympus-entered", "1"));
  if (before) await page.addInitScript(before);
  await page.goto(BASE + path);
  return page;
}
const ready = (page) => page.waitForSelector("[class*=world][data-scene=ready]", { timeout: 60000 });
const link = (page, name) => page.getByRole("link", { name });
const at = (page, path) => new URL(page.url()).pathname === path;
/** The bronze panel before the doors leads to one's own library. */
const unlock = async (page) => {
  // Not the medallion of the main menu, which has the same name and may still be leaving.
  await page.locator("section", { has: page.getByRole("heading", { name: "A LIBRARY OF YOUR OWN" }) }).getByRole("button", { name: "SIGN IN", exact: true }).click({ timeout: 15000 });
  const panel = page.getByRole("dialog", { name: "Your account" });
  await panel.getByLabel("EMAIL").fill(env.DEV_ACCOUNT_EMAIL);
  await panel.getByLabel("PASSWORD", { exact: true }).fill(env.DEV_ACCOUNT_PASSWORD);
  await panel.getByRole("button", { name: "SIGN IN", exact: true }).click();
};
/** The main menu is there and the camera has arrived: its names can be read. */
const home = (page, ms = 12000) => within(ms, async () => at(page, "/") && await link(page, /HOST A GAME/).evaluate((el) => { let v = 1; for (let e = el; e; e = e.parentElement) v *= Number(getComputedStyle(e).opacity); return v > 0.9; }));
const oneWorld = (page) => page.evaluate(() => window.__contexts === 1 && document.querySelectorAll("canvas").length === 1);
const roomIds = [];

async function library(browser) {
  const page = await screen(browser, "/");
  await ready(page); await home(page);
  await sleep(1500);
  check("the library is not downloaded with the main menu", !page.files.some((f) => /library/.test(f)) || page.files.indexOf("/olympus/library.glb") > 8, `${page.files.length} files`);
  await link(page, /LIBRARY OF THE MUSES/).click();
  await page.waitForURL("**/entries");
  await link(page, "MAIN MENU").click();
  check("turning back halfway leads to the main menu", await home(page));
  await link(page, /LIBRARY OF THE MUSES/).click();
  const search = page.getByPlaceholder(/Search/);
  const inside = () => page.waitForSelector("[class*=treasury][data-world][data-shown]", { timeout: 20000 }).then(() => true, () => false);
  check("strangers stop at the closed doors, before a bronze panel", await seen(page.getByRole("heading", { name: "A LIBRARY OF YOUR OWN" }), 15000) && (await search.count()) === 0);
  await unlock(page);
  check("signed in, the camera goes through the doors into the same world", await inside() && await oneWorld(page));
  await search.fill("e");
  await page.evaluate(() => scrollTo(0, 120));
  const down = await page.evaluate(() => scrollY);
  await sleep(300);
  let slowest = 0;
  for (let i = 0; i < 4; i += 1) {
    const t = Date.now();
    await link(page, "SCRIPTORIUM").evaluate((el) => el.click()); // a real click would scroll up first
    await page.getByLabel("Artist or band").waitFor();
    if (!i) await page.getByLabel("Artist or band").fill("Orpheus");
    await page.getByRole("link", { name: "LIBRARY", exact: true }).click();
    await search.waitFor();
    slowest = Math.max(slowest, Date.now() - t);
  }
  check("between shelves and desk nobody waits for the camera", slowest < 2500, `there and back in ${slowest} ms at most`);
  check("the search and the place on the page are kept", (await search.inputValue()) === "e" && await within(1500, async () => Math.abs(await page.evaluate(() => scrollY) - down) < 4), `scrolled ${down}`);
  await link(page, "SCRIPTORIUM").click();
  check("the unfinished song still lies on the desk", await within(3000, async () => (await page.getByLabel("Artist or band").inputValue()) === "Orpheus"));
  await page.goBack();
  check("the browser's Back leads from the desk to the shelves", await seen(search) && at(page, "/entries"));
  await link(page, /MAIN MENU/).click();
  check("and the camera goes back out to the main menu", await home(page) && await oneWorld(page));
  await link(page, /LIBRARY OF THE MUSES/).click();
  check("a second visit leads in again", await inside() && await seen(search));
  await page.goBack();
  check("Back and Forward work through the doors, too", await home(page) && (await page.goForward(), await inside()));
  await page.reload();
  check("a reload shows the songs at once and the world after them", await seen(search, 6000) && await inside());
  await page.getByRole("button", { name: "Your account" }).click();
  await page.getByRole("dialog", { name: "Your account" }).getByRole("button", { name: "SIGN OUT", exact: true }).click();
  check("signing out leads out before the closed doors", await within(12000, () => page.evaluate(() => { const panel = document.querySelector("[class*=hang]"); return panel && getComputedStyle(panel).opacity > 0.95; })) && (await search.count()) === 0);
  await link(page, "MAIN MENU").click();
  check("and from there back to the main menu", await home(page) && await oneWorld(page));
  check("no errors in the library", page.problems.length === 0, page.problems[0]);
  await page.context().close();
}

async function harbour(browser) {
  const page = await screen(browser, "/");
  await ready(page); await home(page);
  for (let i = 0; i < 2; i += 1) {
    await link(page, /JOIN A GAME/).click();
    const there = await seen(page.getByLabel("ROOM CODE"));
    if (!i) check("JOIN A GAME flies to the harbour in the same world", there && at(page, "/join") && await oneWorld(page));
    await sleep(i ? 300 : 2500);
    await link(page, "MAIN MENU").click();
    if (!await home(page)) check("the harbour leads back to the main menu", false);
  }
  await page.goBack();
  check("the harbour leads back, also halfway there and with the browser's Back", await seen(page.getByLabel("ROOM CODE")) && (await page.goForward(), await home(page)));
  // Everything at once: nobody may end up between two places.
  await link(page, /HOST A GAME/).click(); await page.waitForURL("**/host");
  await page.goBack(); await sleep(400); await page.goForward(); await sleep(400); await page.goBack();
  check("impatient steps to and fro end at the main menu", await home(page) && await oneWorld(page));
  check("no errors at the harbour", page.problems.length === 0, page.problems[0]);
  await page.context().close();

  const [direct, phone, books] = await Promise.all([screen(browser, "/join"), screen(browser, "/join", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), screen(browser, "/entries", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })]);
  await Promise.all([seen(direct.getByLabel("ROOM CODE")), seen(phone.getByLabel("ROOM CODE")), seen(books.getByRole("heading", { name: "A LIBRARY OF YOUR OWN" })).then(() => unlock(books)).then(() => seen(books.getByPlaceholder(/Search/)))]);
  await sleep(1800);
  check("who opens the joining page directly sees the harbour without loading a 3D world", direct.files.length === 0 && (await direct.locator("[class*=still]").evaluate((el) => getComputedStyle(el).backgroundImage)).includes("harbour.webp"));
  check("phones join and care for the songs without any 3D", phone.files.length + books.files.length === 0 && (await phone.locator("[class*=harbour]").count()) === 0);
  for (const p of [direct, phone, books]) await p.context().close();
}

const makeRoom = async (page) => {
  await page.getByRole("button", { name: "CREATE ROOM" }).click({ timeout: 40000 });
  let code;
  await within(10000, async () => (code = (await page.locator("body").innerText()).match(/ROOM CODE\s+([A-Z2-9]{5})\b/)?.[1]));
  const [{ id }] = await db(`rooms?code=eq.${code}&select=id`);
  roomIds.push(id);
  return { code, id, read: async () => (await db(`rooms?id=eq.${id}`))[0] };
};

async function game(browser) {
  const page = await screen(browser, "/host");
  const first = await makeRoom(page);
  const menu = page.getByRole("button", { name: "MAIN MENU" }), close = page.getByRole("button", { name: "CLOSE ROOM" });
  const warning = page.getByText("Going back will close the room and game.");
  await menu.click();
  check("MAIN MENU says that it closes the room", await seen(warning, 3000) && at(page, "/host"));
  await page.getByRole("button", { name: "STAY HERE" }).click();
  await page.goBack();
  check("so does the browser's Back, and STAY HERE changes nothing", await seen(warning, 3000) && at(page, "/host") && (await first.read()).closed_at === null);
  await close.click();
  check("the lobby leads back to the main menu", await home(page));
  check("and its room is closed", await within(5000, async () => (await first.read()).closed_at !== null));
  await link(page, /HOST A GAME/).click();
  const room = await makeRoom(page);
  check("HOST A GAME leads to the altar and a new room", room.code !== first.code);
  await page.reload();
  check("a refresh still finds the room again", await seen(page.getByText(room.code)));
  await sleep(2500);
  const players = [];
  for (const name of ["Achilles", "Circe"]) players.push(await rpc("enter_room", { p_code: room.code, p_nickname: name }));
  for (const p of players) await rpc("player_set_ready", { p_room_player_id: p.room_player_id, p_secret: p.secret, p_ready: true });
  await page.evaluate(() => { window.__stumbles = 1; });
  await page.getByRole("button", { name: "START GAME" }).click();
  await within(20000, async () => (await room.read()).status === "clip_playing");
  check("a clip that YouTube refuses once (error 5) is asked for again and plays", await within(5000, () => page.evaluate(() => window.__stumbles === 0 && window.__video.state === 1)) && (await page.getByText(/YouTube is not sending/).count()) === 0);
  await page.goBack();
  const question = page.getByText("Leave the game?");
  check("the browser's Back asks before it leaves a running game", await seen(question, 3000) && at(page, "/host"));
  await page.getByRole("button", { name: "KEEP PLAYING" }).click();
  await sleep(400);
  const before = await room.read();
  await page.reload();
  await sleep(2500); // looking at the page counts as a touch for Chrome, so not before it has decided
  const touch = page.getByRole("button", { name: "Return to the game with sound" });
  check("after a refresh the temple asks for a touch, in its own words", await seen(touch, 6000) && (await page.getByText("CLICK TO RESUME").count()) === 0);
  await touch.click();
  const after = await room.read();
  check("the game went on meanwhile: same round, same clock", after.current_round_id === before.current_round_id && (after.status !== before.status || after.phase_ends_at === before.phase_ends_at));
  check("one touch is enough", await within(2500, async () => (await touch.count()) === 0) && (await page.locator("[data-phase=opening]").count()) === 0);
  await db(`rooms?id=eq.${room.id}`, { method: "PATCH", body: JSON.stringify({ status: "finished", phase_started_at: new Date().toISOString(), phase_ends_at: null }) });
  const lobby = page.getByRole("button", { name: "BACK TO THE LOBBY" });
  await seen(lobby);
  await sleep(14000); // this TV was refreshed: the islands round the sanctuary load again before it can fly past them
  await lobby.click();
  const landed = () => page.locator("[class*=stage]:has(ul[aria-label=Players])").evaluate((el) => !el.inert && Number(getComputedStyle(el).opacity) > 0.9);
  await seen(page.getByRole("button", { name: "SKIP", exact: true }));
  await sleep(6000);
  check("after a game the camera flies round Olympus before the lobby appears", !(await landed()) && await oneWorld(page));
  check("and lands in the lobby, with everybody still there", await within(14000, landed) && await page.getByText(/0 of 2 ready/).isVisible() && (await room.read()).status === "lobby");
  await sleep(1500);
  await menu.click();
  check("with players in the room, MAIN MENU asks first", await seen(warning, 3000) && at(page, "/host"));
  await close.click();
  check("and on to the main menu, in one world", await home(page) && await oneWorld(page));
  const told = await within(5000, async () => (await rpc("player_state", { p_room_player_id: players[0].room_player_id, p_secret: players[0].secret })).gone === "room_closed");
  check("the players' phones are told that the room has closed", told);
  check("no errors on the way", page.problems.length === 0, page.problems[0]);
  await page.context().close();
}

async function plain(browser) {
  // The same ways without 3D, and for people who prefer less motion.
  for (const [name, path, options] of [["the 2D version", "/?scene=off", {}], ["reduced motion", "/", { reducedMotion: "reduce" }]]) {
    const page = await screen(browser, path, options);
    if (!path.includes("off")) await ready(page);
    const ok = [await home(page)];
    await link(page, /JOIN A GAME/).click(); ok.push(await seen(page.getByLabel("ROOM CODE")));
    await link(page, "MAIN MENU").click(); ok.push(await home(page, 4000));
    await link(page, /LIBRARY OF THE MUSES/).click(); await unlock(page); ok.push(await seen(page.getByPlaceholder(/Search/)));
    await link(page, "SCRIPTORIUM").click(); ok.push(await seen(page.getByLabel("Artist or band")));
    await link(page, /MAIN MENU/).click(); ok.push(await home(page, 4000));
    await link(page, /HOST A GAME/).click();
    await makeRoom(page);
    await page.getByRole("button", { name: "MAIN MENU" }).click();
    await page.getByRole("button", { name: "CLOSE ROOM" }).click(); ok.push(await home(page, 4000));
    check(`${name}: every way there and back`, ok.every(Boolean) && page.problems.length === 0, page.problems[0] ?? ok.map(Number).join(""));
    await page.context().close();
  }
}

/** Videos that YouTube refuses for good are replaced before anybody sees them. */
async function refused(browser) {
  const page = await screen(browser, "/host"), room = await makeRoom(page);
  const refuse = (n) => page.evaluate((n) => { const old = window.__refuses ?? { bad: [], good: [] }; window.__refuses = { ...old, left: n, includes(id) { if (this.bad.includes(id)) return true; if (this.good.includes(id)) return false; if (this.left > 0) { this.left -= 1; this.bad.push(id); return true; } this.good.push(id); return false; } }; }, n);
  const bad = () => page.evaluate(() => window.__refuses.bad), songs = () => db(`game_songs?room_id=eq.${room.id}&select=round_number,youtube_video_id&order=round_number`), complaint = page.getByText(/YouTube is not sending/);
  const player = await rpc("enter_room", { p_code: room.code, p_nickname: "Orpheus" });
  await rpc("player_set_ready", { p_room_player_id: player.room_player_id, p_secret: player.secret, p_ready: true });
  await refuse(1);
  await page.getByRole("button", { name: "START GAME" }).click();
  await within(25000, async () => (await room.read()).status === "clip_playing");
  check("a refused first song is replaced during the opening", await within(4000, () => page.evaluate(() => window.__video.state === 1)) && (await bad()).length === 1 && !(await bad()).includes((await songs())[0].youtube_video_id) && (await complaint.count()) === 0);
  await refuse(2);
  await page.getByRole("button", { name: "SKIP TO ANSWER" }).click();
  await within(20000, async () => { const r = await room.read(); return r.current_round_number === 2 && r.status === "clip_playing"; });
  check("two refused songs on standby are replaced behind the answer, and the third plays", await within(4000, () => page.evaluate(() => window.__video.state === 1)) && (await bad()).length === 3 && !(await bad()).includes((await songs())[1].youtube_video_id) && (await complaint.count()) === 0);
  await refuse(99);
  await page.getByRole("button", { name: "SKIP TO ANSWER" }).click();
  await within(20000, async () => (await room.read()).current_round_number === 3);
  check("when YouTube refuses everything the game says so and goes on", await seen(complaint, 45000) && (await bad()).length <= 8 && page.problems.length === 0, `${(await bad()).length} refused`);
  await page.context().close();
}

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
try {
  // Two at a time: each draws a whole world.
  const run = async (list) => { for (const part of await Promise.allSettled(list)) if (part.status === "rejected") check(part.reason.message.split("\n").slice(0, 3).join(" "), false); };
  if (!process.argv.includes("--refused")) await run([library(browser), game(browser)]);
  if (!process.argv.includes("--refused")) await run([harbour(browser), plain(browser)]);
  await run([refused(browser)]);
} finally {
  await browser.close();
  for (const id of roomIds) {
    const players = await db(`room_players?room_id=eq.${id}&select=player_id`);
    await db(`rooms?id=eq.${id}`, { method: "DELETE" });
    if (players.length) await db(`players?id=in.(${players.map((p) => p.player_id).join(",")})`, { method: "DELETE" });
  }
}
console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
process.exit(failures ? 1 : 0);
