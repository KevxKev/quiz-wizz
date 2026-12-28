// Checks accounts on the LOCAL database, as people use them, in real browsers and with the emails
// that the local mailbox catches: creating one, confirming, signing in and out, a lost password,
// every setting, deleting; joining a room as a guest and with an account; the choice about one's songs;
// and that hosting is untouched by all of it. Needs `npm run db:start` and `npm run dev` running.
//   npm run test:accounts              (about two minutes; not at the same time as the other tests)
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";

import { STAND_IN_API } from "./youtube-stand-in.mjs";

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const API = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, MAIL = "http://127.0.0.1:54324";
const BASE = process.argv.find((a) => a.startsWith("http")) ?? env.NEXT_PUBLIC_SITE_URL;
if (new URL(API).hostname !== "127.0.0.1") throw new Error("This test only runs against the local database.");
const status = JSON.parse(execSync("npx supabase status --output json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const secretKey = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
const SHOTS = "test-results/accounts";
mkdirSync(SHOTS, { recursive: true });

const startedAt = Date.now(), errors = [], forbidden = [];
let failures = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "  ok " : "FAIL "} ${String(Math.round((Date.now() - startedAt) / 1000)).padStart(3)}s  ${label}${detail !== "" ? `  (${detail})` : ""}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const db = async (path, options = {}) => {
  const r = await fetch(`${API}/rest/v1/${path}`, { ...options, headers: { apikey: secretKey, "Content-Type": "application/json", Prefer: "return=representation" } });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
};
const users = async () => (await (await fetch(`${API}/auth/v1/admin/users?per_page=1000`, { headers: { apikey: secretKey } })).json()).users;
const TAG = `acc${Date.now().toString(36)}`, PASS = "olive tree 77", address = (name) => `${TAG}-${name}@example.com`;
/** The newest message to this address after `since`, with its code and its link. */
const mail = async (to, since, timeout = 12_000) => {
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(250)) {
    const { messages } = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
    const found = messages?.find((m) => new Date(m.Created).getTime() >= since);
    if (!found) continue;
    const { HTML, Subject } = await (await fetch(`${MAIL}/api/v1/message/${found.ID}`)).json();
    return { html: HTML, subject: Subject, code: HTML.match(/>(\d{6})</)?.[1], link: HTML.match(/href="([^"]+)"/)?.[1].replaceAll("&amp;", "&") };
  }
  return null;
};
/** Direct, without a browser: a confirmed account with songs. */
const ready = async (name, songs) => {
  const email = address(name.toLowerCase());
  const user = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: { apikey: secretKey, "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PASS, email_confirm: true, user_metadata: { player_name: name } }) })).json();
  if (songs) await db("quiz_entries", { method: "POST", body: JSON.stringify(Array.from({ length: songs }, (_, i) => ({ owner_id: user.id, title: `Song ${i} of ${name} ${TAG}`, artist: `${name} ${i}`, creator: TAG, category: "Test", youtube_video_id: `${TAG.slice(-5)}${name.slice(0, 2)}${String(i).padStart(4, "0")}`, clip_start_seconds: 5, clip_end_seconds: 20, playback_mode: "audio-video", prompt_text: "Which song?", answer_options: ["One", "Two", "Three", "Four"], correct_answer: "A", is_active: true }))) });
  return { id: user.id, email, name };
};

const browser = await chromium.launch({ channel: "chrome" });
const open = async (size = { width: 390, height: 780 }, storage) => {
  const phone = size.width < 500;
  const context = await browser.newContext({ viewport: size, hasTouch: phone, isMobile: phone, reducedMotion: "reduce", ...(storage && { storageState: storage }) });
  await context.route(/youtube\.com|ytimg\.com/, (route) => route.abort());
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => { if (/supabase\.(co|in)$/.test(new URL(request.url()).hostname)) forbidden.push(request.url()); });
  return page;
};
const seen = (locator, timeout = 9000) => locator.first().waitFor({ timeout }).then(() => true, () => false);
const panel = (page) => page.getByRole("dialog", { name: "Your account" });
const button = (page, name) => page.getByRole("button", { name });
const press = (page, name) => panel(page).getByRole("button", { name, exact: true }).click();
const title = (page, name) => seen(panel(page).getByRole("heading", { name }));
const signIn = async (page, email, password = PASS) => { const p = panel(page); await p.getByLabel("EMAIL").fill(email); await p.getByLabel("PASSWORD", { exact: true }).fill(password); await press(page, "SIGN IN"); };
const medallion = (page) => page.getByRole("button", { name: /^(SIGN IN|ENTER YOUR CODE|Your account)/ });
const playerIn = async (room, name) => (await db(`room_players?room_id=eq.${room.id}&nickname=eq.${encodeURIComponent(name)}`))[0];

const rooms = [];
/** A room of a guest TV that needs no screen. */
const room = async () => {
  const { access_token: pass } = await (await fetch(`${API}/auth/v1/signup`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: "{}" })).json();
  const code = Array.from({ length: 5 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
  const call = async (name, body) => { const r = await fetch(`${API}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${pass}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }); return r.status === 204 ? null : r.json(); };
  const made = await call("open_room", { p_code: code, p_replaces: null });
  rooms.push(made.id);
  return { id: made.id, code, call };
};

// ── 1. A new account, from an invitation to a game and back to it ───────────
async function newcomer() {
  const game = await room(), email = address("nia"), page = await open();
  await page.goto(`${BASE}/join?room=${game.code}`);
  check("a guest sees the way to an account, and may ignore it", await seen(button(page, /Do you have an account/)) && await button(page, "ENTER OLYMPUS").isVisible());
  await button(page, /Do you have an account/).click();
  await press(page, "Create an account");
  const p = panel(page);
  check("password managers know the fields", await p.getByLabel("EMAIL").getAttribute("autocomplete") === "username" && await p.getByLabel("PASSWORD", { exact: true }).getAttribute("autocomplete") === "new-password");
  await p.getByLabel("PLAYER NAME").fill("  Nia   Nova ");
  await p.getByLabel("EMAIL").fill(email);
  await p.getByLabel("PASSWORD", { exact: true }).fill("short");
  await press(page, "CREATE MY ACCOUNT");
  check("a short password is not accepted", await p.getByLabel("PASSWORD", { exact: true }).evaluate((e) => !e.checkValidity()));
  await p.getByLabel("PASSWORD", { exact: true }).fill(PASS);
  const since = Date.now() - 1000;
  await press(page, "CREATE MY ACCOUNT");
  check("the code is asked for on the same page", await title(page, "Look at your email"));
  await page.screenshot({ path: `${SHOTS}/code.png` });
  const message = await mail(email, since);
  check("the email brings a code and a link of this site", Boolean(message?.code) && message.link.startsWith(`${env.NEXT_PUBLIC_SITE_URL}/account/confirm?token_hash=`) && message.subject.includes(message.code));
  check("the link remembers the room", new URL(message.link).searchParams.get("to")?.endsWith(`/join?room=${game.code}`), new URL(message.link).searchParams.get("to"));

  // Back from the mail program the phone may have reloaded the page.
  await page.reload();
  await button(page, /Do you have an account/).click();
  check("after a reload the question for the code is still there, and so is the room", await title(page, "Look at your email") && page.url().endsWith(`/join?room=${game.code}`));
  await p.getByLabel("CODE").fill(message.code === "000000" ? "111111" : "000000");
  await press(page, "CONFIRM");
  check("a wrong code is refused", await seen(p.getByText("That code is wrong or too old")));
  await p.getByLabel("CODE").fill(`${message.code.slice(0, 3)} ${message.code.slice(3)}`);
  await press(page, "CONFIRM");
  check("the right one goes back to joining, with name and room filled in", await seen(button(page, /Signed in as Nia Nova/)) && await page.getByLabel("YOUR NAME").inputValue() === "Nia Nova" && await page.getByLabel("ROOM CODE").inputValue() === game.code);
  check("without songs nobody is asked about them", await button(page, "ENTER OLYMPUS").isVisible() && !await page.getByText("Bring your music").isVisible());
  await button(page, "ENTER OLYMPUS").click();
  check("and the game begins with the account", await seen(page.getByRole("heading", { name: "Nia Nova" })) && Boolean((await playerIn(game, "Nia Nova"))?.account_id) && !(await playerIn(game, "Nia Nova")).contributes);
  check("the profile was made with the chosen name", (await db(`profiles?player_name=eq.Nia%20Nova&order=created_at.desc`)).length >= 1);

  // The same address once more: nobody learns that it is taken.
  const other = await open();
  await other.goto(`${BASE}/`);
  await medallion(other).click();
  await press(other, "Create an account");
  await panel(other).getByLabel("PLAYER NAME").fill("Spy");
  await panel(other).getByLabel("EMAIL").fill(email);
  await panel(other).getByLabel("PASSWORD", { exact: true }).fill("another password");
  await press(other, "CREATE MY ACCOUNT");
  check("registering a known address says the same as a new one", await title(other, "Look at your email"));
  await other.context().close();

  // Signing out during the wait changes nothing about the seat.
  await page.goto(`${BASE}/`);
  await medallion(page).click();
  await press(page, "SIGN OUT");
  await seen(page.getByRole("button", { name: "SIGN IN" }));
  await page.goto(`${BASE}/answer`);
  check("signing out does not cost a player their place", await seen(page.getByRole("heading", { name: "Nia Nova" })));
  await page.context().close();
}

// ── 2. Confirming by the link; the wrong ways to sign in; a lost password ───
async function links() {
  const email = address("leo"), page = await open({ width: 1280, height: 800 });
  await page.goto(`${BASE}/entries`);
  await button(page, "CREATE AN ACCOUNT").click();
  const p = panel(page);
  await p.getByLabel("PLAYER NAME").fill("Leo");
  await p.getByLabel("EMAIL").fill(email);
  await p.getByLabel("PASSWORD", { exact: true }).fill(PASS);
  let since = Date.now() - 1000;
  await press(page, "CREATE MY ACCOUNT");
  await title(page, "Look at your email");
  const first = await mail(email, since);

  // Before confirming, on another device: the password alone is not enough.
  await sleep(1100);
  const phone = await open();
  await phone.goto(`${BASE}/`);
  await medallion(phone).click();
  await signIn(phone, email, "not the password");
  check("a wrong password is refused, without saying what was wrong", await seen(panel(phone).getByText("Wrong email or password.")));
  await signIn(phone, address("nobody"));
  check("an unknown address gets the same answer", await seen(panel(phone).getByText("Wrong email or password.")));
  since = Date.now() - 500;
  await signIn(phone, email);
  check("an unconfirmed account is asked for its code, and gets a new one", await title(phone, "Look at your email") && Boolean((await mail(email, since))?.code));
  await phone.context().close();

  // The link opens in another tab of the same browser.
  const link = (await mail(email, since)).link;
  const tab = await page.context().newPage();
  await tab.goto(link.replace(env.NEXT_PUBLIC_SITE_URL, BASE));
  check("opening the link alone does nothing yet, and its key leaves the address", await seen(button(tab, "CONFIRM MY EMAIL")) && !tab.url().includes("token") && !(await users()).find((u) => u.email === email)?.email_confirmed_at);
  await tab.screenshot({ path: `${SHOTS}/confirm.png` });
  await button(tab, "CONFIRM MY EMAIL").click();
  check("one press confirms", await seen(tab.getByText("Welcome to Olympus")) && Boolean((await users()).find((u) => u.email === email)?.email_confirmed_at));
  check("the way back is the page where the message was asked for", new URL(first.link).searchParams.get("to").endsWith("/entries") && await tab.getByRole("link", { name: "TO THE MAIN MENU" }).getAttribute("href") === "/");
  check("and the first tab, still waiting, opens its doors by itself", await seen(page.getByRole("heading", { name: /The Library/ }), 12_000));
  await tab.goto(link.replace(env.NEXT_PUBLIC_SITE_URL, BASE));
  await button(tab, "CONFIRM MY EMAIL").click();
  check("a link works once", await seen(tab.getByText("This link has been used already")));
  await tab.goto(`${BASE}/account/confirm?token_hash=x&type=signup&to=https://example.com/join`);
  check("no link leads out of the game", (await tab.goto(`${BASE}/account/confirm?type=nonsense&to=//example.com/join`), await tab.getByRole("link", { name: "TO THE MAIN MENU" }).getAttribute("href")) === "/");

  // Forgotten password.
  const lost = await open();
  await lost.goto(`${BASE}/`);
  await medallion(lost).click();
  await press(lost, "Forgot your password?");
  await panel(lost).getByLabel("EMAIL").fill(address("nobody"));
  await press(lost, "SEND ME A CODE");
  check("asking for an unknown address says the same as for a known one", await title(lost, "Look at your email"));
  await press(lost, "Another address");
  await press(lost, "Forgot your password?");
  await sleep(1100);
  since = Date.now() - 500;
  await panel(lost).getByLabel("EMAIL").fill(email);
  await press(lost, "SEND ME A CODE");
  const recovery = await mail(email, since);
  check("the recovery email goes to a page of this site", Boolean(recovery?.code) && recovery.link.includes("type=recovery"));
  await panel(lost).getByLabel("CODE").fill(recovery.code);
  await press(lost, "GO ON");
  await panel(lost).getByLabel("NEW PASSWORD", { exact: true }).fill("a second olive tree");
  await press(lost, "SAVE MY PASSWORD");
  check("the code leads to a new password, and inside", await title(lost, "Leo"));
  await press(lost, "SIGN OUT");
  await medallion(lost).click();
  await signIn(lost, email);
  check("the old password no longer works", await seen(panel(lost).getByText("Wrong email or password.")));
  await signIn(lost, email, "a second olive tree");
  check("the new one does", await title(lost, "Leo"));
  await lost.context().close();
  await page.context().close();
}

// ── 3. The profile and its settings ─────────────────────────────────────────
async function settings() {
  const eli = await ready("Eli", 3), page = await open();
  await page.goto(`${BASE}/`);
  await medallion(page).click();
  await signIn(page, eli.email);
  check("the profile shows the name and the number of songs", await title(page, "Eli") && await seen(panel(page).getByText("3 songs")));
  await page.screenshot({ path: `${SHOTS}/profile.png` });
  await page.reload();
  check("the session outlives a reload", await seen(page.getByRole("button", { name: "Your account: Eli" })));
  const later = await open(undefined, await page.context().storageState());
  await later.goto(`${BASE}/`);
  check("and the browser being closed", await seen(later.getByRole("button", { name: "Your account: Eli" })));

  const p = panel(page), change = async (row) => { await medallion(page).click(); await press(page, "SETTINGS"); await button(p, row).click(); };
  await change(/Player name/);
  await p.getByLabel("PLAYER NAME").fill("Elias");
  await press(page, "SAVE");
  check("the player name can be changed", await seen(p.getByText("Elias")) && (await db(`profiles?id=eq.${eli.id}`))[0].player_name === "Elias");
  await page.screenshot({ path: `${SHOTS}/settings.png` });
  await p.getByRole("button", { name: "Close", exact: true }).click();

  await change(/^Password/);
  await p.getByLabel("CURRENT PASSWORD", { exact: true }).fill("wrong");
  await p.getByLabel("NEW PASSWORD", { exact: true }).fill("cypress and moon");
  await press(page, "SAVE MY PASSWORD");
  check("a new password needs the current one", await seen(p.getByText("That is not your current password.")));
  await p.getByLabel("CURRENT PASSWORD", { exact: true }).fill(PASS);
  await press(page, "SAVE MY PASSWORD");
  check("then it is changed", await title(page, "Account settings"));
  await p.getByRole("button", { name: "Close", exact: true }).click();

  await change(/^Email/);
  const next = address("elias"), since = Date.now() - 500;
  await p.getByLabel("NEW EMAIL").fill(next);
  await p.getByLabel("CURRENT PASSWORD", { exact: true }).fill("cypress and moon");
  await press(page, "CHANGE MY EMAIL");
  check("a new email is announced at both addresses", await title(page, "Two messages are on their way"));
  const [old, fresh] = [await mail(eli.email, since), await mail(next, since)];
  const tab = await page.context().newPage(), agree = async (message) => { await tab.goto(message.link.replace(env.NEXT_PUBLIC_SITE_URL, BASE)); await button(tab, "I AGREE").click(); };
  await agree(fresh);
  check("one agreement is not enough", await seen(tab.getByText("Thank you. One more")) && (await users()).some((u) => u.id === eli.id && u.email === eli.email));
  await agree(old);
  check("with the second the email changes", await seen(tab.getByText("Your new email counts from now on")) && (await users()).some((u) => u.id === eli.id && u.email === next));
  await tab.close();
  await p.getByRole("button", { name: "Close", exact: true }).click();

  // Deleting.
  await change(/Delete my account/);
  await press(page, "DELETE FOR GOOD");
  check("deleting wants to be confirmed", await p.getByRole("checkbox").evaluate((e) => !e.checkValidity()) && (await db(`quiz_entries?owner_id=eq.${eli.id}`)).length === 3);
  await p.getByRole("checkbox").check();
  await p.getByLabel("CURRENT PASSWORD", { exact: true }).fill("wrong");
  await press(page, "DELETE FOR GOOD");
  check("and wants the password", await seen(p.getByText("That is not your current password.")));
  await p.getByLabel("CURRENT PASSWORD", { exact: true }).fill("cypress and moon");
  await press(page, "DELETE FOR GOOD");
  check("then account, profile and songs are gone", await title(page, "Your account is deleted") && !(await users()).some((u) => u.id === eli.id) && (await db(`profiles?id=eq.${eli.id}`)).length === 0 && (await db(`quiz_entries?owner_id=eq.${eli.id}`)).length === 0);
  await press(page, "CLOSE");
  await page.reload();
  check("the browser knows nobody any more", await seen(page.getByRole("button", { name: "SIGN IN" })) && !(await page.evaluate(() => JSON.stringify(localStorage))).includes("example.com"));
  // The other browser still believes in it.
  await later.reload();
  check("another device is signed out as soon as it asks", await seen(later.getByRole("button", { name: "SIGN IN" })));
  await later.context().close();
  await page.context().close();
}

// ── 4. Libraries of two people on one computer ──────────────────────────────
async function shelves() {
  const [ida, udo] = [await ready("Ida", 4), await ready("Udo", 2)], page = await open({ width: 1280, height: 800 });
  await page.goto(`${BASE}/entries`);
  check("without an account the library invites instead of showing songs", await seen(page.getByRole("heading", { name: /A LIBRARY/ })) && !await page.getByRole("list", { name: "Songs" }).isVisible());
  await button(page, "SIGN IN").click();
  await signIn(page, ida.email);
  const cards = page.getByRole("list", { name: "Songs" }).getByRole("listitem");
  check("signing in opens the doors to one's own songs", await seen(page.getByText("4 songs in the keeping")) && await cards.count() === 4 && (await cards.allTextContents()).every((t) => t.includes("of Ida")));
  await page.getByRole("button", { name: "Your account" }).click();
  await press(page, "SIGN OUT");
  check("signing out closes them", await seen(page.getByRole("heading", { name: /A LIBRARY/ })) && !await page.getByText("of Ida").first().isVisible());
  await button(page, "SIGN IN").click();
  await signIn(page, udo.email);
  await seen(page.getByText("2 songs in the keeping"));
  check("the next person on this computer sees only theirs", (await cards.allTextContents()).every((t) => t.includes("of Udo")) && await cards.count() === 2);
  check("the browser kept nothing of the first", !(await page.evaluate(() => JSON.stringify(localStorage))).includes("of Ida"));
  await page.goto(`${BASE}/submit?edit=${(await db(`quiz_entries?owner_id=eq.${ida.id}&limit=1`))[0].id}`);
  check("a song of somebody else cannot be opened by its address", await seen(page.getByText("This song is not in the Library")));
  await page.context().close();
}

// ── 5. Joining with songs ───────────────────────────────────────────────────
async function bringing() {
  const game = await room(), zoe = await ready("Zoe", 5), page = await open();
  await page.goto(`${BASE}/join?room=${game.code}`);
  await button(page, /Do you have an account/).click();
  await press(page, "Close");
  check("closing the panel leaves everything as it was", await page.getByLabel("ROOM CODE").inputValue() === game.code && await button(page, "ENTER OLYMPUS").isVisible());
  await button(page, /Do you have an account/).click();
  await signIn(page, zoe.email);
  check("a registered player is asked about their songs, with the number", await seen(button(page, "INCLUDE MY 5 SONGS")) && await button(page, "PLAY WITHOUT MY SONGS").isVisible() && await page.getByLabel("YOUR NAME").inputValue() === "Zoe");
  await page.screenshot({ path: `${SHOTS}/bring.png` });
  await page.getByLabel("YOUR NAME").press("Enter");
  await sleep(600);
  check("the Enter key does not answer for them", !await playerIn(game, "Zoe"));
  await button(page, "INCLUDE MY 5 SONGS").click();
  const own = page.getByRole("switch", { name: /Bring my 5 songs/ });
  check("one press and they are in, with their songs", await seen(own) && await own.getAttribute("aria-checked") === "true" && (await playerIn(game, "Zoe")).contributes);
  await own.click();
  await page.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute("aria-checked") === "false");
  await sleep(400);
  check("in the lobby they may change their mind", !(await playerIn(game, "Zoe")).contributes);
  await page.reload();
  check("the choice outlives a reload", await seen(own) && await own.getAttribute("aria-checked") === "false");

  // The same account on a second phone, without the first one's session.
  const second = await open();
  await second.goto(`${BASE}/join?room=${game.code}`);
  await button(second, /Do you have an account/).click();
  await signIn(second, zoe.email);
  await button(second, "PLAY WITHOUT MY SONGS").click();
  check("a second phone of the same account takes over instead of taking a second place", await seen(second.getByRole("heading", { name: "Zoe" })) && await seen(page.getByText("You play on another phone")) && (await db(`room_players?room_id=eq.${game.id}&is_host=eq.false`)).length === 1);

  // A guest in the lobby who signs in on this phone.
  const max = await ready("Max", 1), guest = await open();
  await guest.goto(`${BASE}/join?room=${game.code}`);
  await guest.getByLabel("YOUR NAME").fill("Maxi");
  await button(guest, "ENTER OLYMPUS").click();
  check("a guest is not asked about songs", await seen(guest.getByRole("heading", { name: "Maxi" })) && !await guest.getByRole("switch").isVisible());
  await guest.goto(`${BASE}/`);
  await medallion(guest).click();
  await signIn(guest, max.email);
  await title(guest, "Max");
  await guest.goto(`${BASE}/answer`);
  const his = guest.getByRole("switch", { name: "Bring my 1 song" });
  check("signed in later, the same player may bring their songs, and does not by default", await seen(his) && await his.getAttribute("aria-checked") === "false" && (await playerIn(game, "Maxi")).account_id === max.id);
  await game.call("start_game", { p_room_id: game.id, p_total_rounds: 5 });
  await seen(guest.getByText("Look at the TV"));
  check("once the game runs there is nothing left to choose", !await guest.getByRole("switch").isVisible());
  for (const x of [page, second, guest]) await x.context().close();
}

// ── 6. The TV and the account do not touch each other ───────────────────────
async function hosting() {
  const una = await ready("Una", 2), page = await open({ width: 1280, height: 800 });
  await page.goto(`${BASE}/`);
  await button(page, "ENTER OLYMPUS").click({ timeout: 25_000 });
  await medallion(page).click({ timeout: 25_000 });
  await signIn(page, una.email);
  await title(page, "Una");
  await page.goto(`${BASE}/host`);
  const create = button(page, /CREATE|SUMMON|OPEN/);
  await seen(create, 25_000);
  await create.first().click();
  check("a room opens as ever", await seen(button(page, "START GAME"), 30_000));
  const code = await page.locator('[style*="--wide"]').first().textContent();
  const [mine] = await db(`rooms?code=eq.${code}`);
  rooms.push(mine.id);
  check("it belongs to the TV, not to the account signed in there", mine.host_user_id !== una.id);
  await button(page, /^MUSIC: DIVINE MIX/).click();
  await page.getByRole("radio", { name: /Among Friends/ }).click();
  await seen(button(page, /^MUSIC: AMONG FRIENDS/));
  await sleep(500);
  check("the host chooses where the music comes from", (await db(`rooms?id=eq.${mine.id}`))[0].catalogue === "friends");
  await page.screenshot({ path: `${SHOTS}/lobby.png` });
  // Signed out in another tab.
  await page.evaluate(() => localStorage.removeItem("olympus-account"));
  await page.reload();
  check("signing out does not close the room", await seen(button(page, /START GAME|CONTINUE|RETURN|REOPEN/), 30_000) && (await db(`rooms?id=eq.${mine.id}`))[0].closed_at === null);
  await page.context().close();
}

// ── A whole evening on real screens: one brings songs, one keeps theirs, one is a guest; and again ──
async function evening() {
  const [kev, joe] = [await ready("Kevan", 6), await ready("Joela", 6)], tv = await open({ width: 1280, height: 720 });
  await tv.context().route("https://www.youtube.com/iframe_api", (route) => route.fulfill({ contentType: "text/javascript", body: STAND_IN_API }));
  await tv.goto(`${BASE}/host?scene=off`);
  await button(tv, /CREATE|SUMMON|OPEN/).first().click({ timeout: 25_000 });
  await seen(button(tv, "START GAME"), 30_000);
  const [game] = await db(`rooms?code=eq.${await tv.locator('[style*="--wide"]').first().textContent()}`);
  rooms.push(game.id);
  const token = await tv.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*auth-token$/.test(k)).map((k) => JSON.parse(localStorage.getItem(k)).access_token)[0]);
  const now = async () => (await db(`rooms?id=eq.${game.id}`))[0];
  /** The TV's own next step, without waiting for the clock. */
  const until = async (status, round) => { for (let i = 0; i < 60; i += 1) { const r = await now(); if (r.status === status && (!round || r.current_round_number === round)) return r; await fetch(`${API}/rest/v1/rpc/advance_room`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ p_room_id: game.id, p_from_status: r.status, p_round_id: r.current_round_id, p_winner_name: null }) }); } throw new Error(`the game never came to ${status}`); };
  const join = async (who, choice) => {
    const page = await open();
    await page.goto(`${BASE}/join?room=${game.code}`);
    if (who) { await button(page, /Do you have an account/).click(); await signIn(page, who.email); await button(page, choice).click(); }
    else { await page.getByLabel("YOUR NAME").fill("Mother"); await button(page, "ENTER OLYMPUS").click(); }
    await seen(page.getByRole("heading", { name: who?.name ?? "Mother" }));
    return page;
  };
  const phones = await Promise.all([join(kev, "INCLUDE MY 6 SONGS"), join(joe, "PLAY WITHOUT MY SONGS"), join(null)]), [kevs, joes, mothers] = phones;
  check("the TV says how many bring songs, and not who", await seen(tv.getByText("1 player brings songs")));
  await button(tv, /^MUSIC:/).click();
  await tv.getByRole("radio", { name: /Among Friends/ }).click();
  await seen(button(tv, /^MUSIC: AMONG FRIENDS/));
  for (const p of phones) await button(p, /READY/).first().click();
  await button(tv, "5").first().click().catch(() => {});
  await seen(tv.getByText("3 of 3 ready")); // or START GAME asks first
  await button(tv, "START GAME").click();
  await sleep(1200);
  const list = await db(`game_songs?room_id=eq.${game.id}&order=round_number`);
  check("Joela's and the guest's library stay out; Kevan's songs are in", list.length >= 5 && list.some((s) => s.source === "personal") && list.every((s) => s.source === "grand" || s.contributor_name === "Kevan"), list.map((s) => s.source).join());
  const credit = /From (the|your) library/, early = [], late = [], expected = { Kevan: 0, Joela: 0, Mother: 0 };
  for (let n = 1; n <= 5; n += 1) {
    const r = await until("clip_playing", n), song = list[n - 1], [secret] = await db(`round_secrets?round_id=eq.${r.current_round_id}`), mine = song.source === "personal";
    await Promise.all(phones.map((p) => button(p, new RegExp(`^${secret.correct_answer}\\s`)).click({ timeout: 12_000 })));
    if (await Promise.all([tv, ...phones].map((p) => p.locator("body").innerText())).then((t) => t.some((x) => credit.test(x) || /50% points/i.test(x)))) early.push(n);
    // Skipping ahead must not overtake an answer that is still on its way.
    let arrived = 0; for (let i = 0; i < 60 && arrived < 3; i += 1) { arrived = (await db(`answers?round_id=eq.${r.current_round_id}`)).length; if (arrived < 3) await sleep(100); }
    if (arrived < 3) late.push(`${n}: only ${arrived} answers arrived`);
    await until("revealed", n);
    if (mine) {
      const plaque = tv.getByText("From the library of Kevan"), ok = [await seen(plaque), await seen(kevs.getByText("50% points")), await seen(mothers.getByText("From the library of Kevan")), (await joes.getByText("50% points").count()) === 0];
      await sleep(900);
      const a = await plaque.boundingBox(), v = await tv.evaluate(() => { let e = window.__players.find((p) => p.me === window.__video).box, r = { l: -1e4, t: -1e4, r: 1e4, b: 1e4 }; for (let first = true; e; e = e.parentElement, first = false) { if (!first && getComputedStyle(e).overflow === "visible") continue; const c = e.getBoundingClientRect(); r = { l: Math.max(r.l, c.left), t: Math.max(r.t, c.top), r: Math.min(r.r, c.right), b: Math.min(r.b, c.bottom) }; } return { x: r.l, y: r.t, width: r.r - r.l, height: r.b - r.t, whole: r.r - r.l > 300 && r.b - r.t > 200 }; }), whole = v.whole;
      ok.push(Boolean(a) && whole && (a.y >= v.y + v.height - 1 || a.y + a.height <= v.y + 1 || a.x >= v.x + v.width - 1 || a.x + a.width <= v.x + 1));
      if (ok.includes(false)) late.push(`${n}: ${ok.map(Number).join("")} ${JSON.stringify([a, v].map((b) => b && Object.values(b).map((x) => Math.round(Number(x)))))}`);
      await tv.screenshot({ path: `${SHOTS}/evening-tv.png` }); await kevs.screenshot({ path: `${SHOTS}/evening-kevan.png` });
    } else { await sleep(500); if ((await tv.getByText(credit).count()) || (await kevs.getByText("50% points").count())) late.push(`${n}: credit for the Grand Library`); }
    const names = Object.fromEntries((await db(`room_players?room_id=eq.${game.id}`)).map((p) => [p.player_id, p.nickname]));
    for (const a of await db(`answers?round_id=eq.${r.current_round_id}`)) expected[names[a.player_id]] += mine && names[a.player_id] === "Kevan" ? 75 : Math.round(Math.round((100 + 50 * Math.max(0, 1 - a.answered_after_ms / 19000)) * 100) / 100);
  }
  check("while a question runs no screen says whose song it is", early.length === 0, early.join());
  check("with the answer the TV and the phones do, beside the clip and never over it; half points only on Kevan's phone", late.length === 0, late.join(" | "));
  await until("finished");
  await seen(button(tv, "BACK TO THE LOBBY"), 45_000);
  const shown = async () => { const text = (await Promise.all([tv, ...phones].map((p) => p.locator("body").innerText()))).map((t) => t.replace(/[,\s]+/g, " ")); return Object.values(expected).every((s) => new RegExp(`(^| )${s} ?pts`, "i").test(text[0])) && Object.values(expected).every((s, i) => new RegExp(`(^| )${s} ?pts`, "i").test(text[i + 1])); };
  let same = false; for (let i = 0; i < 40 && !same; i += 1) { same = await shown(); if (!same) await sleep(400); }
  check("the TV's and each phone's final points are those calculated here", same, JSON.stringify(expected));
  await tv.screenshot({ path: `${SHOTS}/evening-hall.png` });

  await button(tv, "BACK TO THE LOBBY").click();
  await seen(button(tv, "START GAME"), 30_000);
  const own = kevs.getByRole("switch"), hers = joes.getByRole("switch");
  await seen(own); await seen(hers);
  check("in the lobby again, each finds the choice they made", await own.getAttribute("aria-checked") === "true" && await hers.getAttribute("aria-checked") === "false");
  await own.click(); await hers.click();
  await sleep(700);
  for (const p of phones) await button(p, /READY/).first().click().catch(() => {});
  await seen(tv.getByText("3 of 3 ready")); // or START GAME asks first
  await button(tv, "START GAME").click();
  await sleep(1200);
  const second = await db(`game_songs?room_id=eq.${game.id}&order=round_number`), before = new Set(list.slice(0, 5).map((s) => s.quiz_entry_id));
  check("the next game follows the new choices and brings no song again", second.some((s) => s.contributor_name === "Joela") && !second.some((s) => s.contributor_name === "Kevan") && !second.slice(0, 5).some((s) => before.has(s.quiz_entry_id)), second.map((s) => s.contributor_name ?? "grand").join());
  for (const x of [tv, ...phones]) await x.context().close();
}

const only = process.argv.slice(2).filter((a) => !a.startsWith("http")); // for looking at one part
const run = async (name, what) => { if (only.length && !only.includes(name)) return; try { await what(); } catch (error) { check(`${name}: ran to its end`, false, String(error.message).split("\n").slice(0, 3).join(" ")); } };
try {
  // Independent people in browsers of their own; the TV with its 3D world comes last, alone.
  await Promise.all([run("newcomer", newcomer), run("links", links), run("settings", settings)]);
  await Promise.all([run("shelves", shelves), run("bringing", bringing)]);
  await run("evening", evening);
  await run("hosting", hosting);
  check("no page had an error", errors.length === 0, errors.slice(0, 3).join(" | "));
  check("nothing was sent to a database elsewhere", forbidden.length === 0);
} finally {
  await browser.close();
  for (const id of rooms) await db(`rooms?id=eq.${id}`, { method: "DELETE" });
  await db(`quiz_entries?creator=eq.${TAG}`, { method: "DELETE" });
  for (const user of await users()) if (user.email?.startsWith(TAG)) await fetch(`${API}/auth/v1/admin/users/${user.id}`, { method: "DELETE", headers: { apikey: secretKey } });
}
console.log(failures ? `\n${failures} failed` : "\nAll good.");
process.exit(failures ? 1 : 0);
