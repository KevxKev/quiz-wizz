// Works through the Library of the Muses and the Scriptorium in a real browser, against the local
// development database: adding, finding, filtering, hearing, changing and deleting invented songs,
// and what happens when something goes wrong. It removes everything it made.
//   npm run dev, then: node scripts/test-songs.mjs [address]
import { mkdirSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";

import { chromium } from "playwright-core";

import { STAND_IN_API } from "./youtube-stand-in.mjs";

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]));
const BASE = process.argv[2] ?? env.NEXT_PUBLIC_SITE_URL, API = env.NEXT_PUBLIC_SUPABASE_URL;
if (new URL(API).hostname !== "127.0.0.1") throw new Error("This test only runs against the local database.");
const status = JSON.parse(execSync("npx supabase status --output json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const key = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
const db = async (path, options = {}) => {
  const response = await fetch(`${API}/rest/v1/${path}`, { ...options, headers: { apikey: key, "Content-Type": "application/json", Prefer: "return=representation" } });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.status === 204 ? null : response.json();
};

let failures = 0;
const check = (label, ok, detail = "") => { if (!ok) failures += 1; console.log(`${ok ? "  ok " : "FAIL "} ${label}${detail !== "" ? `  (${detail})` : ""}`); };
const TAG = `songtest-${Date.now()}`;           // the creator of every invented song
const OUT = "test-results";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const forbidden = [], errors = [];
const open = async (viewport, phone = false) => {
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone });
  await context.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({ contentType: "text/javascript", body: STAND_IN_API }));
  await context.route("https://www.youtube.com/oembed**", (route) => {
    const id = decodeURIComponent(route.request().url()).match(/v=([\w-]{11})/)?.[1];
    const headers = { "access-control-allow-origin": "*" };
    return id === "zzzzzzzzzzz" ? route.fulfill({ status: 404, headers, body: "Not Found" }) : route.fulfill({ headers, json: { title: `Video ${id}`, author_name: "Channel of Test" } });
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => { if (/supabase\.(co|in)$/.test(new URL(request.url()).hostname)) forbidden.push(request.url()); });
  return page;
};
const seen = (locator, timeout = 8000) => locator.first().waitFor({ timeout }).then(() => true, () => false);
/** The bronze panel before the doors leads to one's own library. */
const unlock = async (page, password = PASS) => {
  // Not the medallion of the main menu, which has the same name and may still be leaving.
  await page.locator("section", { has: page.getByRole("heading", { name: "A LIBRARY OF YOUR OWN" }) }).getByRole("button", { name: "SIGN IN", exact: true }).click({ timeout: 15000 });
  const panel = page.getByRole("dialog", { name: "Your account" });
  await panel.getByLabel("EMAIL").fill(EMAIL);
  await panel.getByLabel("PASSWORD", { exact: true }).fill(password);
  await panel.getByRole("button", { name: "SIGN IN", exact: true }).click();
};
const field = (page, name) => page.locator(`[data-field="${name}"]`);
const write = async (page, song) => {
  if (song.video !== undefined) await field(page, "video").fill(song.video);
  for (const name of ["title", "artist", "start"]) if (song[name] !== undefined) await field(page, name).fill(song[name]);
  if (song.options) for (const [i, text] of song.options.entries()) await field(page, `option-${i}`).fill(text);
  if (song.mode) await page.getByRole("radio", { name: song.mode }).check();
  if (song.correct) await page.getByRole("radio", { name: `${song.correct} is the correct answer` }).check();
};
const cards = (page) => page.getByRole("list", { name: "Songs" }).getByRole("listitem");
const search = (page, text) => page.getByRole("searchbox").fill(text);
const settle = async (page, count) => { for (let i = 0; i < 60; i += 1) { if ((await cards(page).count()) === count) return true; await page.waitForTimeout(100); } return false; };

// An account of its own, whose library begins with copies of the sample songs.
const EMAIL = `${TAG}@example.com`, PASS = "olive tree 77", admin = { apikey: key, "Content-Type": "application/json" };
const grand = () => db("quiz_entries?owner_id=is.null&select=*&order=id"), samples = await grand();
const me = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: admin, body: JSON.stringify({ email: EMAIL, password: PASS, email_confirm: true, user_metadata: { player_name: "Song Test" } }) })).json();
await db("quiz_entries", { method: "POST", body: JSON.stringify(samples.map(({ id: _id, song_id: _song, created_at: _at, ...song }) => ({ ...song, creator: "Sample", owner_id: me.id }))) });
const before = samples.length;
try {
  const page = await open({ width: 1440, height: 900 });
  await page.goto(`${BASE}/submit`);
  check("without an account there is an invitation and no songs", await seen(page.getByRole("heading", { name: "A LIBRARY OF YOUR OWN" }), 15000) && (await page.locator(".submit-main").count()) === 0 && await seen(page.getByRole("link", { name: "BACK TO MAIN MENU" })));
  await unlock(page, "not the password");
  check("a wrong password opens nothing", await seen(page.getByRole("dialog").getByRole("alert")) && (await page.locator(".submit-main").count()) === 0);
  await page.keyboard.press("Escape");
  await unlock(page);
  check("signing in opens the editor", await seen(page.locator(".submit-main"), 15000) && (await page.locator("input[type=password]").count()) === 0);

  console.log("\nA new song");
  await page.getByRole("button", { name: "SAVE SONG" }).click();
  check("an empty form is not saved, and says what is missing", await seen(page.getByText("Complete all required fields before saving. Still missing: a YouTube video, the title, the artist, answer A")));
  check("the first missing field is ready for typing", (await page.evaluate(() => document.activeElement?.dataset.field)) === "video");
  await write(page, { video: "https://example.com/song" });
  check("a link that is not YouTube is refused", await seen(page.getByText("This is not a YouTube link or video ID.")));
  await write(page, { video: "zzzzzzzzzzz" });
  check("a video YouTube does not know is pointed out", await seen(page.getByText("YouTube does not know this video")));
  await write(page, { video: "https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=1m5s" });
  check("title and artist come from YouTube", await page.waitForFunction(() => document.querySelector("[data-field=title]").value === "Video aqz-KE-bpKQ" && document.querySelector("[data-field=artist]").value === "Channel of Test", null, { timeout: 5000 }).then(() => true, () => false));
  check("a link to a moment brings the start time", (await field(page, "start").inputValue()) === "1:05");
  await write(page, { start: "ninety" });
  check("a start time that is no time is refused", await seen(page.getByText("Use minutes and seconds, like 1:05.")));
  await write(page, { start: "1:20", title: `Ode to ${TAG}`, artist: "The Muses", mode: "Audio + video", options: ["One", "Two", "Three", "Four"], correct: "C" });
  await page.getByLabel("Added by").fill(TAG);
  await page.getByRole("button", { name: "1 second later" }).click();
  await page.getByRole("button", { name: "PLAY CLIP" }).click();
  check("the preview plays the chosen part", await page.waitForFunction(() => window.__video?.state === 1 && window.__video.time >= 81 && !window.__video.muted, null, { timeout: 8000 }).then(() => true, () => false));
  await page.screenshot({ path: `${OUT}/scriptorium-desktop.jpg`, type: "jpeg", quality: 88 });
  await page.getByRole("link", { name: "LIBRARY", exact: true }).click();
  await page.locator(".entries-main").waitFor();
  await page.getByRole("link", { name: "SCRIPTORIUM" }).click();
  check("a half-written song survives a look into the Library", await seen(page.getByText("Your unsaved work is back on the desk.")) && (await field(page, "title").inputValue()) === `Ode to ${TAG}`);
  await page.getByRole("button", { name: "SAVE SONG" }).click();
  check("saving is celebrated", await seen(page.getByText("ADDED TO THE LIBRARY")));
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/scriptorium-saved.jpg`, type: "jpeg", quality: 88 });
  const [stored] = await db(`quiz_entries?creator=eq.${TAG}&select=*`);
  check("the database has it exactly as written, in this account's library", stored?.owner_id === me.id && stored?.youtube_video_id === "aqz-KE-bpKQ" && stored.clip_start_seconds === 81 && stored.clip_end_seconds === 96 && stored.playback_mode === "audio-video" && stored.correct_answer === "C" && stored.answer_options.join() === "One,Two,Three,Four" && stored.category === "Music" && stored.is_active === true);
  check("the desk is empty for the next song", (await field(page, "title").inputValue()) === "" && (await field(page, "option-0").inputValue()) === "" && (await page.getByLabel("Added by").inputValue()) === TAG);

  console.log("\nThe Library");
  await page.getByRole("link", { name: "SEE IT IN THE LIBRARY" }).click();
  check("the new song lies open there", await seen(page.getByRole("heading", { name: `Ode to ${TAG}` })) && await seen(page.getByText(`${before + 1} songs`)));
  await search(page, `ODE  ${TAG.toUpperCase()}`);
  check("searching ignores capitals and spaces", await settle(page, 1));
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  check("filtering by playback mode", await settle(page, 1) && await seen(page.getByText("No songs match your search.")));
  await page.getByRole("button", { name: "SHOW ALL SONGS" }).click();
  check("one click shows everything again", await settle(page, before + 1));
  await page.getByRole("button", { name: "Preview Sintel", exact: true }).click();
  check("a click on a picture plays that song", await page.waitForFunction(() => window.__video?.state === 1 && window.__video.time >= 60, null, { timeout: 8000 }).then(() => true, () => false));
  const plays = await page.evaluate(() => window.__video.number);
  await page.getByRole("button", { name: `Preview Ode to ${TAG}` }).click();
  check("the next one takes its place", await page.waitForFunction((n) => window.__video.number > n && window.__video.state === 1 && window.__video.time >= 81, plays, { timeout: 8000 }).then(() => true, () => false));
  await page.screenshot({ path: `${OUT}/library-desktop.jpg`, type: "jpeg", quality: 88 });
  await page.getByRole("button", { name: "Open Llamigos" }).click();
  check("an old song that stores the answer's text shows the right letter", (await page.locator("li[data-right]").innerText()).replace(/\s+/g, " ").includes("B Llamigos"));

  console.log("\nChanging a song");
  await search(page, TAG);
  await settle(page, 1);
  await page.getByRole("link", { name: `Edit Ode to ${TAG}` }).click();
  await field(page, "title").waitFor();
  check("the editor holds all of it", (await field(page, "start").inputValue()) === "1:21" && (await field(page, "option-2").inputValue()) === "Three" && await page.getByRole("radio", { name: "C is the correct answer" }).isChecked() && await page.getByRole("radio", { name: "Audio + video" }).isChecked());
  await write(page, { title: `Hymn to ${TAG}`, correct: "A", mode: "Video only" });
  await page.keyboard.press("Control+s");
  check("Ctrl+S saves the changes", await seen(page.getByText("THE LIBRARY KEEPS YOUR CHANGES")));
  const [changed] = await db(`quiz_entries?creator=eq.${TAG}&select=*`);
  check("the same song has changed in the database", changed.id === stored.id && changed.title === `Hymn to ${TAG}` && changed.correct_answer === "A" && changed.playback_mode === "video-only");
  await write(page, { title: "Never saved" });
  await page.getByRole("link", { name: "CANCEL" }).click();
  await page.locator(".entries-main").waitFor();
  check("back in the Library, the search is still there", (await page.getByRole("searchbox").inputValue()) === TAG && await settle(page, 1));
  check("cancelling changes nothing", (await db(`quiz_entries?id=eq.${stored.id}&select=title`))[0].title === `Hymn to ${TAG}`);
  await page.goto(`${BASE}/submit?edit=${stored.id}`);
  check("an address leads straight to a song, without a second login", await page.waitForFunction((title) => document.querySelector("[data-field=title]")?.value === title, `Hymn to ${TAG}`, { timeout: 15000 }).then(() => true, () => false));
  await page.goto(`${BASE}/submit?edit=00000000-0000-4000-8000-ffffffffffff`);
  check("an unknown song is explained", await seen(page.getByText("This song is not in the Library"), 15000));

  console.log("\nWhen something goes wrong");
  await page.goto(`${BASE}/submit`);
  await page.locator(".submit-main").waitFor({ timeout: 15000 });
  await write(page, { video: "eRsGyueVLvQ", title: `Lost ${TAG}`, artist: "Nobody", options: ["a", "b", "c", "d"] });
  await page.getByLabel("Added by").fill(TAG);
  await page.route(`${API}/rest/v1/quiz_entries**`, (route) => (route.request().method() === "GET" ? route.continue() : route.abort()));
  await page.getByRole("button", { name: "SAVE SONG" }).click();
  check("a failed save loses nothing", await seen(page.getByText("Nothing is lost")) && (await field(page, "title").inputValue()) === `Lost ${TAG}`);
  await page.getByRole("button", { name: "SAVE SONG" }).click();
  await page.waitForTimeout(800);
  await page.getByRole("link", { name: "LIBRARY", exact: true }).click();
  await search(page, `Lost ${TAG}`);
  check("the copy stands in the Library once, marked", await settle(page, 1) && await seen(page.getByText("Only in this browser")));
  await search(page, `Hymn ${TAG}`);
  await settle(page, 1);
  await page.getByRole("button", { name: `Delete Hymn to ${TAG}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "DELETE" }).click();
  check("a failed deletion is explained, and the song stays", await seen(page.getByRole("dialog").getByRole("alert")) && (await db(`quiz_entries?id=eq.${stored.id}&select=id`)).length === 1);
  await page.unroute(`${API}/rest/v1/quiz_entries**`);
  await page.getByRole("dialog").getByRole("button", { name: "KEEP IT" }).click();
  await search(page, `Lost ${TAG}`);
  await page.getByRole("link", { name: `Edit Lost ${TAG}` }).click();
  await field(page, "title").waitFor();
  if (await page.getByRole("button", { name: "SAVE CHANGES" }).isVisible()) await page.getByRole("button", { name: "SAVE CHANGES" }).click();
  await seen(page.getByText("THE LIBRARY KEEPS YOUR CHANGES"));
  await page.getByRole("link", { name: "SEE IT IN THE LIBRARY" }).click();
  check("saved again, the copy becomes a real song, and there is one of it", await settle(page, 1) && (await page.getByText("Only in this browser").count()) === 0 && (await db(`quiz_entries?creator=eq.${TAG}&title=like.Lost*&select=id`)).length === 1);

  console.log("\nDeleting");
  await search(page, `Hymn ${TAG}`);
  await page.getByRole("button", { name: `Delete Hymn to ${TAG}` }).click();
  await page.keyboard.press("Escape");
  check("Escape deletes nothing", (await db(`quiz_entries?id=eq.${stored.id}&select=id`)).length === 1);
  await page.getByRole("button", { name: `Delete Hymn to ${TAG}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "DELETE" }).click();
  check("a confirmed deletion removes it everywhere", await seen(page.getByText("was removed.")) && (await db(`quiz_entries?id=eq.${stored.id}&select=id`)).length === 0);
  await page.reload();
  await page.locator(".entries-main").waitFor({ timeout: 15000 });
  await search(page, "Hymn");
  check("it does not come back", await seen(page.getByText("No songs match your search.")));

  console.log("\nA large collection");
  const many = [...Array(1200)].map((_, i) => ({ title: i === 700 ? `Ünïque ${TAG} ${"A very long title that goes on ".repeat(6)}` : `Song ${i} ${TAG}`, artist: `Choir ${i % 40}`, category: i % 2 ? "Hymns" : null, creator: TAG, youtube_video_id: "aqz-KE-bpKQ", clip_start_seconds: 0, clip_end_seconds: 15, playback_mode: "audio-only", prompt_text: "?", answer_options: ["1", "2", "3", "4"], correct_answer: "A", is_active: false, owner_id: me.id }));
  await db("quiz_entries", { method: "POST", body: JSON.stringify(many) });
  const began = Date.now();
  await page.goto(`${BASE}/entries`);
  check("all of more than a thousand songs are there", await seen(page.getByText(`${before + 1201} songs`), 15000), `${Date.now() - began} ms`);
  const typed = Date.now();
  await search(page, `unique ${TAG}`);
  check("the right one is found among them, also without its accents", await settle(page, 1), `${Date.now() - typed} ms`);
  await search(page, "");
  await page.getByLabel("Category").selectOption("Hymns");
  check("filtering by category", await settle(page, 600));
  await page.getByLabel("Category").selectOption("");
  await settle(page, before + 1201);
  await page.evaluate(() => window.scrollTo(0, 4000));
  await page.waitForTimeout(400);
  const edit = page.getByRole("link", { name: /^Edit Song/ });
  const inView = await edit.evaluateAll((links) => links.findIndex((link) => { const box = link.getBoundingClientRect(); return box.top > 200 && box.bottom < 800; }));
  const place = await page.evaluate(() => window.scrollY);
  await edit.nth(inView).click();
  await page.locator(".submit-main").waitFor();
  check("the editor begins at its top", (await page.evaluate(() => window.scrollY)) < 5);
  await page.getByRole("link", { name: "CANCEL" }).click();
  await page.locator(".entries-main").waitFor();
  await page.waitForTimeout(700);
  const now = await page.evaluate(() => window.scrollY);
  check("coming back, the list stands where it was", Math.abs(now - place) < 60, `${place} → ${now}`);

  console.log("\nA phone");
  const phone = await open({ width: 390, height: 844 }, true);
  const heavy = [];
  phone.on("request", (request) => { if (/\.(glb|mp3|wasm)|draco/.test(request.url())) heavy.push(request.url()); });
  await phone.goto(`${BASE}/entries`);
  await seen(phone.getByRole("heading", { name: "A LIBRARY OF YOUR OWN" }), 15000);
  await phone.waitForTimeout(800);
  check("the bronze panel fits the phone", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await phone.screenshot({ path: `${OUT}/vault-phone.jpg`, type: "jpeg", quality: 88 });
  await unlock(phone);
  await phone.locator(".entries-main").waitFor({ timeout: 15000 });
  await phone.getByRole("searchbox").fill("Sintel");
  await settle(phone, 1);
  await phone.getByRole("button", { name: "Open Sintel" }).tap();
  check("a song opens as a sheet, with everything one can do", await seen(phone.getByRole("dialog").getByRole("link", { name: "EDIT" })) && await seen(phone.getByRole("dialog").getByRole("button", { name: "DELETE" })));
  await phone.waitForTimeout(500);
  await phone.screenshot({ path: `${OUT}/library-phone-song.jpg`, type: "jpeg", quality: 88 });
  await phone.getByRole("dialog").getByRole("link", { name: "EDIT" }).tap();
  await field(phone, "title").waitFor();
  check("the editor fits the phone", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth) && (await phone.getByRole("dialog").count()) === 0);
  check("phones load no 3D world and no sound", heavy.length === 0, heavy[0] ?? "");

  await page.goto(`${BASE}/entries`);
  await page.locator(".entries-main").waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "Your account" }).click();
  await page.getByRole("dialog", { name: "Your account" }).getByRole("button", { name: "SIGN OUT", exact: true }).click();
  check("signing out shuts the library, also after a reload", await seen(page.getByRole("heading", { name: "A LIBRARY OF YOUR OWN" })) && (await page.reload(), await seen(page.getByRole("heading", { name: "A LIBRARY OF YOUR OWN" }), 15000)) && (await page.locator(".entries-main").count()) === 0);

  check("no page errors", errors.length === 0, errors[0] ?? "");
  check("no request to any hosted Supabase database", forbidden.length === 0, forbidden[0] ?? "");
} catch (error) {
  check(error.message.split("\n")[0], false);
  for (const [i, context] of browser.contexts().entries()) await context.pages()[0]?.screenshot({ path: `${OUT}/failure-songs-${i}.png` }).catch(() => {});
} finally {
  await browser.close();
  await fetch(`${API}/auth/v1/admin/users/${me.id}`, { method: "DELETE", headers: admin, body: "{}" }); // its songs go with it
}
check("the Grand Library is as it was before the test, and the account left nothing", JSON.stringify(await grand()) === JSON.stringify(samples) && (await db(`quiz_entries?owner_id=eq.${me.id}&select=id`)).length === 0);
console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
process.exit(failures ? 1 : 0);
