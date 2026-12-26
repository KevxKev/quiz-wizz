// Checks on the LOCAL database, as people use it in a browser, that the Grand Library can be changed from
// inside the game by the one account that looks after it, and by nobody else.
// Needs `npm run db:start` and `npm run dev`. Removes everything it made.   npm run test:keeper
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";

import { STAND_IN_API } from "./youtube-stand-in.mjs";

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const API = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, BASE = process.argv[2] ?? env.NEXT_PUBLIC_SITE_URL;
if (new URL(API).hostname !== "127.0.0.1") throw new Error("This test only runs against the local database.");
const status = JSON.parse(execSync("npx supabase status --output json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const secret = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY, PASS = "olive tree 77", TAG = `keeper-${Date.now()}`;
mkdirSync("test-results/keeper", { recursive: true });

let failures = 0;
const check = (label, ok, detail = "") => { if (!ok) failures += 1; console.log(`${ok ? "  ok " : "FAIL "} ${label}${!ok && detail !== "" ? `  (${detail})` : ""}`); };
const call = async (path, { key = secret, token, method = "GET", body } = {}) => {
  const r = await fetch(`${API}${path}`, { method, headers: { apikey: key, ...(token && { Authorization: `Bearer ${token}` }), "Content-Type": "application/json", Prefer: "return=representation" }, body: body && JSON.stringify(body) });
  const text = await r.text();
  return { ok: r.ok, status: r.status, data: text ? JSON.parse(text) : null };
};
const must = async (...args) => { const r = await call(...args); if (!r.ok) throw new Error(`${args[0]}: ${JSON.stringify(r.data)}`); return r.data; };
const all = () => must("/rest/v1/quiz_entries?select=*&order=id");
const person = async (name) => {
  const email = `${TAG}-${name}@example.com`, { id } = await must("/auth/v1/admin/users", { method: "POST", body: { email, password: PASS, email_confirm: true, user_metadata: { player_name: name } } });
  return { id, email, token: (await must("/auth/v1/token?grant_type=password", { key: ANON, method: "POST", body: { email, password: PASS } })).access_token };
};

const before = await all(), usual = (await must("/rest/v1/grand_keeper?select=*"))[0];
const keeper = await person("Keeper"), other = await person("Other");
const song = { title: `${TAG} song`, artist: "Test Artist", category: "Music", creator: "Test", youtube_video_id: "aqz-KE-bpKQ", clip_start_seconds: 10, clip_end_seconds: 25, playback_mode: "audio-only", prompt_text: "Which song is this?", answer_options: ["One", "Two", "Three", "Four"], correct_answer: "B", is_active: true, translations: {} };
const rpc = (name, who, body = {}) => call(`/rest/v1/rpc/${name}`, { key: ANON, token: who?.token, method: "POST", body });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "chrome" });
const errors = [];
try {
  if (usual) await must("/rest/v1/grand_keeper?only_one=is.true", { method: "DELETE" });
  await must("/rest/v1/grand_keeper", { method: "POST", body: { account_id: keeper.id } });
  const aside = (await must("/rest/v1/quiz_entries", { method: "POST", body: { ...song, title: `${TAG} aside`, is_active: false, owner_id: null } }))[0];
  const theirs = (await must("/rest/v1/quiz_entries", { method: "POST", body: { ...song, title: `${TAG} theirs`, owner_id: other.id } }))[0];
  const grand = before.filter((s) => s.owner_id === null && s.is_active), one = grand[0];

  // ── Nobody else ──
  const guest = { token: (await must("/auth/v1/signup", { key: ANON, method: "POST", body: {} })).access_token };
  const start = JSON.stringify(await all());
  for (const [name, who] of [["another account", other], ["a TV's guest pass", guest], ["a visitor", null]]) {
    const tries = await Promise.all([rpc("grand_songs", who), rpc("grand_save", who, { p_song: song }), rpc("grand_save", who, { p_song: song, p_id: one.id }), rpc("grand_remove", who, { p_id: one.id }), rpc("_is_keeper", who)]);
    check(`${name} can neither read, add, change nor delete there`, tries.every((r) => !r.ok), tries.map((r) => r.status).join());
    const table = await Promise.all([call("/rest/v1/grand_keeper?select=*", { key: ANON, token: who?.token }), call("/rest/v1/grand_keeper", { key: ANON, token: who?.token, method: "POST", body: { account_id: other.id } }), call(`/rest/v1/grand_keeper?only_one=is.true`, { key: ANON, token: who?.token, method: "PATCH", body: { account_id: other.id } }), call(`/rest/v1/grand_keeper?only_one=is.true`, { key: ANON, token: who?.token, method: "DELETE" })]);
    check(`${name} cannot see who the keeper is, nor become it`, table.every((r) => !r.ok), table.map((r) => r.status).join());
    const direct = await call(`/rest/v1/quiz_entries?id=eq.${one.id}`, { key: ANON, token: who?.token });
    check(`${name} finds no Grand song in the table itself`, !direct.ok || direct.data.length === 0);
  }
  check("after all that nothing has changed", JSON.stringify(await all()) === start);
  check("another account is not told of a keeper", !("keeper" in (await rpc("my_profile", other)).data) && (await rpc("my_profile", keeper)).data.keeper === true);
  check("there cannot be a second keeper", !(await call("/rest/v1/grand_keeper", { method: "POST", body: { account_id: other.id } })).ok);

  // ── The keeper ──
  const listed = (await rpc("grand_songs", keeper)).data;
  check("the keeper sees every Grand song, and neither songs set aside nor anybody's own", listed.length === grand.length && listed.every((s) => s.owner_id === null && s.is_active), `${listed.length}/${grand.length}`);
  const reach = await Promise.all([rpc("grand_save", keeper, { p_song: song, p_id: theirs.id }), rpc("grand_save", keeper, { p_song: song, p_id: aside.id }), rpc("grand_remove", keeper, { p_id: theirs.id }), rpc("grand_remove", keeper, { p_id: aside.id })]);
  const now = await all(), like = (s) => JSON.stringify(now.find((n) => n.id === s.id)) === JSON.stringify(s);
  check("the keeper cannot touch another person's songs, nor those set aside", !reach[0].ok && !reach[1].ok && like(theirs) && like(aside));
  check("a song no game could play is refused whole", !(await rpc("grand_save", keeper, { p_song: { ...song, title: `${TAG} bad`, answer_options: ["One"] } })).ok && !(await all()).some((s) => s.title === `${TAG} bad`));
  const sly = (await rpc("grand_save", keeper, { p_song: { ...song, title: `${TAG} sly`, owner_id: other.id, is_active: false, id: theirs.id } })).data;
  check("owner and id cannot be smuggled in", sly.owner_id === null && sly.is_active === true && sly.id !== theirs.id);
  await must(`/rest/v1/quiz_entries?id=in.(${sly.id},${aside.id})`, { method: "DELETE" });

  // ── In the game ──
  const open = async (who, path, viewport = { width: 1440, height: 900 }) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    await page.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({ contentType: "text/javascript", body: STAND_IN_API }));
    await page.route("https://www.youtube.com/oembed**", (route) => route.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" }));
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${BASE}${path}`);
    await page.locator("section", { has: page.getByRole("heading", { name: "A LIBRARY OF YOUR OWN" }) }).getByRole("button", { name: "SIGN IN", exact: true }).click({ timeout: 20000 });
    const panel = page.getByRole("dialog", { name: "Your account" });
    await panel.getByLabel("EMAIL").fill(who.email);
    await panel.getByLabel("PASSWORD", { exact: true }).fill(PASS);
    await panel.getByRole("button", { name: "SIGN IN", exact: true }).click();
    return page;
  };
  const cards = (page) => page.getByRole("list", { name: "Songs" }).getByRole("listitem"), heading = (page, name) => page.getByRole("heading", { name, level: 1 });
  const shelves = (page) => page.getByRole("navigation", { name: "Which library" });
  const [page, stranger] = await Promise.all([open(keeper, "/entries"), open(other, "/entries?library=grand")]);
  await stranger.getByText(`${TAG} theirs`).first().waitFor({ timeout: 15000 });
  check("another account gets its own library at that address, and no second shelf", await heading(stranger, "The Library of the Muses").isVisible() && (await shelves(stranger).count()) === 0 && (await cards(stranger).count()) === 1);
  await stranger.screenshot({ path: "test-results/keeper/other.png" });

  await shelves(page).getByRole("link", { name: "GRAND LIBRARY" }).click({ timeout: 15000 });
  await heading(page, "The Grand Library of Olympus").waitFor();
  await page.getByText(`${grand.length} songs in the keeping`).waitFor();
  check("the keeper opens the Grand Library", (await cards(page).count()) === grand.length);
  await page.waitForTimeout(700);
  await page.screenshot({ path: "test-results/keeper/grand.png" });
  await page.reload();
  check("reloading stays in it", await heading(page, "The Grand Library of Olympus").waitFor({ timeout: 15000 }).then(() => true, () => false));

  await page.getByRole("link", { name: "ADD A SONG" }).first().click();
  await page.getByText("Compose a new song for the Grand Library").waitFor();
  const field = (name) => page.locator(`[data-field="${name}"]`);
  await field("video").fill("aqz-KE-bpKQ"); await field("title").fill(`${TAG} new`); await field("artist").fill("Test Artist");
  for (const [i, text] of ["One", "Two", "Three", "Four"].entries()) await field(`option-${i}`).fill(text);
  await page.getByRole("button", { name: "SAVE SONG" }).click();
  await page.getByText("ADDED TO THE LIBRARY").waitFor();
  const added = (await all()).find((s) => s.title === `${TAG} new`);
  check("a new song goes to the Grand Library", added?.owner_id === null && added?.is_active === true);
  await page.getByRole("link", { name: "SEE IT IN THE LIBRARY" }).click();
  await page.getByRole("link", { name: `Edit ${TAG} new` }).first().click();
  await page.getByText("Rework a song of the Grand Library").waitFor();
  await field("title").fill(`${TAG} changed`);
  await page.screenshot({ path: "test-results/keeper/desk.png" });
  await page.getByRole("button", { name: "SAVE CHANGES" }).click();
  await page.getByText("THE LIBRARY KEEPS YOUR CHANGES").waitFor();
  const changed = (await all()).find((s) => s.id === added.id);
  check("a change is kept, on the same song", changed.title === `${TAG} changed` && changed.owner_id === null && changed.created_at === added.created_at);
  check("the browser keeps no copy of Grand songs", !(await page.evaluate(() => JSON.stringify(localStorage))).includes(TAG + " changed"));
  await page.getByRole("link", { name: "SEE IT IN THE LIBRARY" }).click();
  await page.getByRole("searchbox").fill(TAG);
  await page.getByRole("button", { name: `Delete ${TAG} changed` }).first().click();
  await page.getByText("It leaves the Grand Library").waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "DELETE", exact: true }).click();
  await page.getByText("was removed").waitFor();
  check("deleting takes that song and no other", !(await all()).some((s) => s.id === added.id));

  await shelves(page).getByRole("link", { name: "MY LIBRARY" }).click();
  await heading(page, "The Library of the Muses").waitFor();
  check("the keeper's own library is a separate one, with its own search", (await page.getByRole("searchbox").inputValue()) === "" && await page.getByText("The shelves are still empty").waitFor({ timeout: 8000 }).then(() => true, () => false));
  await shelves(page).getByRole("link", { name: "GRAND LIBRARY" }).click();
  check("and the Grand Library is as it was left", await page.waitForFunction((tag) => document.querySelector('input[type="search"]')?.value === tag, TAG, { timeout: 8000 }).then(() => true, () => false));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("searchbox").fill("");
  await page.waitForTimeout(600);
  check("on a phone nothing sticks out", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: "test-results/keeper/phone.png" });
  check("no page errors", errors.length === 0, errors[0] ?? "");
} catch (error) {
  check(error.message.split("\n")[0], false);
  for (const [i, context] of browser.contexts().entries()) await context.pages()[0]?.screenshot({ path: `test-results/keeper/failure-${i}.png` }).catch(() => {});
} finally {
  await browser.close();
  await must(`/rest/v1/quiz_entries?title=like.${TAG}*`, { method: "DELETE" });
  for (const { id } of [keeper, other]) await must(`/auth/v1/admin/users/${id}`, { method: "DELETE", body: {} }); // the keeper's row goes with the account
  if (usual) await must("/rest/v1/grand_keeper", { method: "POST", body: usual });
}
check("the songs are exactly as before the test", JSON.stringify(await all()) === JSON.stringify(before));
console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
process.exit(failures ? 1 : 0);
