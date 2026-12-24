// Finds out what draws this page. The first question to a graphics card wakes up a whole part of
// the browser and can take a second; asked from a worker, the page does not stand still meanwhile.

const ASK = `const gl = new OffscreenCanvas(1, 1).getContext("webgl2");
const info = gl && gl.getExtension("WEBGL_debug_renderer_info");
postMessage(gl ? { card: info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "" } : null);`;
/** Without an answer the world simply tries. */
const PATIENCE_MS = 4000;

/** `null`: no 3D here. */
export type Card = { card: string } | null;

let asked: Promise<Card> | null = null;
let tell: (card: Card) => void = () => {};
/** The browser's own answer, also when it came after our patience had ended. */
const answer = new Promise<Card>((resolve) => { tell = resolve; });
export const lateAnswer = () => answer;

export function askGraphicsCard(): Promise<Card> {
  return asked ??= new Promise<Card>((resolve) => {
    if (typeof WebGL2RenderingContext === "undefined") { resolve(null); return; }
    const unknown = () => resolve({ card: "" });
    if (typeof OffscreenCanvas === "undefined" || typeof Worker === "undefined") { unknown(); return; }
    try {
      const url = URL.createObjectURL(new Blob([ASK], { type: "text/javascript" })), worker = new Worker(url);
      const timer = window.setTimeout(unknown, PATIENCE_MS);
      const done = (card: Card) => { window.clearTimeout(timer); resolve(card); tell(card); worker.terminate(); URL.revokeObjectURL(url); };
      // A worker without WebGL says nothing about the page itself.
      worker.onmessage = ({ data }: MessageEvent<Card>) => done(data ?? { card: "" });
      worker.onerror = () => done({ card: "" });
    } catch { unknown(); }
  });
}
