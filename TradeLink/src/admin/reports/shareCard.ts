import { fileName } from "./exporters";

export type CardData = { title: string; period: string; stamp: string; words: { highlights: string; generated: string }; lang: string; kpis: { label: string; value: string; delta: string }[]; lines: string[] };

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = []; let line = "";
  for (const w of text.split(/\s+/)) { const t = line ? line + " " + w : w; if (ctx.measureText(t).width > max && line) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line);
  return out;
}

/** Draws the summary as a clean 1080-wide picture that is easy to send on WhatsApp. */
export async function summaryImage(d: CardData): Promise<Blob> {
  const W = 1080, P = 56, font = "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = `500 30px ${font}`;
  const wrapped = d.lines.map(l => wrap(probe, l, W - P * 2 - 40));
  const bodyH = wrapped.reduce((a, w) => a + w.length * 42 + 16, 0);
  const H = 250 + 210 + 70 + bodyH + 110;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d")!;
  x.fillStyle = "#f4f7fb"; x.fillRect(0, 0, W, H);
  const g = x.createLinearGradient(0, 0, W, 250); g.addColorStop(0, "#0b1f3a"); g.addColorStop(1, "#1479c2");
  x.fillStyle = g; x.fillRect(0, 0, W, 250);
  x.fillStyle = "#fff"; x.font = `800 46px ${font}`; x.fillText("Ashawa Online", P, 96);
  x.font = `600 30px ${font}`; x.fillStyle = "#cfe4f7"; x.fillText(d.title, P, 148);
  x.font = `500 26px ${font}`; x.fillText(d.period, P, 192);
  const cw = (W - P * 2 - 18 * (d.kpis.length - 1)) / d.kpis.length;
  d.kpis.forEach((k, i) => {
    const cx = P + i * (cw + 18), cy = 290;
    x.fillStyle = "#fff"; x.beginPath(); x.roundRect(cx, cy, cw, 170, 22); x.fill();
    x.fillStyle = "#586577"; x.font = `600 22px ${font}`; x.fillText(k.label, cx + 20, cy + 44);
    x.fillStyle = "#0b2a4a"; x.font = `800 ${k.value.length > 11 ? 27 : 32}px ${font}`; x.fillText(k.value, cx + 20, cy + 98);
    x.fillStyle = k.delta.startsWith("-") ? "#b42318" : "#0c7a4c"; x.font = `700 22px ${font}`; x.fillText(k.delta, cx + 20, cy + 142);
  });
  let y = 510;
  x.fillStyle = "#0b2a4a"; x.font = `800 32px ${font}`; x.fillText(d.words.highlights, P, y); y += 50;
  x.font = `500 30px ${font}`;
  wrapped.forEach(w => {
    x.fillStyle = "#1479c2"; x.beginPath(); x.arc(P + 8, y - 10, 7, 0, 7); x.fill();
    x.fillStyle = "#17283f"; w.forEach(l => { x.fillText(l, P + 36, y); y += 42; }); y += 16;
  });
  x.fillStyle = "#6b7a90"; x.font = `500 22px ${font}`; x.fillText(`${d.words.generated} ${d.stamp}`, P, H - 44);
  return await new Promise<Blob>((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error("Could not draw the picture."))), "image/png"));
}

/** On phones this opens the share sheet (WhatsApp and others); elsewhere it downloads the picture. */
export async function shareImage(d: CardData) {
  const blob = await summaryImage(d), name = fileName("summary", "png");
  const file = new File([blob], name, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (x: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: "Ashawa Online report" }); return; } catch (e) { if ((e as Error).name === "AbortError") return; } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function summaryPDF(d: CardData) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  doc.setFillColor(11, 31, 58); doc.rect(0, 0, 595, 96, "F");
  doc.setTextColor(255); doc.setFontSize(22); doc.text("Ashawa Online", 40, 44);
  doc.setFontSize(12); doc.text(`${d.title} · ${d.period}`, 40, 68);
  let y = 132; doc.setTextColor(11, 42, 74);
  d.kpis.forEach((k, i) => { const x = 40 + i * 134; doc.setFontSize(9); doc.setTextColor(88, 101, 119); doc.text(k.label.toUpperCase(), x, y); doc.setFontSize(14); doc.setTextColor(11, 42, 74); doc.text(k.value, x, y + 20); doc.setFontSize(9); doc.setTextColor(k.delta.startsWith("-") ? 180 : 12, k.delta.startsWith("-") ? 35 : 122, k.delta.startsWith("-") ? 24 : 76); doc.text(k.delta, x, y + 36); });
  y += 76; doc.setFontSize(14); doc.setTextColor(11, 42, 74); doc.text(d.words.highlights, 40, y); y += 22; doc.setFontSize(11); doc.setTextColor(23, 40, 63);
  d.lines.forEach(l => { const parts = doc.splitTextToSize("•  " + l, 515) as string[]; parts.forEach(p => { doc.text(p, 40, y); y += 17; }); y += 6; });
  doc.setFontSize(8); doc.setTextColor(107, 122, 144); doc.text(`${d.words.generated} ${d.stamp}`, 40, 810);
  doc.save(fileName("summary", "pdf"));
}
