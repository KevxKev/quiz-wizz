import { useLayoutEffect, type RefObject } from "react";

/** When this screen is taken away, a picture of it stays for a moment and fades, so that nothing
    vanishes from one frame to the next. The video is left out: it must never start twice. */
export function useFarewell(screen: RefObject<HTMLElement | null>, seconds = 0.6) {
  useLayoutEffect(() => {
    const node = screen.current, home = node?.parentElement;
    if (!node || !home) return;
    const shown = performance.now();
    return () => {
      if (performance.now() - shown < 400 || !home.isConnected || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const copy = node.cloneNode(true) as HTMLElement;
      copy.querySelectorAll("iframe, button, [data-video]").forEach((el) => el.remove());
      copy.setAttribute("aria-hidden", "true");
      copy.inert = true;
      copy.removeAttribute("id");
      home.appendChild(copy);
      const fade = copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: seconds * 1000, easing: "ease", fill: "forwards" });
      window.setTimeout(() => { fade.cancel(); copy.remove(); }, seconds * 1000);
    };
  }, [screen, seconds]);
}
