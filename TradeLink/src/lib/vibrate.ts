import { useEffect, useRef } from "react";

let ctx: AudioContext | null = null;
/** Browsers only allow vibration and sound after the person has tapped the page once. This listener notes that first tap. */
let tapped = false;
if (typeof window !== "undefined") {
  const unlock = () => {
    tapped = true;
    try { const A = window.AudioContext; if (A && !ctx) ctx = new A(); void ctx?.resume(); } catch { /* sound is optional */ }
    window.removeEventListener("pointerdown", unlock, true); window.removeEventListener("keydown", unlock, true);
  };
  window.addEventListener("pointerdown", unlock, true); window.addEventListener("keydown", unlock, true);
}

/** Double buzz plus a short soft tone (the tone covers phones that cannot vibrate, like iPhones). Quiet until the first tap on the page. */
export function buzz() {
  if (!tapped) return;
  try { navigator.vibrate?.([250, 120, 250]); } catch { /* vibration is optional */ }
  try {
    if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; g.gain.value = 0.06; o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.18);
  } catch { /* sound is optional */ }
}

/** Buzzes when `count` goes up. Increases in the first few seconds are the first data load, not news, so they stay quiet. */
export function useBuzzOnIncrease(count: number) {
  const prev = useRef(count);
  const born = useRef(Date.now());
  useEffect(() => {
    if (count > prev.current && Date.now() - born.current > 4000) buzz();
    prev.current = count;
  }, [count]);
}
