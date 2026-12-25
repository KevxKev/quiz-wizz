// Checks how the 3D world starts and adapts: ENTER OLYMPUS, the graphics levels, the 2D version,
// and that phones never download any of it. Takes about a minute and needs a graphics card.
//   npm run test:graphics                            the address in .env.local
//   npm run test:graphics -- http://localhost:4101   another one; a production build is best
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

import { createJudge, guessQuality, isSoftware, PROFILES } from "../lib/quality.ts";

const BASE_URL = process.argv.find((a) => a.startsWith("http")) ?? readFileSync(".env.local", "utf8").match(/^NEXT_PUBLIC_SITE_URL=(.+)$/m)[1].trim();
const startedAt = Date.now();
let failures = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "  ok " : "FAIL "} ${String(Math.round((Date.now() - startedAt) / 1000)).padStart(3)}s  ${label}${detail !== "" ? `  (${detail})` : ""}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ── 1. The judge, without a browser ─────────────────────────────────────────
/** Plays `seconds` of a game on a computer that draws `pace(level, second)` pictures per second. */
function play(start, seconds, pace) {
  const judge = createJudge(), changes = [];
  let level = start;
  for (let second = 0; second < seconds && level !== "flat"; second += 1) {
    const verdict = judge(level, pace(level, second));
    if (verdict) changes.push(`${second}s ${level = verdict}`);
  }
  return { level, changes };
}
const noise = (second) => ((second * 7919) % 5) - 2;
const steady = play("high", 1800, () => 60), hiccups = play("high", 1800, (_, s) => (s % 6 === 0 ? 20 : 60));
check("a smooth picture, or single slow seconds, change nothing", steady.changes.length + hiccups.changes.length === 0);
const laptop = play("high", 1800, (level, s) => ({ high: 33, medium: 59, low: 60 })[level] + noise(s) * 0.5);
check("too much for the graphics card: one level down, one more try, then it stays", laptop.level === "medium" && laptop.changes.length === 3, laptop.changes.join(", "));
const old = play("medium", 1800, (level, s) => ({ high: 9, medium: 24, low: 52 })[level] + noise(s));
check("an old computer ends at the lowest level", old.level === "low" && old.changes.length === 1, old.changes.join(", "));
const film = play("high", 1800, () => 30);
check("a 30 Hz television or a slow processor keeps the beautiful level", film.level === "high" && film.changes.length <= 2, film.changes.join(", "));
const busy = play("high", 1800, (_, s) => (s > 300 && s < 330 ? 35 : 60));
check("half a minute of trouble does not lower it for the evening", busy.level === "high" && busy.changes.length <= 3, busy.changes.join(", "));
check("hopeless at the lowest level: the 2D version", play("low", 60, () => 6).level === "flat");
check("the first guess fits the computer", guessQuality("ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11)", 16, 8) === "high" && guessQuality("ANGLE (Intel, Intel(R) UHD Graphics 620)", 8, 8) === "medium" && guessQuality("", 8, undefined) === "medium" && guessQuality("ANGLE (Intel, Intel(R) HD Graphics)", 2, 4) === "low" && isSoftware("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))"));

// ── 2. In the browser ───────────────────────────────────────────────────────
const GPU = ["--enable-gpu", "--ignore-gpu-blocklist"];
const HEAVY = /\/olympus\/.*\.(glb|ktx2)|\/basis\/|\/draco\/|dionysos/;
const TV = { width: 1280, height: 720 };
async function screen(browser, options = {}, path = "/", before) {
  const context = await browser.newContext({ viewport: TV, ...options });
  const page = await context.newPage();
  page.problems = []; page.files = []; page.engine = false;
  if (options.isMobile) page.on("response", async (response) => { if (response.url().endsWith(".js") && (await response.text().catch(() => "")).includes("WebGLRenderer")) page.engine = true; });
  page.on("pageerror", (error) => page.problems.push(error.message));
  page.on("console", (message) => { if (/\/olympus\/.*preloaded using link preload but not used|WebGL: |CONTEXT_LOST/.test(message.text())) page.problems.push(message.text().slice(0, 160)); });
  page.on("request", (request) => { const { pathname } = new URL(request.url()); if (HEAVY.test(pathname)) page.files.push(pathname); });
  await page.addInitScript(() => {
    window.__played = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { if (!window.__played.includes(this)) window.__played.push(this); return play.call(this); };
    window.__contexts = 0;
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { if (kind === "webgl2") window.__contexts += 1; return get.call(this, kind, ...rest); };
  });
  if (before) await page.addInitScript(before);
  await page.goto(BASE_URL + path);
  return page;
}
const world = (page, state) => page.waitForSelector(`[class*=world][data-scene=${state}]`, { timeout: 60000 }).then(() => true, () => false);
const enterButton = (page) => page.getByRole("button", { name: "ENTER OLYMPUS" });
const host = (page) => page.getByRole("link", { name: /HOST A GAME/ });
/** How visible the names of the main menu are. */
const names = (page) => host(page).evaluate((el) => { let seen = 1; for (let e = el; e; e = e.parentElement) seen *= getComputedStyle(e).visibility === "hidden" ? 0 : Number(getComputedStyle(e).opacity); return seen; });
const namesWithin = async (page, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await names(page) > 0.9) return true; return false; };
const song = (page) => page.evaluate(() => { const a = window.__played.find((x) => x.src.includes("dionysos")); return a ? { playing: !a.paused, at: a.currentTime } : null; });
const drawn = (page) => page.evaluate(() => { const c = document.querySelector("canvas"); return c ? [c.width, c.height] : null; });

async function opening(browser) {
  const page = await screen(browser);
  check("ENTER OLYMPUS is there before the world is", await enterButton(page).waitFor({ timeout: 5000 }).then(() => true, () => false));
  await world(page, "ready");
  await sleep(1200);
  check("the world waits: no music, no destinations", (await song(page)) === null && (await names(page)) < 0.01);
  const frames = () => page.evaluate(() => document.querySelector("canvas").toDataURL().length);
  check("the picture under the still stays put", (await frames()) === (await frames()));
  await enterButton(page).click();
  await sleep(700);
  const music = await song(page);
  check("the click starts the song at its first bar, together with the flight", music?.playing && music.at < 1.5 && (await names(page)) < 0.01, `at ${music?.at.toFixed(1)} s`);
  await page.keyboard.press("Shift");
  check("any key leads on to the menu", await namesWithin(page, 6000));
  const before = page.files.length;
  await page.reload();
  await world(page, "ready");
  check("a reload in the same evening goes straight to the menu", (await enterButton(page).count()) === 0 && await namesWithin(page, 2500));
  await host(page).click();
  await page.waitForURL("**/host");
  await sleep(1500);
  await page.goBack();
  await sleep(2500);
  check("coming back from the gate needs neither a click nor the flight", (await enterButton(page).count()) === 0 && await namesWithin(page, 4000));
  const again = page.files.slice(before);
  check("one world for all pages, and no file asked for twice", (await page.evaluate(() => window.__contexts)) === 1 && new Set(again).size === again.length, again.filter((f, i) => again.indexOf(f) !== i).join());
  check("no errors in the opening", page.problems.length === 0, page.problems[0]);
  await page.context().close();
}
async function impatient(browser) {
  const page = await screen(browser);
  await enterButton(page).click();
  const waiting = await page.getByText("OLYMPUS AWAKENS").isVisible().catch(() => false);
  await world(page, "ready");
  await sleep(900);
  check("pressed too early, it opens by itself as soon as it can", waiting && (await song(page))?.playing && (await page.getByText("OLYMPUS AWAKENS").count()) === 0);
  await page.context().close();
  const keys = await screen(browser, { reducedMotion: "reduce" });
  await world(keys, "ready");
  await keys.keyboard.press("Enter");
  check("ENTER on the keyboard works, and reduced motion means no flight", await namesWithin(keys, 2500) && (await song(keys))?.playing);
  await keys.context().close();
}
async function levels(browser) {
  const size = async (level, viewport) => {
    const page = await screen(browser, { viewport }, "/", `localStorage.setItem("olympus-quality","${level}")`);
    await world(page, "ready");
    const [w, h] = await drawn(page), errors = page.problems.length;
    await page.context().close();
    return { w, h, fits: w * h <= PROFILES[level].pixels * 1.01, errors };
  };
  const all = [await size("high", { width: 3840, height: 2160 }), await size("medium", { width: 3840, height: 2160 }), await size("low", { width: 1920, height: 1080 })];
  check("a 4K screen is drawn with 1440p (high) or 1080p (medium), low with 720p", all.every((s) => s.fits && !s.errors) && all[0].w === 2560 && all[1].w === 1920 && all[2].w === 1280, all.map((s) => `${s.w}×${s.h}`).join(", "));
  const page = await screen(browser);
  await world(page, "ready");
  await enterButton(page).click();
  await page.keyboard.press("Shift");
  await namesWithin(page, 8000);
  await page.getByRole("button", { name: /^GRAPHICS/ }).click();
  await page.getByRole("radio", { name: /^Low/ }).click();
  await sleep(400);
  const low = await drawn(page);
  await page.reload();
  const kept = await page.getByRole("button", { name: "GRAPHICS: LOW" }).waitFor({ timeout: 20000 }).then(() => true, () => false);
  check("the host's choice works at once and is kept", low[0] * low[1] <= PROFILES.low.pixels * 1.01 && kept, low.join("×"));
  await page.getByRole("button", { name: /^GRAPHICS/ }).click();
  await page.getByRole("radio", { name: /^Automatic/ }).click();
  check("AUTOMATIC forgets it again", (await page.evaluate(() => localStorage.getItem("olympus-quality"))) === null);
  await page.context().close();
}
/** The host's volume and mute buttons, for the music and for the effects. */
async function volumes(browser) {
  const page = await screen(browser);
  await world(page, "ready");
  await enterButton(page).click();
  await page.keyboard.press("Shift");
  await namesWithin(page, 8000);
  const music = () => page.evaluate(() => window.__played.find((x) => x.src.includes("dionysos"))?.volume ?? null);
  const becomes = async (good) => { for (const end = Date.now() + 6000; Date.now() < end; await sleep(100)) { const v = await music(); if (v !== null && good(v)) return true; } return false; };
  const toggle = page.getByRole("button", { name: /^SOUND/ });
  const loud = await becomes((v) => v > 0.1);
  await toggle.click();
  await page.getByRole("button", { name: "Mute: Music" }).click();
  const muted = await becomes((v) => v === 0);
  await page.getByRole("button", { name: "Mute: Music" }).click();
  check("MUTE silences the menu music at once, and gives it back", loud && muted && await becomes((v) => v > 0.1));
  await page.getByRole("slider", { name: "Volume: Effects" }).fill("40");
  await page.getByRole("button", { name: "Mute: Music" }).click();
  await page.reload();
  await toggle.waitFor({ timeout: 20000 });
  await namesWithin(page, 8000);
  await toggle.click();
  const saved = [await page.getByRole("slider", { name: "Volume: Effects" }).inputValue(), await page.getByRole("button", { name: "Mute: Music" }).getAttribute("aria-pressed")];
  check("the volumes are kept on this computer", saved[0] === "40" && saved[1] === "true", saved.join(", "));
  await page.getByRole("button", { name: "Mute: Effects" }).click();
  check("the button says when everything is off", await page.getByRole("button", { name: "SOUND: OFF" }).isVisible());
  await page.context().close();
}
async function without(browser) {
  const [off, phone, phoneHost] = await Promise.all([
    screen(browser, {}, "/?scene=off"),
    screen(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
    screen(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, "/join"),
  ]);
  await Promise.all([off, phone].map((page) => world(page, "flat")));
  await sleep(2500);
  check("the 2D version opens at once, without ENTER OLYMPUS", (await enterButton(off).count()) === 0 && await namesWithin(off, 2000));
  check("a phone does not download the 3D engine either", !phone.engine && !phoneHost.engine);
  check("a phone downloads no world and no music", phone.files.length + phoneHost.files.length === 0 && await namesWithin(phone, 2000), [...phone.files, ...phoneHost.files].slice(0, 3).join());
  for (const page of [off, phone, phoneHost]) await page.context().close();
}
async function noCard() {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "chrome", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await screen(browser), since = Date.now();
  check("without a graphics card the 2D version comes by itself", await world(page, "flat") && await namesWithin(page, 3000), `after ${((Date.now() - since) / 1000).toFixed(1)} s`);
  await browser.close();
}

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "chrome", args: GPU });
try {
  // Two at a time: each draws a whole world.
  const run = async (list) => { for (const part of await Promise.allSettled(list)) if (part.status === "rejected") check(part.reason.message.split("\n")[0], false); };
  await run([opening(browser), impatient(browser)]);
  await run([levels(browser), without(browser), noCard()]);
  await run([volumes(browser)]);
} finally { await browser.close(); }
console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
process.exit(failures ? 1 : 0);
