export type Fix = { lat: number; lng: number; accuracy: number };

/** Asks the phone for its GPS position once, with plain-language errors. */
export function getFix(timeoutMs = 20000): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("This device cannot share its location.")); return; }
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }),
      e => reject(new Error(e.code === 1 ? "Location is off. Turn on GPS and allow location for this site, then try again." : e.code === 3 ? "Finding your location took too long. Go near a window or outside and try again." : "Could not get your location. Please try again.")),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 });
  });
}

/** Straight-line distance in kilometres. */
export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const r = 6371, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat), dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

/**
 * Waits for an accurate GPS position without making the person wait for the last metre.
 * Phones first report a rough position and refine it over a few seconds, so every improvement is reported through
 * onFix straight away (the map can show it at once), and the wait ends as soon as the reading is good enough:
 * within targetM, or within 50 m once it has stopped improving, or the best found when the time is up.
 */
export function getBestFix(opts: { targetM?: number; maxMs?: number; onProgress?: (accuracyM: number) => void; onFix?: (f: Fix) => void; handle?: { stop?: () => void } } = {}): Promise<Fix> {
  const { targetM = 25, maxMs = 20000, onProgress, onFix, handle } = opts;
  const denied = new Error("Location is blocked for this site. Tap the lock icon next to the address, allow Location, then try again.");
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("This device cannot share its location.")); return; }
    let best: Fix | null = null, done = false, lastGain = Date.now();
    const t0 = Date.now();
    const finish = (f: Fix | null, err?: Error) => {
      if (done) return; done = true; navigator.geolocation.clearWatch(id); window.clearTimeout(timer); window.clearInterval(tick);
      if (f) resolve(f); else reject(err ?? new Error("Could not get your location. Please try again."));
    };
    const take = (p: GeolocationPosition) => {
      if (done) return;
      const f = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) };
      if (!best || f.accuracy < best.accuracy - 1) { best = f; lastGain = Date.now(); onFix?.(f); }
      onProgress?.(best.accuracy);
      if (best.accuracy <= targetM) finish(best);
    };
    // A quick first reading (network or the phone's last position) so the map can open straight away.
    navigator.geolocation.getCurrentPosition(take, e => { if (e.code === 1) finish(best, denied); }, { enableHighAccuracy: false, maximumAge: 600000, timeout: 8000 });
    const id = navigator.geolocation.watchPosition(
      take,
      // Only a refusal ends the wait. A passing "no signal yet" is normal indoors: keep listening until the time is up.
      e => { if (e.code === 1) finish(best, denied); },
      { enableHighAccuracy: true, timeout: maxMs, maximumAge: 0 });
    // Good enough and no longer improving: stop waiting.
    const tick = window.setInterval(() => {
      if (!best) return;
      const idle = Date.now() - lastGain, age = Date.now() - t0;
      if ((best.accuracy <= 50 && idle > 2500) || (best.accuracy <= 100 && idle > 5000 && age > 6000)) finish(best);
    }, 500);
    const timer = window.setTimeout(() => finish(best, new Error("Finding your location took too long. Go outside or near a window and try again.")), maxMs);
    if (handle) handle.stop = () => finish(best);
  });
}
