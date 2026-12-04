/** Tiny QR code generator (byte mode, error correction M, versions 1 to 3, up to 42 characters). No dependency, runs offline.
 *  Used for the supplier pickup card: the driver scans it, so keep the text short. */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
(() => { let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

/** Reed-Solomon remainder of `data` for `n` error-correction codewords. */
function rs(data: number[], n: number): number[] {
  let g = [1];
  for (let i = 0; i < n; i++) { const next = new Array(g.length + 1).fill(0); g.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= mul(c, EXP[i]); }); g = next; }
  const out = new Array(n).fill(0);
  for (const d of data) {
    const f = d ^ out[0];
    out.shift(); out.push(0);
    if (f) for (let j = 0; j < n; j++) out[j] ^= mul(g[j + 1], f);
  }
  return out;
}

// version -> [data codewords, error-correction codewords] at level M (one block each)
const VER: Record<number, [number, number]> = { 1: [16, 10], 2: [28, 16], 3: [44, 26] };
const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r * c) % 3) + ((r + c) % 2)) % 2 === 0,
];

function formatBits(mask: number): number {
  const G = 0b10100110111, len = (v: number) => 32 - Math.clz32(v);
  const data = mask; // level M = 00
  let d = data << 10;
  while (len(d) - len(G) >= 0) d ^= G << (len(d) - len(G));
  return ((data << 10) | d) ^ 0x5412;
}

export function qrMatrix(text: string): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(text));
  let ver = 0;
  for (const v of [1, 2, 3]) if (bytes.length + 2 <= VER[v][0]) { ver = v; break; }
  if (!ver) throw new Error("QR text too long");
  const [dataCw, ecCw] = VER[ver];
  const bits: number[] = [];
  const put = (val: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach(b => put(b, 8));
  for (let i = 0; i < 4 && bits.length < dataCw * 8; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const cw: number[] = [];
  for (let i = 0; i < bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let p = 0; cw.length < dataCw; p++) cw.push(p % 2 ? 0x11 : 0xec);
  const all = cw.concat(rs(cw, ecCw));

  const size = 17 + 4 * ver;
  const base: (boolean | null)[][] = Array.from({ length: size }, () => new Array(size).fill(null));
  const finder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const rr = r0 + r, cc = c0 + c;
      if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
      base[rr][cc] = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6)) || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
    }
  };
  finder(0, 0); finder(size - 7, 0); finder(0, size - 7);
  for (let i = 8; i < size - 8; i++) { base[6][i] = i % 2 === 0; base[i][6] = i % 2 === 0; }
  if (ver >= 2) for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) base[size - 7 + r][size - 7 + c] = Math.max(Math.abs(r), Math.abs(c)) !== 1;
  // reserve the format-information cells
  for (let i = 0; i < 15; i++) {
    base[i < 6 ? i : i < 8 ? i + 1 : size - 15 + i][8] = false;
    base[8][i < 8 ? size - i - 1 : i < 9 ? 15 - i : 15 - i - 1] = false;
  }
  base[size - 8][8] = true;

  const build = (mask: number) => {
    const m = base.map(r => r.slice());
    let inc = -1, row = size - 1, bit = 7, idx = 0;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (;;) {
        for (let c = 0; c < 2; c++) {
          if (m[row][col - c] === null) {
            let dark = idx < all.length ? ((all[idx] >>> bit) & 1) === 1 : false;
            if (MASKS[mask](row, col - c)) dark = !dark;
            m[row][col - c] = dark;
            if (--bit === -1) { idx++; bit = 7; }
          }
        }
        row += inc;
        if (row < 0 || row >= size) { row -= inc; inc = -inc; break; }
      }
    }
    const f = formatBits(mask);
    for (let i = 0; i < 15; i++) {
      const v = ((f >> i) & 1) === 1;
      m[i < 6 ? i : i < 8 ? i + 1 : size - 15 + i][8] = v;
      m[8][i < 8 ? size - i - 1 : i < 9 ? 15 - i : 15 - i - 1] = v;
    }
    return m as boolean[][];
  };

  const penalty = (m: boolean[][]) => {
    let p = 0;
    for (let a = 0; a < size; a++) for (const horiz of [true, false]) {
      let run = 1;
      for (let b = 1; b < size; b++) {
        const cur = horiz ? m[a][b] : m[b][a], prev = horiz ? m[a][b - 1] : m[b - 1][a];
        if (cur === prev) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;
      }
    }
    for (let r = 0; r < size - 1; r++) for (let c = 0; c < size - 1; c++) if (m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) p += 3;
    const pat = [true, false, true, true, true, false, true, false, false, false, false], rev = pat.slice().reverse();
    for (let a = 0; a < size; a++) for (let b = 0; b <= size - 11; b++) for (const horiz of [true, false]) {
      const at = (k: number) => (horiz ? m[a][b + k] : m[b + k][a]);
      if (pat.every((v, k) => at(k) === v) || rev.every((v, k) => at(k) === v)) p += 40;
    }
    let dark = 0; m.forEach(r => r.forEach(v => { if (v) dark++; }));
    p += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
    return p;
  };

  let best = build(0), bestP = penalty(best);
  for (let k = 1; k < 8; k++) { const m = build(k), s = penalty(m); if (s < bestP) { best = m; bestP = s; } }
  return best;
}

/** SVG path for the dark squares, one unit per module. */
export function qrPath(text: string): { d: string; size: number } {
  const m = qrMatrix(text);
  let d = "";
  m.forEach((row, r) => row.forEach((v, c) => { if (v) d += `M${c} ${r}h1v1h-1z`; }));
  return { d, size: m.length };
}
