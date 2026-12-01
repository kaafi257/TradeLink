// Serves the normal app page for /?product=<id>, with that product's photo, name and
// description in the Open Graph tags. WhatsApp and Telegram read those tags to show the
// product photo as a card under the link. Any failure falls back to the plain page.
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export default async function handler(req, res) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const origin = `https://${host}`;
  let html = "";
  try {
    html = await (await fetch(`${origin}/index.html`)).text();
  } catch {
    res.statusCode = 302; res.setHeader("Location", "/index.html"); return res.end();
  }
  try {
    const id = new URL(req.url, origin).searchParams.get("product") || "";
    const base = process.env.VITE_SUPABASE_URL, key = process.env.VITE_SUPABASE_ANON_KEY;
    if (/^[0-9a-f-]{36}$/i.test(id) && base && key) {
      const r = await fetch(`${base}/rest/v1/public_products?id=eq.${id}&select=name,description,image_url&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(3000) });
      const p = (await r.json())?.[0];
      if (p && p.name) {
        const desc = esc((p.description || "Order this product on TradeLink.").slice(0, 160));
        const tags = [
          `<meta property="og:type" content="product" />`,
          `<meta property="og:site_name" content="TradeLink" />`,
          `<meta property="og:title" content="${esc(p.name)}" />`,
          `<meta property="og:description" content="${desc}" />`,
          `<meta property="og:url" content="${esc(`${origin}/?product=${id}`)}" />`,
          p.image_url ? `<meta property="og:image" content="${esc(p.image_url)}" />` : "",
          `<meta name="twitter:card" content="${p.image_url ? "summary_large_image" : "summary"}" />`,
        ].join("\n    ");
        html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(p.name)} | TradeLink</title>\n    ${tags}`);
      }
    }
  } catch { /* plain page */ }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
  res.statusCode = 200;
  res.end(html);
}
