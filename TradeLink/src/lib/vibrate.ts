import { useEffect, useRef } from "react";

/** Short double buzz. Works on Android phones while the app is open; silently does nothing where vibration is not supported. */
export function buzz() {
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* vibration is optional */ }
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
