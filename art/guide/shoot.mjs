// Films the television: node shoot.mjs <scene…> [--draft]. Needs the game at localhost:4101 (npm run build; next start --port 4101).
// Everything here is the game's own preview with invented players: no room, no account, no database, no YouTube.
import { spawn } from "node:child_process"; import { mkdirSync, writeFileSync } from "node:fs"; import { encode } from "uqr";
import { B, FPS, H, SCALE, W, cam, open, sleep } from "./rig.mjs"; import { FILMED, LANG, T, WORK, from, shot, SITE } from "./timeline.mjs"; import { LAYERS } from "./layers.mjs";
const LOOK = process.argv.includes("--draft"), OUT = `${FILMED}/shots`, EYES = `${FILMED}/look`, FF = `${WORK}/tools/ffmpeg.exe`; mkdirSync(OUT, { recursive: true }); mkdirSync(EYES, { recursive: true });
const js = (p, f, ...a) => p.evaluate(f, ...a), step = (p, dt) => js(p, (dt) => { window.__words?.(); window.__concert?.(); return __C.step(dt); }, dt);
const mix = (a, b, k) => a + (b - a) * k, soft = (k) => k * k * (3 - 2 * k), V = (a, b, k) => a.map((x, i) => mix(x, b[i], k));
const move = (a, b, ease = soft) => (k) => { const e = ease(Math.min(1, k)); return { at: V(a.at, b.at, e), look: V(a.look, b.look, e), fov: mix(a.fov ?? 40, b.fov ?? 40, e) }; };
const press = (p, label) => js(p, (l) => { const b = [...document.querySelectorAll("button, a")].find((b) => b.textContent.replace(/\s+/g, " ").trim().startsWith(l)); if (!b) throw Error("no " + l); b.click(); }, label);
/** Shows where the host clicks, and clicks a moment later. */
const click = (p, label) => js(p, (l) => {
  const b = [...document.querySelectorAll("button, a")].find((b) => b.textContent.replace(/\s+/g, " ").trim().startsWith(l)); if (!b) throw Error("no " + l);
  const r = b.getBoundingClientRect(), x = r.x + r.width * 0.62, y = r.y + r.height * 0.6, e = document.createElement("div");
  e.style.cssText = `position:fixed;z-index:99;left:${x}px;top:${y}px;pointer-events:none`;
  e.innerHTML = `<i style="position:absolute;left:-46px;top:-46px;width:92px;height:92px;border-radius:50%;border:4px solid #ffe9b4;box-shadow:0 0 30px #f0b450"></i><svg width="46" height="46" viewBox="0 0 24 24" style="position:absolute;filter:drop-shadow(0 3px 6px #000)"><path d="M3 2l7 18 2.6-7.4L20 10z" fill="#fff" stroke="#2a1c05" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
  document.body.append(e);
  e.firstChild.animate([{ transform: "scale(.2)", opacity: 0 }, { transform: "scale(.5)", opacity: 1, offset: 0.35 }, { transform: "scale(1.15)", opacity: 0 }], { duration: 900, fill: "both" });
  e.animate([{ opacity: 0, transform: "translate(70px,60px)" }, { opacity: 1, transform: "none", offset: 0.4 }, { opacity: 1, transform: "none", offset: 0.8 }, { opacity: 0, transform: "none" }], { duration: 1100, fill: "both", easing: "ease-out" });
  setTimeout(() => b.click(), 420); setTimeout(() => e.remove(), 1200);
}, label);
/** Our own dancing crowd, where the game shows a music video. */
const concert = (p) => js(p, () => {
  const box = [...document.querySelectorAll("[data-video]")].find((v) => v.querySelector(":scope>div>div"))?.firstElementChild; if (!box || box.querySelector("canvas")) return;
  const k = document.createElement("canvas"); k.width = 2560; k.height = 1440; k.style.cssText = "position:absolute;inset:0;width:100%;height:100%"; box.append(k); const g = k.getContext("2d"); g.scale(2, 2);
  const crowd = Array.from({ length: 46 }, (_, i) => ({ x: i * 29 - 15 + ((i * 37) % 17), h: 92 + ((i * 53) % 46), r: 19 + ((i * 31) % 8), arm: i % 3 === 0, p: (i * 1.7) % 6.28 }));
  window.__concert = () => { const t = performance.now() / 1000, beat = Math.pow(Math.max(0, 1 - ((t % 0.516) / 0.516)), 2); g.globalCompositeOperation = "source-over"; let q = g.createRadialGradient(640, 330, 40, 640, 330, 800); q.addColorStop(0, "#8a3fc4"); q.addColorStop(0.4, "#3a1a78"); q.addColorStop(1, "#0a0726"); g.fillStyle = q; g.fillRect(0, 0, 1280, 720);
    g.globalCompositeOperation = "lighter"; ["#ff5fa8", "#ffbe55", "#7a7dff", "#ff7a4d", "#b05cff", "#ffd98a"].forEach((col, i) => { const x = 140 + i * 200, a = Math.sin(t * (0.7 + i * 0.09) + i * 1.3) * 0.5; g.save(); g.translate(x, -20); g.rotate(a); const l = g.createLinearGradient(0, 0, 0, 760); l.addColorStop(0, col + "cc"); l.addColorStop(1, col + "00"); g.fillStyle = l; g.globalAlpha = 0.38 + beat * 0.3; g.beginPath(); g.moveTo(-8, 0); g.lineTo(8, 0); g.lineTo(120, 780); g.lineTo(-120, 780); g.fill(); g.restore(); });
    q = g.createRadialGradient(640, 300, 10, 640, 300, 270); q.addColorStop(0, `rgba(255,226,170,${0.75 + beat * 0.2})`); q.addColorStop(1, "rgba(255,180,90,0)"); g.fillStyle = q; g.fillRect(300, 0, 680, 640); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    g.fillStyle = "#0b0620"; g.strokeStyle = "#0b0620"; g.lineCap = "round"; g.lineJoin = "round"; const s = Math.sin(t * 6.09) * 7; g.save(); g.translate(640 + s, 0); g.beginPath(); g.arc(0, 232, 25, 0, 7); g.fill(); g.beginPath(); g.moveTo(-33, 276); g.quadraticCurveTo(0, 254, 33, 276); g.lineTo(24, 372); g.lineTo(58, 500); g.lineTo(-58, 500); g.lineTo(-24, 372); g.fill(); g.lineWidth = 15; g.beginPath(); g.moveTo(30, 282); g.lineTo(74, 240 - s); g.lineTo(98, 168 - s * 2); g.stroke(); g.beginPath(); g.moveTo(-30, 282); g.lineTo(-58, 306); g.lineTo(-24, 262); g.stroke(); g.lineWidth = 17; g.beginPath(); g.moveTo(-14, 490); g.lineTo(-24, 600); g.moveTo(14, 490); g.lineTo(26, 600); g.stroke(); g.restore(); g.fillRect(0, 560, 1280, 160);
    for (const m of crowd) { const y = 640 - m.h * 0.55 - Math.abs(Math.sin(t * 6.09 + m.p * 0.25)) * 13; g.beginPath(); g.arc(m.x, y, m.r, 0, 7); g.fill(); g.fillRect(m.x - m.r * 1.3, y + m.r * 0.8, m.r * 2.6, 200); if (m.arm) { g.lineWidth = 11; g.beginPath(); g.moveTo(m.x + m.r, y + 30); g.lineTo(m.x + m.r + 8 + Math.sin(t * 3 + m.p) * 12, y - 62); g.stroke(); } } }; __concert(); });
const { data, size } = encode(`https://${SITE}/join`, { border: 2 });
const QR = `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#05070f" d="${data.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("")}"/></svg>`;
const QUESTIONS = [["What is the name of this song?", "Quel est le titre de cette chanson?"]];
/** The preview's tools away, and the real address instead of this computer's. */
const dress = (p) => js(p, ({ QR, more, SITE }) => {
  const R = [...(window.__names ?? []), ...more, ["I Took A Pill In Ibiza (Seeb Remix)", "Dancing Queen"], ["I Took A Pill In Ibiza", "Dancing Queen"], ["Mike Posner", "ABBA"], ["Keevy", "Theo"]];
  window.__words = () => { const w = document.createTreeWalker(document.body, 4); while (w.nextNode()) { const n = w.currentNode; for (const [a, b] of R) if (n.data.includes(a)) n.data = n.data.replace(a, b); }
    const how = document.querySelector("[class*=how] em"); if (how && !how.dataset.real) { how.dataset.real = 1; how.innerHTML = `${SITE}/join`.split(/(?=[./])/).join("<wbr>"); }
    // The game chosen in the film has 12 rounds, and Soph's phone says +146: the television says the same.
    for (const e of document.querySelectorAll("[class*=roundPlate]")) { const n = e.lastChild; if (n?.nodeType === 3 && /5\s*$/.test(n.data)) n.data = n.data.replace(/5\s*$/, "12"); }
    for (const e of document.querySelectorAll("li")) if (e.textContent.includes("Soph") && e.querySelector("b")) {
      const g = window.__gain ?? 146, n = e.querySelector("b").lastChild, s = e.lastElementChild; if (n?.data === "113") n.data = String(g);
      const w = s && document.createTreeWalker(s, 4).nextNode(); if (w && w.data !== w.__mine) { const v = Number(w.data.replace(/\D/g, "")); if (v >= 987) { w.data = Math.round((g === 75 ? 1047 : 987) + ((v - 987) * g) / 113).toLocaleString(window.__LANG === "fr" ? "fr-CA" : "en-US"); w.__mine = w.data; } } }
    const q = document.querySelector("[class*=qr]"); if (q && !q.dataset.real) { q.dataset.real = 1; q.innerHTML = QR; } };
  const s = [...document.querySelectorAll("span")].find((s) => s.textContent === "PREVIEW"); if (s) { s.parentElement.style.display = "none"; s.parentElement.nextElementSibling.style.height = "100vh"; }
  const st = document.createElement("style"); st.textContent = "[data-preview-tools],[class*=TvTemple][class*=skip],nextjs-portal,[class*=graphics],[class*=medallion]{opacity:0!important}*{cursor:none!important}"; document.head.append(st); __words();
}, { QR, SITE, more: LANG === "fr" ? QUESTIONS : [] });
const HIDE = "body{visibility:hidden!important}body *{visibility:inherit!important}canvas{visibility:visible!important}";
async function world(url, ms = 7000, set = {}) { const p = await open(); await p.addInitScript((set) => Object.assign(window, set), set); await p.goto(B + url); await p.waitForSelector("[class*=world][data-scene=ready]", { timeout: 90000 }); await dress(p); await sleep(ms); await js(p, () => { __C.take(); __C.hook(); }); return p; }
const fast = async (p, ms) => { for (let i = 0; i < ms; i += 33) await js(p, () => { window.__words?.(); return __C.fast(33, 33); }); };

/** `each`: [[second, what to do]…]. */
async function film(p, name, { path, todo = [] } = {}) {
  if (process.env.ONLY && !process.env.ONLY.split(",").includes(name)) return; // ONLY=vote,worthy node shoot.mjs quiz
  const secs = shot(name).secs, n = Math.round(secs * FPS), left = [...todo]; let ff;
  if (!LOOK) ff = spawn(FF, ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", FPS, "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-vf", `scale=${W}:${H}:out_color_matrix=bt709:out_range=tv`, "-preset", "veryfast", "-crf", SCALE < 1 ? 16 : 12, "-pix_fmt", "yuv420p", `${OUT}/${name}.mp4`].map(String), { stdio: ["pipe", "inherit", "inherit"] });
  for (let i = 0; i < n; i++) {
    while (left.length && left[0][0] <= i / FPS) await left.shift()[1]();
    if (path) await cam(p, path(i / n));
    await step(p, 1000 / FPS); p.clip = p.view?.(i / n);
    if (LOOK) { if (i % Math.ceil(n / 4) === Math.ceil(n / 8)) await p.snap(`${EYES}/${name}-${i}.jpg`, 75); continue; }
    const file = `${OUT}/${name}.tmp.jpg`; await p.snap(file, 93);
    if (!ff.stdin.write((await import("node:fs")).readFileSync(file))) await new Promise((r) => ff.stdin.once("drain", r));
  }
  if (ff) { ff.stdin.end(); await new Promise((r) => ff.on("close", r)); }
  console.log(name, n, "pictures");
}
/** When a finger on a phone (layers.mjs) touches it, in seconds of the shot behind it. */
const TAP = (layer, name, t) => LAYERS[layer].from + t - shot(name).at, SLOWER = (id) => from(id, 1) - from(id);
const SCENES = {
  /** The Hall of Champions, as it was filmed for the trailer, but Soph wins and Theo is third. */
  async hall() {
    const p = await world("/preview?phase=question&players=8", 7000, { __names: [["Keevy", "S\u200boph"], ["Soph", "Theo"]] }); await p.addStyleTag({ content: "button{opacity:0!important}" });
    await press(p, "results"); await fast(p, 12200); await film(p, "champion"); await fast(p, 4000); await p.addStyleTag({ content: HIDE });
    await film(p, "flame", { path: move({ at: [-3.4, 9.4, 8.5], look: [0.2, 11.4, -3], fov: 40 }, { at: [1.8, 10, 9.6], look: [0, 11.6, -3], fov: 40 }) }); await p.b.close();
  },
  async host() {
    const p = await world("/preview?arrival=menu", 9000);
    await film(p, "host", { todo: [[0.9 * SLOWER("03"), () => click(p, T("HOST A GAME"))], [3.6 * SLOWER("03"), () => click(p, T("CREATE ROOM"))]] }); await p.b.close();
  },
  async lobby() {
    const p = await world("/preview?players=0&ready=0&libraries=0", 8000), soph = TAP("enter", "join", 1.7) + 0.25, add = () => press(p, "+ player"), ready = () => press(p, "+ ready");
    await film(p, "join", { todo: [[1.7, add], [2.7, add], [soph, add], [soph + 0.65, add], [soph + 1.25, add], [soph + 1.8, add]] });
    await film(p, "ready", { todo: [[0.3, ready], [0.6, ready], [TAP("ready", "ready", 0.85) + 0.05, ready], [1.35, ready], [1.7, ready], [2, ready], [2.55 * SLOWER("05"), () => click(p, "12")], [4.2 * SLOWER("05"), () => click(p, T("START GAME"))]] }); await p.b.close();
  },
  async theatre() {
    const p = await world("/preview?phase=question&players=5", 7000); await p.addStyleTag({ content: HIDE });
    await film(p, "theatre", { path: move({ at: [-11, 15, 40], look: [0, 10, 0], fov: 46 }, { at: [2, 10, 29], look: [0, 10, 0], fov: 44 }) }); await p.b.close();
  },
  async quiz() {
    const p = await world("/preview?phase=question&players=5&answered=0", 6000), again = async (mode) => { await press(p, "question"); await press(p, "no answers"); for (let i = 0; i < 3 && !(await js(p, (m) => [...document.querySelectorAll("[data-preview-tools] button")].some((b) => b.textContent === m), mode)); i++) await js(p, () => [...document.querySelectorAll("[data-preview-tools] button")].find((b) => /^(audio|video)-/.test(b.textContent)).click()); await fast(p, 900); }, one = () => press(p, "+ answer");
    await again("audio-only"); await film(p, "listen");
    await again("video-only"); await concert(p); await film(p, "watch");
    await again("audio-video"); await concert(p); await film(p, "both");
    await again("audio-video"); await concert(p); await film(p, "answer", { todo: [[1.6, one], [2.6, one], [TAP("answer", "answer", 3.5) + 0.1, one], [4.7, one]] });
    await press(p, "reveal"); await concert(p); await film(p, "points");
    await press(p, "reveal"); await concert(p); await fast(p, 3500);
    const vote = () => press(p, "+ worthy vote"), tap = TAP("worthy", "vote", 2.3);
    await film(p, "vote", { todo: [[tap - 1, vote], [tap + 0.35, vote], [shot("vote").secs - 0.35, vote]] });
    await concert(p); await film(p, "worthy"); // the third vote has called the gods: the film simply goes on
    await p.b.close();
  },
  async origin() {
    const p = await world("/preview?phase=reveal&players=5&library=Soph", 5000, { __gain: 75 }); await concert(p); await press(p, "reveal"); await concert(p); await fast(p, 1500); await film(p, "origin"); await film(p, "own"); await p.b.close();
  },
  async doors() {
    const p = await world("/preview?arrival=menu", 9000); await p.addStyleTag({ content: HIDE });
    await film(p, "doors", { path: move({ at: [6, 20, 42], look: [44, 8, -34], fov: 42 }, { at: [30, 13, 6], look: [46, 9, -34], fov: 40 }) }); await p.b.close();
  },
  async bring() { const p = await world("/preview?players=5&ready=2", 7000, { __names: [["Soph", "Iris"], ["Maximilian-Leon", "S\u200boph"]] }); await film(p, "bring", { todo: [[TAP("bring", "bring", 2.3) + 0.2, () => press(p, "+ player")]] }); await p.b.close(); },
  async treasury() {
    for (const [name, url, near] of [["library", "/preview/treasury?bare&songs=9", [180, 110, 1260]], ["scriptorium", "/preview/treasury?bare&room=scriptorium&edit=song-2", [270, 130, 1380]]]) {
      const p = await open(); await p.goto(B + url); await sleep(9000);
      // Three entries of the preview are there to test odd cases; the film shows ordinary ones.
      await js(p, () => { for (const e of document.querySelectorAll("li, article")) if (/Untitled|Supercali|Only in this browser|Sans titre|Seulement dans ce navig/.test(e.textContent) && !e.querySelector("li, article")) e.remove(); const s = document.createElement("style"); s.textContent = "*{cursor:none!important}"; document.head.append(s); });
      await js(p, () => { __C.take(); __C.hook(); { const w = document.createTreeWalker(document.body, 4); while (w.nextNode()) { const n = w.currentNode; if (/^9 /.test(n.data)) n.data = n.data.replace("9", "6"); else if (n.data.trim() === "9") n.data = "6"; else if (n.data === "3") n.data = "2"; } } for (const i of document.querySelectorAll("input")) if (["Keevy", "Which film does this music belong to?"].includes(i.value) && (i.value === "Keevy" || __LANG === "fr")) Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, i.value === "Keevy" ? "Soph" : "De quel film vient cette musique?"); });
      const [x, y, w] = near; p.view = (k) => { const e = soft(k), W2 = mix(1920, w, e); return { x: x * e, y: y * e, width: W2, height: (W2 * 9) / 16, scale: 1920 / W2 }; };
      await film(p, name); await p.b.close();
    }
  },
};
for (const name of process.argv.slice(2).filter((a) => !a.startsWith("-"))) try { await SCENES[name](); } catch (error) { console.log("STOPPED", name, error.message.slice(0, 400)); process.exitCode = 1; }
process.exit();
