// What lies over the picture, each piece a film of its own with real transparency: titles, phones, labels.
// node layers.mjs <piece…|all> [--draft]. The phones are the game's real screens, running.
import { spawn } from "node:child_process"; import { mkdirSync, readFileSync, writeFileSync } from "node:fs"; import { encode } from "uqr";
import { B, FPS, SCALE, open, sleep } from "./rig.mjs"; import { CARDS, END, FILMED, LANG, NARRATION, T, WORK, at, shot } from "./timeline.mjs";
const FR = LANG === "fr", card = (i) => CARDS[i].at, LOOK = process.argv.includes("--draft"), OUT = `${FILMED}/layers`; mkdirSync(OUT, { recursive: true }); mkdirSync(`${FILMED}/look`, { recursive: true });
const R = 1545; // where a phone stands: its middle
const phone = (src, from, to, o = {}) => ({ kind: "phone", src: `/preview/phone?bare&state=${src}`, from, to, x: R, tilt: -13, ...o });
export const LAYERS = {
  logo: { kind: "logo", from: 0.5, to: at("01", 3.9) },
  ...Object.fromEntries(NARRATION.chapters.map((c, i) => [`card${i + 1}`, { kind: "card", n: c.id, title: FR ? c.fr : c.title, from: card(i), to: card(i) + 2.95 }])),
  setup: { kind: "labels", lead: at("02", 0.2) - shot("setup").at, slow: Math.max(1, (shot("setup").secs + 0.05) / 9), from: at("02", 0.2), to: at("02", 8.2) },
  address: { kind: "address", from: at("03", 0), to: at("03", 1.5) },
  scan: { kind: "phone", src: null, camera: true, x: R, tilt: -13, from: at("04", 0.7), to: at("04", 2.7), end: "cut" },
  enter: phone("join&room=KEU8D", at("04", 2.7), at("04", 7.15), { start: "cut", type: [[0.35, "Soph"]], taps: [[1.7, T("ENTER OLYMPUS")]] }),
  ready: phone("lobby", at("05", -0.05), at("05", 2.35), { taps: [[0.85, T("I'M READY")]], name: "Soph" }),
  answer: phone("question&seconds=15", at("08", 0), at("09", -0.2), { taps: [[3.5, "Dancing Queen"]], end: "cut" }),
  points: phone("reveal", at("09", -0.2), at("09", 6.0), { start: "cut" }),
  worthy: phone("reveal", at("11", 0.6), at("11", 5.0), { taps: [[2.3, T("WORTHY")]], settle: 2500 }),
  account: { kind: "phone", src: "/join", account: true, x: 960 + 420, tilt: -10, from: at("13", 0.5), to: at("13", 4.6), type: [[0.7, "Soph"], [1.35, "soph@example.com"], [2.3, "12345678"]] },
  bring: phone("join&songs=24&room=KEU8D", at("15", -0.05), at("15", 3.65), { typed: "Soph", taps: [[2.3, T("INCLUDE MY {n} SONGS").split(" {")[0]]] }),
  own: phone("reveal&library=Soph&rule=contributed", at("16", 0.2), at("16", 5.9), {}),
  ending: { kind: "ending", from: at("19", 1.3), to: END },
};
const { data, size } = encode("https://olympusnight.vercel.app/join", { border: 2 });
const QR = `<svg viewBox="0 0 ${size} ${size}" style="width:100%;display:block" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#05070f" d="${data.map((r, y) => r.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("")}"/></svg>`;

const SAY = { worthy: T("WORTHY"), signIn: T("SIGN IN"), create: T("CREATE AN ACCOUNT"), create2: T("Create an account") };
const build = ({ L, B, QR, secs, FR, SAY }) => {
  const face = (re) => [...document.fonts].find((f) => re.test(f.family) && !/fallback/i.test(f.family))?.family, F = `${face(/cinzel/i)},serif`, J = `${face(/jakarta/i)},sans-serif`;
  document.body.innerHTML = ""; const st = document.createElement("style");
  st.textContent = `html,body{background:transparent!important;overflow:hidden;margin:0}.box{position:absolute;inset:0;opacity:0;text-align:center;font-family:${F};color:#fff3d0}
  .gold{background:linear-gradient(#fffaf0 12%,#f6dfa6 50%,#dba649 90%);-webkit-background-clip:text;color:transparent;filter:drop-shadow(0 0 10px rgba(8,6,36,.9)) drop-shadow(0 0 34px rgba(240,180,80,.4))}
  .row{position:absolute;left:0;right:0}.row span{display:inline-block;white-space:pre}.shade{position:absolute;inset:0;opacity:0}
  .ph{position:absolute;width:390px;height:800px;border-radius:54px;background:#05040f;padding:12px;box-shadow:0 0 0 2px #c9973a,0 0 0 6px #17122e,0 50px 110px rgba(0,0,0,.7),0 0 110px rgba(240,180,80,.3);transform-origin:50% 50%;opacity:0}
  .ph iframe,.cam{width:366px;height:776px;border:0;border-radius:43px;display:block;background:#07051a;overflow:hidden;position:relative}
  .tap{position:absolute;width:76px;height:76px;margin:-38px;border-radius:50%;border:4px solid #ffe9b4;box-shadow:0 0 26px #f0b450;opacity:0}
  .tag{position:absolute;transform:translate(-50%,0);opacity:0;padding:10px 26px 12px;background:rgba(8,11,38,.8);border-top:2px solid #e9bd62;font:700 30px/1.2 ${F};letter-spacing:.1em;white-space:nowrap}.tag small{display:block;font:500 21px/1.35 ${J};letter-spacing:.01em;color:#c4cdee}`; document.head.append(st);
  const el = (html, cls = "", css = "", to = document.body) => { const e = document.createElement("div"); e.className = cls; e.style.cssText = css; e.innerHTML = html; to.append(e); return e; };
  const clamp = (x) => Math.max(0, Math.min(1, x)), out = (k) => 1 - (1 - k) ** 3;
  const LYRE = (s) => `<svg viewBox="0 0 64 64" width="${s}" height="${s}" style="overflow:visible;display:inline-block;filter:drop-shadow(0 0 16px rgba(240,180,80,.6))"><g fill="none" stroke="#e9bd62" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 47C10 38 8 24 15 12c1-3-3-6-5-3M44 47c10-9 12-23 5-35-1-3 3-6 5-3M14 19h36M22 48h20l-3 7H25zM26 19v28M32 19v28M38 19v28"/></g></svg>`;
  /** Letters come out of the dark one after another; the gold belongs to each letter, so a blur may touch it. */
  const letters = (text, css, a, spread = 0.7, box) => { const e = el("", "row", css, box); const s = [...text].map((c) => { const x = document.createElement("span"); x.className = "gold"; x.textContent = c; e.append(x); return x; });
    return (t) => s.forEach((x, i) => { const k = out(clamp((t - a - (i * spread) / s.length) / 0.6)); x.style.opacity = k; x.style.transform = `translateY(${(1 - k) * 22}px)`; }); };
  const line = (css, a, box) => { const e = el("", "", `position:absolute;left:50%;height:2px;width:760px;margin-left:-380px;background:linear-gradient(to right,rgba(233,189,98,0),#e9bd62,rgba(233,189,98,0));${css}`, box); return (t) => { const k = out(clamp((t - a) / 0.9)); e.style.transform = `scaleX(${k})`; e.style.opacity = k; }; };
  const shade = el("", "shade", "background:radial-gradient(ellipse 66% 40% at 50% 47%,rgba(8,6,36,.78),rgba(8,6,36,0))"), box = el("", "box"), parts = [];
  const fade = (t, i = 0.4, o = 0.45) => clamp(t / i) * clamp((secs - t) / o);
  let hands = null;
  if (L.kind === "card") {
    const num = el(`${FR ? "CHAPITRE" : "CHAPTER"} ${L.n}`, "row", "top:390px;font-weight:600;font-size:34px;letter-spacing:.42em;margin-right:-.42em;color:#e9d3a0;text-shadow:0 0 16px #080624", box);
    parts.push((t) => { num.style.opacity = out(clamp(t / 0.6)); }, letters(L.title, `top:452px;font-weight:700;font-size:${L.title.length > 21 ? 84 : L.title.length > 19 ? 92 : 100}px;line-height:1.2;letter-spacing:.07em`, 0.2, 0.7, box), line("top:604px", 0.35, box));
    window.__draw = (t) => { shade.style.opacity = fade(t); box.style.opacity = fade(t, 0.15); box.style.transform = `scale(${1 + 0.03 * (t / secs)})`; parts.forEach((f) => f(t)); };
  } else if (L.kind === "logo" || L.kind === "ending") {
    const end = L.kind === "ending"; const lyre = el(LYRE(104), "row", `top:${end ? 160 : 220}px`, box);
    const y = end ? 270 : 332; parts.push((t) => { lyre.style.opacity = out(clamp((t - (end ? 1.4 : 0)) / 0.8)); },
      letters("OLYMPUS", `top:${y}px;font-weight:800;font-size:182px;line-height:1.1;letter-spacing:.06em;margin-right:-.06em`, end ? 1.5 : 0.2, 0.5, box), letters("NIGHT", `top:${y + 200}px;font-weight:700;font-size:100px;line-height:1.1;letter-spacing:.5em;margin-right:-.5em`, end ? 1.8 : 0.5, 0.4, box),
      end ? letters(FR ? "RÉUNISSEZ VOS AMIS. GAGNEZ VOTRE GLOIRE." : "GATHER YOUR FRIENDS. CLAIM YOUR GLORY.", "top:668px;font-weight:600;font-size:46px;line-height:1.3;letter-spacing:.08em", 2.4, 0.9, box) : letters(FR ? "LE GUIDE DE L’ORACLE" : "THE ORACLE’S GUIDE", "top:672px;font-weight:600;font-size:44px;line-height:1.3;letter-spacing:.3em;margin-right:-.3em", 0.9, 0.6, box));
    if (end) { const a = el("olympusnight.vercel.app", "row", `top:770px;font:700 40px/1.3 ${J};color:#fff3d0;text-shadow:0 0 18px #080624,0 0 34px #080624`, box); parts.push((t) => { a.style.opacity = out(clamp((t - 3.4) / 0.7)); }); }
    window.__draw = (t) => { shade.style.opacity = end ? clamp((t - 1) / 0.8) : fade(t); box.style.opacity = end ? 1 : fade(t, 0.3, 0.5); parts.forEach((f) => f(t)); };
  } else if (L.kind === "address") {
    const e = el("olympusnight.vercel.app", "tag", "left:960px;top:70px;font-family:" + J + ";font-size:42px;letter-spacing:.01em;padding:18px 44px 20px"); window.__draw = (t) => { e.style.opacity = fade(t, 0.3, 0.3); };
  } else if (L.kind === "labels") {
    const T = window.__tags.map(([text, small, a, b, way]) => [el(`${text}<small>${small}</small>`, "tag"), a, b, way]);
    window.__draw = (t) => T.forEach(([e, a, b, way]) => { const [x, y] = way[Math.min(way.length - 1, Math.round((t + L.lead) * 30))]; e.style.left = x + "px"; e.style.top = Math.min(y, 940) + "px"; e.style.opacity = clamp((t - a) / 0.4) * clamp((b - t) / 0.35); });
  } else {
    const e = el(L.camera ? `<div class="cam"><div style="position:absolute;inset:0;background:radial-gradient(circle at 50% 45%,#2a3474,#0a0d2c 75%)"></div><div class="aim" style="position:absolute;left:68px;top:240px;width:230px;padding:14px;box-sizing:border-box;background:#fff;box-shadow:0 0 0 2px #e9bd62">${QR}</div><svg viewBox="0 0 100 100" class="frame" style="position:absolute;left:38px;top:210px;width:290px;height:290px;fill:none;stroke:#ffe7ad;stroke-width:1.6"><path d="M2 22V2h20M78 2h20v20M98 78v20H78M22 98H2V78"/></svg><div class="found" style="position:absolute;left:33px;right:33px;top:560px;padding:16px 0;border-radius:30px;background:#fff;color:#141a3c;font:600 16px ${J};white-space:nowrap;text-align:center;opacity:0">olympusnight.vercel.app</div></div><i class="tap"></i>` : `<iframe></iframe><i class="tap"></i>`, "ph", `left:${L.x - 207}px;top:128px`);
    const f = e.querySelector("iframe"), tap = e.querySelector(".tap"), done = new Set(), doc = () => f?.contentDocument;
    const put = (i, text) => { if (!i) return; Object.getOwnPropertyDescriptor(f.contentWindow.HTMLInputElement.prototype, "value").set.call(i, text); i.dispatchEvent(new f.contentWindow.Event("input", { bubbles: true })); };
    const button = (label) => [...(doc()?.querySelectorAll("button") ?? [])].find((b) => { const x = b.textContent.replace(/\s+/g, " ").replace("’", "'").trim(); return label === SAY.worthy ? x === label : x.includes(label.replace("’", "'")); });
    hands = { put, button, f, doc };
    const words = () => { const d = doc(), w = d?.body && d.createTreeWalker(d.body, 4); while (w && w.nextNode()) { const n = w.currentNode; for (const [a, b] of [["I Took A Pill In Ibiza (Seeb Remix)", "Dancing Queen"], ["I Took A Pill In Ibiza", "Dancing Queen"], ["Mike Posner", "ABBA"], ["of 5", "of 12"], ["sur 5", "sur 12"], ["What is the name of this song?", FR ? "Quel est le titre de cette chanson?" : "What is the name of this song?"], ["Keevy", "Soph"], ["Signed in as Kev", "Signed in as Soph"]]) if (n.data.includes(a)) n.data = n.data.replace(a, b); if (n.data === "Kev") n.data = "Soph"; } };
    window.__words = words;
    window.__draw = (t) => {
      const k = L.start === "cut" ? 1 : out(clamp(t / 0.65)), q = L.end === "cut" ? 1 : clamp((secs - t) / 0.35);
      e.style.opacity = Math.min(1, k * 1.6) * q; e.style.transform = `perspective(1800px) translateY(${(1 - k) * 300 + (1 - q) * 60}px) scale(1.06) rotateY(${L.tilt * (0.75 + 0.25 * Math.cos(t * 0.7))}deg) rotateZ(${L.tilt * 0.1}deg)`;
      if (L.camera) { const s = 1.5 - 0.5 * out(clamp((t - 0.3) / 1)); e.querySelector(".aim").style.transform = `scale(${s}) rotate(${(s - 1) * 14}deg)`; e.querySelector(".frame").style.stroke = t > 1.25 ? "#8dffb0" : "#ffe7ad"; e.querySelector(".found").style.opacity = clamp((t - 1.3) / 0.2); }
      for (const [i, [from, text]] of (L.type ?? []).entries()) if (t >= from) { const fields = [...(doc()?.querySelectorAll(L.account ? "dialog input:not([hidden])" : "input") ?? [])], field = L.account ? fields[i] : fields.at(-1), n = Math.min(text.length, Math.ceil((t - from) * (text.length > 10 ? 26 : 12))); if (field && field.value !== text.slice(0, n)) put(field, text.slice(0, n)); }
      tap.style.opacity = 0;
      for (const [when, label] of L.taps ?? []) { const u = t - when, b = button(label); if (u > -0.2 && u < 0.55) { if (b && !tap.dataset.x) { const r = b.getBoundingClientRect(); tap.dataset.x = 1; tap.style.left = 12 + r.x + r.width * 0.6 + "px"; tap.style.top = 12 + r.y + r.height / 2 + "px"; } tap.style.opacity = u < 0 ? 1 + u / 0.2 : 1 - u / 0.55; tap.style.transform = `scale(${u < 0 ? 1.4 : 0.8 + u * 2.4})`; } if (u >= 0 && !done.has(when)) { done.add(when); if (!b) console.error("NO BUTTON", label); b?.click(); } }
      words();
    };
  }
  window.__hands = hands;
};
const TAG = FR ? [["COMPUTER", "ORDINATEUR", "Fait tourner la partie"], ["HDMI CABLE", "CÂBLE HDMI", "Image et son"], ["TELEVISION", "TÉLÉVISEUR", "Tout le monde regarde et écoute ici"]] : [["COMPUTER", "COMPUTER", "Runs the game"], ["HDMI CABLE", "HDMI CABLE", "Picture and sound"], ["TELEVISION", "TELEVISION", "Everybody watches and listens here"]];
/** Name, small line, from and to in seconds; build_setup.py wrote where each one belongs in every picture. */
const tags = () => { const way = JSON.parse(readFileSync(`${FILMED}/setup/tags.json`, "utf8")), k = LAYERS.setup.slow; return [[0.1, 2.3], [2.5, 4.5], [4.6, 6.7]].map(([a, b], i) => [TAG[i][1], TAG[i][2], a * k, b * k, way[TAG[i][0]]]); };
async function piece(name) {
  const L = LAYERS[name], secs = L.to - L.from, n = Math.round(secs * FPS), p = await open(); p.on("console", (m) => /NO BUTTON/.test(m.text()) && console.log(name, m.text()));
  await p.goto(B + "/preview/phone?bare&state=question"); await sleep(1500);
  await p.evaluate(async () => { const F = [...document.fonts].filter((f) => /cinzel|jakarta/i.test(f.family)); await Promise.all(F.map((f) => f.load().catch(() => {}))); });
  await p.evaluate((t) => { window.__tags = t; }, name === "setup" ? tags() : []); await p.evaluate(build, { L, B, QR, secs, FR, SAY });
  const inner = () => p.frames().slice(1);
  if (L.src) {
    await p.evaluate((src) => { document.querySelector("iframe").src = src; }, B + L.src);
    await p.waitForFunction(() => { const d = document.querySelector("iframe").contentDocument; return d?.querySelector("button") && d.fonts.status === "loaded"; }, null, { timeout: 20000, polling: 30 });
    if (L.account) { await sleep(2500); await p.evaluate((s) => __hands.button(s.signIn).click(), SAY); await sleep(900); await p.evaluate((s) => (__hands.button(s.create) ?? __hands.button(s.create2) ?? __hands.button("CREATE")).click(), SAY); await sleep(700); }
    if (L.settle) await sleep(L.settle);
    if (L.typed) await p.evaluate((x) => { const i = [...__hands.doc().querySelectorAll("input")].at(-1); __hands.put(i, x); }, L.typed);
  }
  for (const f of p.frames()) await f.evaluate(() => __C.take());
  const cdp = await p.context().newCDPSession(p); await cdp.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  const png = async () => Buffer.from((await cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true, clip: { x: 0, y: 0, width: 1920, height: 1080, scale: SCALE / Math.max(1, SCALE) } })).data, "base64");
  const ff = LOOK ? null : spawn(`${WORK}/tools/ffmpeg.exe`, ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", FPS, "-c:v", "png", "-i", "-", "-c:v", "qtrle", `${OUT}/${name}.mov`].map(String), { stdio: ["pipe", "inherit", "inherit"] });
  for (let i = 0; i < n; i++) {
    await p.evaluate((t) => __draw(t), i / FPS); for (const f of inner()) await f.evaluate((dt) => __C.step(dt), 1000 / FPS);
    if (L.src) await p.evaluate(() => __words()); await p.evaluate(() => __C.step(0.01));
    if (LOOK) { if (i === Math.floor(n * 0.45) || i === Math.floor(n * 0.85)) writeFileSync(`${FILMED}/look/L-${name}-${i}.png`, await png()); continue; }
    if (!ff.stdin.write(await png())) await new Promise((r) => ff.stdin.once("drain", r));
  }
  if (ff) { ff.stdin.end(); await new Promise((r) => ff.on("close", r)); }
  await p.b.close(); console.log(name, n, "pictures");
}
if (process.argv[1]?.endsWith("layers.mjs")) {
  const want = process.argv.slice(2).filter((a) => !a.startsWith("-")), names = want[0] === "all" ? Object.keys(LAYERS) : want;
  await Promise.all([1, 2, 3].map(async () => { while (names.length) { const name = names.shift(); try { await piece(name); } catch (e) { console.log("STOPPED", name, e.message.slice(0, 300)); process.exitCode = 1; } } })); process.exit();
}
