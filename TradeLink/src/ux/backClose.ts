import { useEffect, useRef } from "react";

let ignore = 0;

/** Makes the phone's Back button (and swipe-back) close a popup or panel instead of leaving the page. */
export function useBackClose(on: boolean, close: () => void) {
  const fn = useRef(close); fn.current = close;
  useEffect(() => {
    if (!on) return;
    const mark = { ux: Math.random().toString(36).slice(2) };
    history.pushState({ ...(history.state ?? {}), uxBack: mark.ux }, "");
    let done = false;
    const pop = () => {
      if (ignore > 0) { ignore--; return; }
      if (done) return; done = true; fn.current();
    };
    window.addEventListener("popstate", pop);
    return () => {
      window.removeEventListener("popstate", pop);
      // closed some other way (button, swipe, Escape): remove the extra history entry we added
      if (!done && history.state?.uxBack === mark.ux) { ignore++; history.back(); }
    };
  }, [on]);
}
