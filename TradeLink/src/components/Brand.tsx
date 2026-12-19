import { useSiteSettings } from "../lib/siteSettings";
/** The official Ashawa Online logo (A mark, wordmark and tagline). Assets live in public/brand; the light variant is the same artwork recoloured for navy backgrounds. */
export function LogoMark({ size = 44, light = false }: { size?: number; light?: boolean }) {
  return <img className="brand-mark" src={`/brand/logo-mark${light ? "-light" : ""}.png?v=ash2`} height={size} width={Math.round(size * 1.52)} alt="Ashawa Online" decoding="async" />;
}

export function Brand({ light = false }: { light?: boolean }) {
  const v = light ? "-light" : "";
  const { settings } = useSiteSettings();
  const custom = !light ? settings.brand.logo : undefined;
  if (custom) return <div className="brand"><img className="brand-full brand-custom" src={custom} height="45" alt="Ashawa Online" decoding="async" style={{ height: 45, width: "auto", maxWidth: 200, objectFit: "contain" }} /></div>;
  return (
    <div className={`brand ${light ? "brand-light" : ""}`}>
      <img className="brand-full" src={`/brand/logo-full${v}.png?v=ash2`} width="240" height="43" alt="Ashawa Online — Wholesale and retail in one place" decoding="async" />
      <img className="brand-mark brand-mark-only" src={`/brand/logo-mark${v}.png?v=ash2`} width="58" height="38" alt="" aria-hidden="true" decoding="async" />
    </div>
  );
}
