import { toHsl, fromHsl } from "./colourTools";

/** Loads a picture (a web address or a chosen file) into pixels. Rejects when the browser will not let the page read them. */
export function loadPixels(src: string, size = 96): Promise<Uint8ClampedArray> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const k = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight, 1));
        const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        const x = c.getContext("2d", { willReadFrequently: true });
        if (!x) return reject(new Error("canvas"));
        x.drawImage(img, 0, 0, w, h);
        resolve(x.getImageData(0, 0, w, h).data);
      } catch (e) { reject(e); }
    };
    img.onerror = () => reject(new Error("image"));
    img.src = src;
  });
}

const hex = (r: number, g: number, b: number) => "#" + [r, g, b].map(n => Math.round(n).toString(16).padStart(2, "0")).join("").toUpperCase();

/**
 * The main colours of a logo, most important first (up to `max`). White, transparent and grey pixels are ignored,
 * so a navy and blue logo on white gives navy and blue. A black or grey logo gives its darkest tones instead.
 */
export function dominantColours(px: Uint8ClampedArray, max = 5): string[] {
  type B = { n: number; r: number; g: number; b: number };
  const make = (accept: (s: number, l: number) => boolean) => {
    const m = new Map<number, B>();
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 140) continue;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const hsl = toHsl(hex(r, g, b));
      if (!accept(hsl.s, hsl.l)) continue;
      const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const e = m.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
      e.n++; e.r += r; e.g += g; e.b += b; m.set(k, e);
    }
    return [...m.values()];
  };
  let found = make((s, l) => s >= 0.18 && l > 0.08 && l < 0.92);
  if (found.length === 0) found = make((_s, l) => l < 0.8);
  const scored = found.map(e => {
    const c = hex(e.r / e.n, e.g / e.n, e.b / e.n), { s } = toHsl(c);
    return { c, score: e.n * (0.4 + s) };
  }).sort((a, b) => b.score - a.score);
  const out: string[] = [];
  for (const { c } of scored) {
    const a = toHsl(c);
    const clash = out.some(o => { const b = toHsl(o); const dh = Math.min(Math.abs(a.h - b.h), 360 - Math.abs(a.h - b.h)); return dh < 22 && Math.abs(a.l - b.l) < 0.14; });
    if (!clash) out.push(c);
    if (out.length >= max) break;
  }
  return out.map(c => { const h = toHsl(c); return fromHsl({ h: h.h, s: h.s, l: h.l }); });
}
