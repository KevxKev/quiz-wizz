// The real pictures shown on the computer, television and phones of the Blender shot: node screens.mjs
import { mkdirSync, writeFileSync } from "node:fs"; import { B, open, sleep } from "./rig.mjs"; import { FILMED as WORK } from "./timeline.mjs";
mkdirSync(`${WORK}/screens`, { recursive: true });
const tools = "[data-preview-tools],nextjs-portal,[class*=graphics],[class*=medallion]{opacity:0!important}";
await Promise.all([
  (async () => { const p = await open(); await p.goto(B + "/preview?arrival=menu"); await p.waitForSelector("[class*=world][data-scene=ready]", { timeout: 60000 }); await sleep(9000);
    await p.addStyleTag({ content: tools }); await p.evaluate(() => { const s = [...document.querySelectorAll("span")].find((s) => s.textContent === "PREVIEW"); if (s) { s.parentElement.style.display = "none"; s.parentElement.nextElementSibling.style.height = "100vh"; } }); await sleep(800);
    await p.screenshot({ path: `${WORK}/screens/tv.jpg`, quality: 94, type: "jpeg" }); await p.b.close(); })(),
  (async () => { const p = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); await p.goto(B + "/preview/phone?bare&state=join&room=KEU8D"); await sleep(5000); await p.screenshot({ path: `${WORK}/screens/phone.jpg`, quality: 94, type: "jpeg" }); await p.b.close(); })(),
]); process.exit();
