import { useState } from "react";
import { useSiteSettings } from "../lib/siteSettings";
/** The official Ashawa Online logo (A mark, wordmark and tagline). Assets live in public/brand; the light variant is the same artwork recoloured for navy backgrounds. */
export function LogoMark({ size = 44, light = false }: { size?: number; light?: boolean }) {
  return <img className="brand-mark" src={`/brand/logo-mark${light ? "-light" : ""}.png?v=ash1`} height={size} width={Math.round(size * 1.52)} alt="Ashawa Online" decoding="async" />;
}

export function Brand({ light = false }: { light?: boolean }) {
  const v = light ? "-light" : "";
  const { settings, loaded } = useSiteSettings();
  // Until the settings arrive, use the logo remembered from the last visit so the header is never empty or swapped a second later.
  const remembered = (() => { try { return localStorage.getItem("sl-logo-url") || undefined; } catch { return undefined; } })();
  if (loaded && !light) { try { if (settings.brand.logo) localStorage.setItem("sl-logo-url", settings.brand.logo); else localStorage.removeItem("sl-logo-url"); } catch { /* optional */ } }
  const custom = !light ? (loaded ? settings.brand.logo : remembered) : undefined;
  if (custom) return <CustomLogo src={custom} />;
  return (
    <div className={`brand ${light ? "brand-light" : ""}`}>
      <img className="brand-full" src={`/brand/logo-full${v}.png?v=ash1`} width="240" height="43" alt="Ashawa Online — Wholesale and retail in one place" decoding="async" />
      <img className="brand-mark brand-mark-only" src={`/brand/logo-mark${v}.png?v=ash1`} width="58" height="38" alt="" aria-hidden="true" decoding="async" />
    </div>
  );
}

/** An uploaded logo. Pictures with a lot of empty space above and below (wider than 3.5:1 is already tight) are trimmed to the artwork so the header isn't tall for no reason. */
function CustomLogo({ src }: { src: string }) {
  // Remember the shape from the last visit so the header keeps the right height while the picture downloads (no blank gap on refresh).
  const [padded, setPadded] = useState(() => { try { return localStorage.getItem("sl-logo-padded") === "1"; } catch { return false; } });
  return (
    <div className="brand">
      <img className="brand-full brand-custom" src={src} alt="Ashawa Online" decoding="async"
        onLoad={e => { const i = e.currentTarget; if (!i.naturalWidth) return; const p = i.naturalWidth / i.naturalHeight < 3.5; setPadded(p); try { localStorage.setItem("sl-logo-padded", p ? "1" : "0"); } catch { /* optional */ } }}
        fetchPriority="high"
        style={padded ? { objectFit: "cover", objectPosition: "50% 46%", aspectRatio: "2172 / 404" } : { objectFit: "contain" }} />
    </div>
  );
}
