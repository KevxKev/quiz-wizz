// Checks the two languages on the LOCAL database: that no visible text lacks its French version,
// that each screen keeps a language of its own, that a French phone and an English TV play the
// same game, that songs carry their question in both, and that emails follow the account.
// Every French screen is read for words that stayed English and for text that does not fit.
// Needs `npm run db:start` and `npm run dev`.   npm run test:language   (about two minutes)
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import ts from "typescript";

import { FRENCH } from "../lib/language/french.ts";
import { commonQuestion } from "../lib/language/questions.ts";
import { STAND_IN_API } from "./youtube-stand-in.mjs";

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const API = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, MAIL = "http://127.0.0.1:54324";
const BASE = process.argv.find((a) => a.startsWith("http")) ?? env.NEXT_PUBLIC_SITE_URL;
if (new URL(API).hostname !== "127.0.0.1") throw new Error("This test only runs against the local database.");
const status = JSON.parse(execSync("npx supabase status --output json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const secretKey = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
const SHOTS = "test-results/language";
mkdirSync(SHOTS, { recursive: true });

const startedAt = Date.now(), errors = [];
let failures = 0;
const check = (label, ok, detail = "") => { if (!ok) failures += 1; console.log(`${ok ? "  ok " : "FAIL "} ${String(Math.round((Date.now() - startedAt) / 1000)).padStart(3)}s  ${label}${!ok && detail !== "" ? `  (${detail})` : ""}`); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const db = async (path, options = {}) => { const r = await fetch(`${API}/rest/v1/${path}`, { ...options, headers: { apikey: secretKey, "Content-Type": "application/json", Prefer: "return=representation" } }); if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`); return r.status === 204 ? null : r.json(); };
const TAG = `lan${Date.now().toString(36)}`, PASS = "olive tree 77";
const fr = (phrase, values = {}) => FRENCH[phrase].replace(/\{(\w+)\}/g, (_, name) => values[name]);

// ── 1. The source: no visible text outside t() ──────────────────────────────
function source() {
  const NAMES = /^(OLYMPUS|NIGHT|OLYMPUS NIGHT|EN|FR|IDENTITY)$/, left = [];
  const files = execSync("git ls-files --cached --others --exclude-standard app components", { encoding: "utf8" }).split("\n").filter((f) => f.endsWith(".tsx") && !/preview|Rehearsals|TimedYouTube|olympus3d\/|components\/olympus\//i.test(f));
  /** `${place} of ${players}` between two tags. */
  const inText = (node) => { if (!ts.isTemplateExpression(node)) return false; let up = node.parent; while (ts.isConditionalExpression(up) || ts.isBinaryExpression(up) || ts.isParenthesizedExpression(up)) up = up.parent; return ts.isJsxExpression(up) && !ts.isJsxAttribute(up.parent); };
  for (const file of files) {
    const tree = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node) => {
      const words = ts.isJsxText(node) ? node.text.trim()
        : ts.isJsxAttribute(node) && /^(aria-label|title|placeholder|alt|label)$/.test(node.name.getText()) && node.initializer ? (ts.isStringLiteral(node.initializer) ? node.initializer.text : node.initializer.expression && (ts.isTemplateExpression(node.initializer.expression) || ts.isStringLiteral(node.initializer.expression)) ? node.initializer.expression.getText() : "") : inText(node) && node.templateSpans.some((s) => / [a-z]{2,}( |$)/.test(s.literal.text)) ? node.getText() : "";
      if (/[A-Za-z]{2}/.test(words) && !NAMES.test(words.replace(/&\w+;/g, "").trim())) left.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${words.slice(0, 50)}`);
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  check("every visible text in the pages goes through t()", left.length === 0, left.join(" | "));
  const odd = Object.entries(FRENCH).filter(([en, french]) => (en.match(/\{\w+\}/g) ?? []).sort().join() !== (french.match(/\{\w+\}/g) ?? []).sort().join() || !french.trim() || / [?!;]/.test(french) || / [:»]|« /.test(french)).map(([en]) => en);
  check("the French phrases are complete and properly spaced", odd.length === 0, odd.join(" | "));
}

const browser = await chromium.launch({ channel: "chrome" });
const open = async (locale, size = { width: 390, height: 780 }) => {
  const phone = size.width < 500, context = await browser.newContext({ locale, viewport: size, hasTouch: phone, isMobile: phone, reducedMotion: "reduce" });
  await context.route(/youtube\.com|ytimg\.com/, (route) => (route.request().url().endsWith("/iframe_api") ? route.fulfill({ contentType: "text/javascript", body: STAND_IN_API }) : route.abort()));
  // Whether anything English was to be seen before the French came.
  await context.addInitScript(() => {
    window.__flash = [];
    const look = () => { const b = document.body; if (b && getComputedStyle(b).visibility === "visible") { const x = b.innerText.match(/PARTY EDITION|ROOM CODE|MAIN MENU|SIGN IN/); if (x) window.__flash.push(x[0]); } if (performance.now() < 5000) requestAnimationFrame(look); };
    requestAnimationFrame(look);
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  return page;
};
const seen = (locator, timeout = 12_000) => locator.first().waitFor({ timeout }).then(() => true, () => false);
const button = (page, name) => page.getByRole("button", { name });

/** Reads a French screen: English that stayed, and text that is cut off or outside. */
const ENGLISH = Object.entries(FRENCH).filter(([en, french]) => en !== french && en.length > 1).map(([en]) => en);
const stayed = [], tight = [];
async function read(page, name) {
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
  const found = await page.evaluate((phrases) => {
    const plain = new Set(phrases.filter((p) => !p.includes("{"))), shapes = phrases.filter((p) => /\{\w+\}/.test(p) && p.replace(/\{\w+\}/g, "").replace(/[^A-Za-z]/g, "").length > 4).map((p) => new RegExp(`^${p.split(/\{\w+\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".+")}$`));
    const english = (text) => { const x = text.trim().replace(/\s+/g, " "); return x && (plain.has(x) || shapes.some((s) => s.test(x))) ? x : ""; };
    const left = [], cut = [];
    for (const e of document.body.querySelectorAll("*")) {
      if (e.closest("[lang=en], script, style, svg, iframe") || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      for (const a of ["aria-label", "placeholder", "title", "alt"]) if (e.hasAttribute(a) && english(e.getAttribute(a))) left.push(`${a}: ${e.getAttribute(a)}`);
      const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
      for (const n of own) if (english(n.data)) left.push(n.data.trim());
      if (!own.length) continue;
      const range = document.createRange(); range.selectNodeContents(e);
      const style = getComputedStyle(e), clips = style.textOverflow === "ellipsis" || style.webkitLineClamp !== "none", r = (clips ? e : range).getBoundingClientRect();
      if (r.width < 2 || style.clipPath !== "none") continue;
      if (r.left < -1 || r.right > innerWidth + 1 || (!clips && style.overflow !== "visible" && e.scrollWidth > e.clientWidth + 2)) cut.push(`${e.textContent.trim().slice(0, 40)} [${Math.round(r.left)}–${Math.round(r.right)} of ${innerWidth}]`);
      const box = e.closest("button, a"), b = box?.getBoundingClientRect();
      if (b && !clips && (r.left < b.left - 1.5 || r.right > b.right + 1.5)) cut.push(`${e.textContent.trim().slice(0, 40)} sticks out of its button`);
    }
    return { left, cut };
  }, ENGLISH);
  for (const x of found.left) stayed.push(`${name}: ${x}`);
  for (const x of found.cut) tight.push(`${name}: ${x}`);
}

// ── 2. The first visit, and a choice that stays ─────────────────────────────
async function visits() {
  const DESK = { width: 1600, height: 900 }, menu = `${BASE}/?scene=off`;
  const [fresh, france, german] = await Promise.all([open("en-CA", DESK), open("fr-CA", DESK), open("de-DE", DESK)]);
  await Promise.all([fresh, france, german].map((p) => p.goto(menu)));
  check("a computer that speaks English, or anything but French, gets English", await seen(fresh.getByText("MUSIC QUIZ · PARTY EDITION")) && await seen(german.getByText("MUSIC QUIZ · PARTY EDITION")));
  check("one that speaks French gets French at the first visit", await seen(france.getByText(FRENCH["MUSIC QUIZ · PARTY EDITION"])) && await france.evaluate(() => document.documentElement.lang === "fr" && !document.documentElement.dataset.words));
  await sleep(1500);
  check("without a glimpse of English before", (await france.evaluate(() => window.__flash.length)) === 0, await france.evaluate(() => window.__flash.join()));
  await read(france, "menu-tv");
  await button(france, /^GRAPHISMES/).click(); await read(france, "menu-graphics"); await france.keyboard.press("Escape");
  await button(france, /^SON/).click(); await read(france, "menu-sound"); await france.keyboard.press("Escape");
  await button(fresh, "LANGUAGE: ENGLISH").click();
  await fresh.screenshot({ path: `${SHOTS}/picker.png` });
  await fresh.getByRole("radio", { name: "Français" }).click();
  check("LANGUAGE beside SOUND and GRAPHICS changes the page at once", await seen(button(fresh, "LANGUE : FRANÇAIS".replace(" :", "\u00a0:"))) && await seen(fresh.getByText(FRENCH["MUSIC QUIZ · PARTY EDITION"])));
  await fresh.reload();
  check("and is remembered", await seen(fresh.getByText(FRENCH["MUSIC QUIZ · PARTY EDITION"])));
  await button(france, /^LANGUE/).click(); await france.getByRole("radio", { name: "English" }).click(); await france.reload();
  check("English chosen on a French computer stays English", await seen(france.getByText("MUSIC QUIZ · PARTY EDITION")));
  const phone = await open("en-US", { width: 390, height: 780 });
  await phone.goto(`${BASE}/`);
  await button(phone, "Français").click();
  check("a phone has the switch EN | FR on its main menu", await seen(phone.getByText(FRENCH["JOIN A GAME"])));
  await read(phone, "menu-phone");
  await Promise.all([fresh, france, german, phone].map((p) => p.context().close()));
}

// ── 3. An English TV, a French phone and an English one ─────────────────────
const rooms = [];
async function evening() {
  const user = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: { apikey: secretKey, "Content-Type": "application/json" }, body: JSON.stringify({ email: `${TAG}-lou@example.com`, password: PASS, email_confirm: true, user_metadata: { player_name: "Lou" } }) })).json();
  // Asked in English with a French version; asked in French; and a common question without any translation.
  const LINES = ["Her number", "Her name", "The sheets", "The lock"];
  const own = [
    { prompt_text: "What does she wish she had changed?", answer_options: LINES, translations: { fr: { prompt_text: "Qu’aurait-elle dû changer?" } } },
    { prompt_text: "Quelle ville voit-on?", answer_options: ["Londres", "Rome", "Vienne", "Oslo"], translations: { en: { prompt_text: "Which city is this?", answer_options: ["London", null, "Vienna", null] } } },
    { prompt_text: "Which song is currently playing?", answer_options: ["Red Sky", "Blue Sky", "No Sky", "My Sky"], translations: {} },
  ];
  await db("quiz_entries", { method: "POST", body: JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ owner_id: user.id, title: `Tune ${i} ${TAG}`, artist: `Lou ${i} ${TAG}`, creator: TAG, category: "Test", youtube_video_id: `${TAG.slice(-7)}${String(i).padStart(4, "0")}`, clip_start_seconds: 5, clip_end_seconds: 20, playback_mode: "audio-video", correct_answer: "D", is_active: true, ...own[i % 3] }))) });
  const tv = await open("en-US", { width: 1280, height: 720 }), louis = await open("fr-FR", { width: 320, height: 568 }), eve = await open("en-US");
  await tv.goto(`${BASE}/host?scene=off`);
  await button(tv, /CREATE|SUMMON|OPEN/).first().click({ timeout: 25_000 });
  await seen(button(tv, "START GAME"), 30_000);
  const [game] = await db(`rooms?code=eq.${await tv.locator('[style*="--wide"]').first().textContent()}`);
  rooms.push(game.id);
  const token = await tv.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*auth-token$/.test(k)).map((k) => JSON.parse(localStorage.getItem(k)).access_token)[0]);
  const rpc = async (name, body) => { const r = await fetch(`${API}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${name}: ${await r.text()}`); };
  const now = async () => (await db(`rooms?id=eq.${game.id}`))[0];
  const until = async (state, round) => { for (let i = 0; i < 60; i += 1) { const r = await now(); if (r.status === state && (!round || r.current_round_number === round)) return r; await rpc("advance_room", { p_room_id: game.id, p_from_status: r.status, p_round_id: r.current_round_id, p_winner_name: null }); } throw new Error(`the game never came to ${state}`); };

  await louis.goto(`${BASE}/join?room=${game.code}`);
  await seen(button(louis, "ENTRER SUR L’OLYMPE"));
  check("the joining page of a French phone never shows English", (await louis.evaluate(() => window.__flash.length)) === 0);
  await read(louis, "phone-join");
  await louis.getByRole("button", { name: /Tu as un compte/ }).click();
  await seen(louis.getByRole("heading", { name: "Connexion" })); await read(louis, "phone-sign-in");
  await louis.getByLabel("COURRIEL").fill(`${TAG}-lou@example.com`); await louis.getByLabel("MOT DE PASSE", { exact: true }).fill(PASS);
  await louis.getByRole("dialog").getByRole("button", { name: "CONNEXION", exact: true }).click();
  await seen(button(louis, "INCLURE MES 12 CHANSONS")); await read(louis, "phone-bring");
  await button(louis, "INCLURE MES 12 CHANSONS").click();
  await eve.goto(`${BASE}/join?room=${game.code}`);
  await eve.getByLabel("YOUR NAME").fill("Eve"); await button(eve, "ENTER OLYMPUS").click();
  check("both phones are in the room, each in its own language", await seen(button(louis, /ALLUMER MA FLAMME/)) && await seen(button(eve, /I'M READY/)));
  await read(louis, "phone-lobby");
  // The room's screen in French, too, for a look, and back.
  const speak = async (name) => { await button(tv, /^(PLAYERS|JOUEURS)$/).click(); await button(tv, /^(LANGUAGE|LANGUE)/).click(); await tv.getByRole("radio", { name: name === "fr" ? "Français" : "English" }).click(); await tv.getByRole("complementary").getByRole("button", { name: /^(CLOSE|FERMER)$/ }).click(); };
  await speak("fr"); await seen(button(tv, "COMMENCER"), 30_000); await sleep(900); await read(tv, "tv-lobby");
  await button(tv, /^MUSIQUE/).click(); await tv.getByRole("radio", { name: /Entre amis/ }).click(); await seen(button(tv, /ENTRE AMIS/));
  await speak("en"); await seen(button(tv, "START GAME"), 30_000);
  await button(louis, /ALLUMER MA FLAMME/).click(); await button(eve, /I'M READY/).click();
  await louis.getByRole("button", { name: /^5/ }).first().click().catch(() => {});
  await sleep(500);
  await button(tv, "START GAME").click();
  await until("playing").catch(() => {});
  const list = await db(`game_songs?room_id=eq.${game.id}&order=round_number`), wrong = [], kinds = new Set();
  check("the drawn songs bring their translations along", list.filter((s) => s.source === "personal").every((s) => JSON.stringify(s.translations) === JSON.stringify(own.find((o) => o.prompt_text === s.prompt_text).translations)) && list.some((s) => s.source === "personal"));
  let shot = false;
  for (let n = 1; n <= 5; n += 1) {
    const r = await until("clip_playing", n), song = list[n - 1], [{ correct_answer: right }] = await db(`round_secrets?round_id=eq.${r.current_round_id}`);
    const other = (tongue) => { const w = song.translations?.[tongue], common = commonQuestion(tongue, song.prompt_text); return [w?.prompt_text ?? common ?? song.prompt_text, ...song.answer_options.map((o, i) => w?.answer_options?.[i] ?? o)]; };
    const shows = async (page, texts) => { for (const x of texts) if (!await seen(page.getByText(x, { exact: true }), 9000)) return `${n}: "${x}"`; return ""; };
    wrong.push(...(await Promise.all([shows(louis, other("fr")), shows(eve, other("en")), shows(tv, other("en"))])).filter(Boolean));
    if (song.source === "personal") kinds.add(own.findIndex((o) => o.prompt_text === song.prompt_text));
    if (song.source === "personal" && !shot) await read(louis, "phone-question");
    if (n === 2) { await speak("fr"); await sleep(2200); await read(tv, "tv-question"); }
    await Promise.all([louis, eve].map((p) => button(p, new RegExp(`^${right}\\s`)).click({ timeout: 12_000 })));
    for (let i = 0; i < 60 && (await db(`answers?round_id=eq.${r.current_round_id}`)).length < 2; i += 1) await sleep(100);
    if (!shot) await read(louis, "phone-locked");
    await until("revealed", n);
    await seen(louis.getByText("BONNE RÉPONSE")); await sleep(700);
    if (n === 2) { await sleep(900); await read(tv, "tv-reveal"); }
    if (song.source === "personal" && !shot) { shot = true; await read(louis, "phone-reveal"); }
    if ((await db(`answers?round_id=eq.${r.current_round_id}`)).some((a) => !a.points)) wrong.push(`${n}: a right answer without points`);
    if (n === 2) {
      await button(louis, /^DIGNE/).click(); await button(eve, /^WORTHY/).click();
      for (let i = 0; i < 40 && (await db(`room_players?room_id=eq.${game.id}&worthy_vote=is.true`)).length < 2; i += 1) await sleep(100);
      await until("worthy_playing", n); await sleep(1500); await Promise.all([read(tv, "tv-worthy"), read(louis, "phone-worthy")]); await speak("en"); await sleep(1500);
    }
  }
  check("French phone, English phone and English TV show the same question, each in its language; the letters score alike", wrong.length === 0, wrong.slice(0, 4).join(" | "));
  await speak("fr"); await until("finished"); await sleep(2500); await read(tv, "tv-ceremony"); await read(louis, "phone-ceremony");
  await seen(button(tv, "RETOUR AU SALON"), 45_000); await seen(button(louis, /REJOUER/), 30_000); await sleep(1200); await read(tv, "tv-hall"); await read(louis, "phone-hall");
  await button(tv, "MENU PRINCIPAL").click().catch(() => {}); await sleep(500); await read(tv, "tv-leave");
  await Promise.all([tv, louis, eve].map((p) => p.context().close()));
}

// ── 4. The account, its emails, the library and the desk ────────────────────
const mail = async (to, since) => { for (let i = 0; i < 50; i += 1, await sleep(250)) { const { messages } = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json(), found = messages?.find((m) => new Date(m.Created).getTime() >= since); if (found) { const { HTML, Subject } = await (await fetch(`${MAIL}/api/v1/message/${found.ID}`)).json(); return { html: HTML, subject: Subject, code: HTML.match(/>(\d{6})</)?.[1], link: HTML.match(/href="([^"]+)"/)?.[1].replaceAll("&amp;", "&") }; } } return null; };
async function library() {
  const page = await open("fr-CA", { width: 1280, height: 800 }), email = `${TAG}-zoe@example.com`, p = page.getByRole("dialog");
  await page.goto(`${BASE}/entries?scene=off`);
  await seen(button(page, "CRÉER UN COMPTE")); await read(page, "library-door");
  await button(page, "CRÉER UN COMPTE").click();
  await p.getByLabel("NOM DE JOUEUR").fill("Zoé"); await p.getByLabel("COURRIEL").fill(email); await p.getByLabel("MOT DE PASSE", { exact: true }).fill(PASS);
  await read(page, "account-new");
  let since = Date.now() - 1000;
  await p.getByRole("button", { name: "CRÉER MON COMPTE" }).click();
  const first = await mail(email, since);
  check("the email to a French player is in French, subject and all", first?.subject === `Ton code Olympus Night : ${first?.code}` && /Confirme ton courriel/.test(first.html) && !/Confirm your|Valid for/.test(first.html), first?.subject);
  await seen(p.getByLabel("CODE")); await read(page, "account-code");
  await p.getByLabel("CODE").fill(first.code); await p.getByRole("button", { name: "CONFIRMER" }).click();
  await seen(page.getByText("Les tablettes sont encore vides"), 20_000); await read(page, "library-empty");
  await button(page, "Ton compte").click(); await seen(p.getByRole("heading", { name: "Zoé" })); await read(page, "account-profile");
  await p.getByRole("button", { name: "PARAMÈTRES" }).click(); await seen(p.getByText("Supprimer mon compte")); await read(page, "account-settings");
  for (const [row, name] of [[/^Nom de joueur/, "name"], [/^Courriel/, "email"], [/^Mot de passe/, "password"], [/^Supprimer mon compte/, "delete"]]) { await p.getByRole("button", { name: row }).click(); await sleep(250); await read(page, `account-${name}`); await p.getByRole("button", { name: /^(Retour|Garder mon compte)$/ }).first().click(); await sleep(150); }
  await page.keyboard.press("Escape");

  // A song written in French, with an English version of the answers that are not names.
  await page.getByRole("link", { name: "SCRIPTORIUM" }).click();
  await seen(page.getByRole("heading", { name: "Le Scriptorium" }));
  const question = page.locator('[data-field="prompt"]'), option = (i) => page.locator(`[data-field="option-${i}"]`), second = (letter) => page.getByLabel(`Réponse ${letter} dans l’autre langue`);
  check("a French writer starts with the question in French", await question.inputValue() === "Quelle chanson joue en ce moment?");
  await button(page, "ENREGISTRER LA CHANSON").click(); await sleep(300); await read(page, "desk-missing");
  await page.locator('[data-field="video"]').fill("aqz-KE-bpKQ"); await page.locator('[data-field="title"]').fill(`Chanson ${TAG}`); await page.locator('[data-field="artist"]').fill("Zoé et les autres");
  for (const [i, x] of ["Un chat", "Un chien", "Stromae", "Une vache"].entries()) await option(i).fill(x);
  await page.getByText("En anglais", { exact: false }).first().click();
  await second("A").fill("A cat"); await second("B").fill("A dog"); await second("D").fill("A cow");
  await read(page, "desk");
  await button(page, "ENREGISTRER LA CHANSON").click();
  await seen(page.getByText("AJOUTÉE À LA BIBLIOTHÈQUE"));
  const stored = async () => (await db(`quiz_entries?title=eq.${encodeURIComponent(`Chanson ${TAG}`)}`))[0], song = await stored();
  check("the song is stored in both languages; the common question translated itself, the name stayed", JSON.stringify(song?.translations) === JSON.stringify({ en: { prompt_text: "Which song is currently playing?", answer_options: ["A cat", "A dog", null, "A cow"] } }), JSON.stringify(song?.translations));
  await page.goto(`${BASE}/submit?edit=${song.id}&scene=off`);
  await seen(page.locator('[data-field="option-0"]')); await sleep(600);
  await option(0).fill("Un lapin");
  check("a changed answer drops its old translation, the others stay", await second("A").inputValue() === "" && await second("B").inputValue() === "A dog");
  await option(0).fill("Un chat");
  check("and gets it back when it is changed back", await second("A").inputValue() === "A cat");
  await option(0).fill("Un lapin");
  await button(page, "ENREGISTRER LES CHANGEMENTS").click(); await seen(page.getByText("LA BIBLIOTHÈQUE GARDE TES CHANGEMENTS"));
  check("so no player ever sees an answer that is not there any more", (await stored()).translations.en.answer_options[0] === null);
  await page.getByRole("link", { name: "BIBLIOTHÈQUE", exact: true }).click(); await seen(page.getByRole("heading", { name: `Chanson ${TAG}` })); await sleep(500); await read(page, "library");
  await button(page, "English").click();
  check("the library shows a question in the language of its reader", await seen(page.getByText("Which song is currently playing?")) && await seen(page.getByText("A dog")) && await seen(page.getByText("Un lapin")));

  // The emails follow the choice made here.
  let meta; for (let i = 0; i < 30; i += 1) { meta = (await (await fetch(`${API}/auth/v1/admin/users/${song.owner_id}`, { headers: { apikey: secretKey } })).json()).user_metadata; if (meta?.language === "en") break; await sleep(200); }
  check("a change of language reaches the account", meta?.language === "en" && meta.player_name === "Zoé", JSON.stringify(meta));
  await fetch(`${API}/auth/v1/admin/users/${song.owner_id}`, { method: "PUT", headers: { apikey: secretKey, "Content-Type": "application/json" }, body: JSON.stringify({ user_metadata: { language: "fr" } }) });
  since = Date.now() - 1000;
  await fetch(`${API}/auth/v1/recover`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
  const lost = await mail(email, since);
  check("so does the email for a lost password", /^Choisis un nouveau mot de passe/.test(lost?.subject ?? "") && /ton mot de passe reste le même/.test(lost.html), lost?.subject);
  const phone = await open("fr-CA", { width: 320, height: 600 });
  await phone.goto(lost.link.replace(new URL(lost.link).origin, BASE)); await seen(button(phone, "CONTINUER")); await read(phone, "confirm-phone");
  await button(phone, "CONTINUER").click(); await seen(button(phone, "ENREGISTRER MON MOT DE PASSE")); await read(phone, "confirm-password");
  await phone.goto(`${BASE}/entries`); await seen(phone.getByText(`Chanson ${TAG}`), 20_000); await sleep(500); await read(phone, "library-phone");
  await phone.goto(`${BASE}/submit`); await seen(phone.getByRole("heading", { name: "Le Scriptorium" })); await sleep(500); await read(phone, "desk-phone");
  // Accounts from before the French version know no language: English, without an error.
  const old = `${TAG}-old@example.com`;
  await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: { apikey: secretKey, "Content-Type": "application/json" }, body: JSON.stringify({ email: old, password: PASS, email_confirm: true, user_metadata: { player_name: "Old" } }) });
  since = Date.now() - 1000;
  await fetch(`${API}/auth/v1/recover`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email: old }) });
  check("accounts without a language get English", (await mail(old, since))?.subject === "Choose a new password for Olympus Night");
  await Promise.all([page, phone].map((x) => x.context().close()));
}

const only = process.argv.slice(2).filter((a) => !a.startsWith("http"));
const run = async (name, what) => { if (only.length && !only.includes(name)) return; try { await what(); } catch (error) { check(`${name}: ran to its end`, false, String(error.stack).split("\n").filter((l) => !/node_modules|node:/.test(l)).slice(0, 6).join(" ")); } };
try {
  await run("source", source);
  await Promise.all([run("visits", visits), run("evening", evening), run("library", library)]);
  check("no French screen has a word that stayed English", stayed.length === 0, [...new Set(stayed)].join(" | "));
  check("and all of its text fits", tight.length === 0, [...new Set(tight)].join(" | "));
  check("no page had an error", errors.length === 0, errors.slice(0, 3).join(" | "));
} finally {
  await browser.close();
  for (const id of rooms) await db(`rooms?id=eq.${id}`, { method: "DELETE" });
  await db(`quiz_entries?or=(creator.eq.${TAG},title.like.*${TAG}*)`, { method: "DELETE" });
  const { users } = await (await fetch(`${API}/auth/v1/admin/users?per_page=1000`, { headers: { apikey: secretKey } })).json();
  for (const user of users) if (user.email?.startsWith(TAG)) await fetch(`${API}/auth/v1/admin/users/${user.id}`, { method: "DELETE", headers: { apikey: secretKey } });
}
console.log(failures ? `\n${failures} failed` : "\nAll good.");
process.exit(failures ? 1 : 0);
