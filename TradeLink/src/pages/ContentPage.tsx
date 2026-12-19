import { Fragment, useEffect, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { Brand } from "../components/Brand";
import { PAGE_SLUGS, useSiteSettings } from "../lib/siteSettings";

/** Turns plain text into paragraphs, "## " headings and "- " lists. Everything is rendered as text, never as HTML. */
function Body({ text }: { text: string }) {
  const out: ReactNode[] = [];
  text.split(/\n{2,}/).forEach((block, i) => {
    const lines = block.split("\n").filter(l => l.trim());
    if (!lines.length) return;
    if (lines.every(l => l.startsWith("- "))) out.push(<ul key={i}>{lines.map((l, j) => <li key={j}>{l.slice(2)}</li>)}</ul>);
    else lines.forEach((l, j) => out.push(l.startsWith("## ") ? <h2 key={`${i}-${j}`}>{l.slice(3)}</h2> : <p key={`${i}-${j}`}>{l}</p>));
  });
  return <Fragment>{out}</Fragment>;
}

export default function ContentPage() {
  const { slug = "" } = useParams();
  const { settings, loaded } = useSiteSettings();
  const doc = PAGE_SLUGS.some(p => p.slug === slug) ? settings.pages[slug] : undefined;
  const faq = slug === "faq" ? (settings.faq.items ?? []).filter(i => i.q.trim() && i.a.trim()) : [];
  const ok = (!!doc?.published && !!doc.body?.trim()) || faq.length > 0;
  const title = doc?.title || PAGE_SLUGS.find(p => p.slug === slug)?.label || "Page";
  useEffect(() => { if (ok) document.title = `${title} · Ashawa Online`; }, [ok, title]);
  return (
    <div style={{ minHeight: "100vh", background: "#faf9ef" }}>
      <header style={{ background: "#ffffff", borderBottom: "1px solid #e6eee9" }}><div style={{ maxWidth: 820, margin: "0 auto", padding: "14px 20px", display: "flex", justifyContent: "space-between", alignItems: "center" }}><Link to="/" aria-label="Ashawa Online home"><Brand /></Link><Link to="/" style={{ fontWeight: 600, color: "#0c1517" }}>Back to shop</Link></div></header>
      <main style={{ maxWidth: 820, margin: "0 auto", padding: "32px 20px 64px" }}>
        {!loaded ? <p>Loading…</p> : !ok ? (<><h1>Page not found</h1><p>This page is not available.</p></>) : (
          <article className="cp" style={{ background: "#ffffff", border: "1px solid #e6eee9", borderRadius: 16, padding: "28px 26px", lineHeight: 1.65, color: "#0c1416" }}>
            <h1 style={{ marginTop: 0, color: "#0c1517" }}>{title}</h1>
            {doc?.published && doc.body?.trim() && <Body text={doc.body} />}
            {faq.length > 0 && <div className="cp-faq">{faq.map((i, n) => <details key={n} style={{ borderTop: "1px solid #e6eee9", padding: "10px 0" }}><summary style={{ cursor: "pointer", fontWeight: 700, minHeight: 44, display: "flex", alignItems: "center" }}>{i.q}</summary><p style={{ margin: "4px 0 8px", whiteSpace: "pre-line" }}>{i.a}</p></details>)}</div>}
          </article>)}
      </main>
    </div>
  );
}
