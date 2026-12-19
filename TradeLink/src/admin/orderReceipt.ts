import { photoUrl, requireSupabase } from "../lib/supabase";

export type ReceiptPayment = { order_number: string; customer_name: string; phone: string; method: string; amount: number; reference: string; verified_at: string | null; collected_at: string | null; submitted_at: string | null; created_at: string };
type Line = { product_name: string; quantity: number; unit: string; unit_price: number; line_total: number; products: { image_url: string | null; package_size: string | null } | null };

const METHOD: Record<string, string> = { bank_transfer: "Bank transfer", telebirr: "Telebirr", ebirr: "eBirr", cod: "Cash on delivery" };
const etb = (n: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(n) || 0)} ETB`;

/** Small JPEG of a product photo for the PDF. Returns null if the picture cannot be read. */
async function thumb(value: string | null | undefined): Promise<string | null> {
  const url = photoUrl(value);
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob());
    const s = 96, c = document.createElement("canvas");
    c.width = s; c.height = s;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, s, s);
    const k = Math.min(s / bmp.width, s / bmp.height);
    ctx.drawImage(bmp, (s - bmp.width * k) / 2, (s - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
    bmp.close();
    return c.toDataURL("image/jpeg", 0.8);
  } catch { return null; }
}

/** Builds and downloads the order receipt (PDF) for a verified payment: customer, payment, and every product with its picture. */
export async function downloadOrderReceipt(p: ReceiptPayment): Promise<void> {
  const sb = requireSupabase();
  const { data: o } = await sb.from("orders").select("id").eq("order_number", p.order_number).maybeSingle();
  let lines: Line[] = [];
  if (o?.id) {
    const { data } = await sb.from("order_items").select("product_name, quantity, unit, unit_price, line_total, products(image_url, package_size)").eq("order_id", o.id).order("product_name");
    lines = (data ?? []) as unknown as Line[];
  }
  const pics = await Promise.all(lines.map(l => thumb(l.products?.image_url)));
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  doc.setFillColor(11, 42, 74); doc.rect(0, 0, W, 78, "F");
  doc.setTextColor(255); doc.setFontSize(20); doc.setFont("helvetica", "bold"); doc.text("Ashawa Online", 40, 38);
  doc.setFontSize(10); doc.setFont("helvetica", "normal"); doc.text("Order receipt", 40, 56);
  doc.setFontSize(10); doc.text(`Receipt ${p.reference}`, W - 40, 38, { align: "right" });
  const when = p.verified_at ?? p.collected_at ?? p.submitted_at ?? p.created_at;
  doc.text(new Date(when).toLocaleString(), W - 40, 56, { align: "right" });

  doc.setTextColor(11, 42, 74); doc.setFontSize(11); doc.setFont("helvetica", "bold");
  doc.text(`Order ${p.order_number}`, 40, 112);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(60, 72, 96);
  doc.text(`Customer: ${p.customer_name}`, 40, 130);
  doc.text(`Phone: ${p.phone}`, 40, 145);
  doc.text(`Paid with: ${METHOD[p.method] ?? p.method}`, W / 2, 130);
  doc.setTextColor(18, 140, 90); doc.setFont("helvetica", "bold"); doc.text(`PAID  ${etb(p.amount)}`, W / 2, 145);

  autoTable(doc, {
    startY: 168, head: [["", "Product", "Quantity", "Price", "Total"]],
    body: lines.map(l => ["", [l.product_name, l.products?.package_size].filter(Boolean).join(" · "), `${l.quantity} ${l.unit}`, etb(l.unit_price), etb(l.line_total)]),
    foot: [["", "", "", "Paid", etb(p.amount)]],
    columnStyles: { 0: { cellWidth: 44, minCellHeight: 40 }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" } },
    styles: { fontSize: 9, cellPadding: 5, valign: "middle", textColor: [30, 41, 59] },
    headStyles: { fillColor: [11, 42, 74], textColor: 255 }, footStyles: { fillColor: [244, 247, 253], textColor: [11, 42, 74], fontStyle: "bold" },
    margin: { left: 40, right: 40 },
    didDrawCell: d => {
      if (d.section === "body" && d.column.index === 0) {
        const img = pics[d.row.index];
        if (img) doc.addImage(img, "JPEG", d.cell.x + 4, d.cell.y + 4, 32, 32);
      }
    },
  });
  doc.setFontSize(8); doc.setTextColor(120, 130, 150);
  doc.text("Thank you for shopping with Ashawa Online. Keep this receipt as proof of payment.", 40, doc.internal.pageSize.getHeight() - 30);
  doc.save(`Ashawa_receipt_${p.order_number}.pdf`);
}
