import { useEffect, useRef } from "react";

/** While `active`, the browser's Back button does not leave the page but asks first. */
export function useBackGuard(active: boolean, onBack: () => void) {
  const ask = useRef(onBack);
  useEffect(() => { ask.current = onBack; });
  useEffect(() => {
    if (!active) return;
    const stay = () => { if (!window.history.state?.stays) window.history.pushState({ ...window.history.state, stays: true }, ""); };
    stay();
    const onPop = () => {
      if (window.history.state?.stays) return;
      stay();
      ask.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [active]);
}
