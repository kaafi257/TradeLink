import { sortSizes } from "../lib/options";
import "./variantChips.css";

type Opts = { sizes?: string[]; colors?: { label: string; hex: string }[] } | null | undefined;

/** The sizes and colours of a product, written out in plain words: "Sizes  S M L" and "Colours  ● Black ● Red". Shows nothing when the product has none. */
export default function VariantChips({ options, className = "" }: { options: Opts; className?: string }) {
  const sizes = sortSizes(options?.sizes ?? []), colors = options?.colors ?? [];
  if (!sizes.length && !colors.length) return null;
  return (
    <span className={`vch ${className}`}>
      {sizes.length > 0 && (
        <span className="vch-row"><span className="vch-k">Sizes</span>{sizes.map(s => <span key={s} className="vch-s">{s}</span>)}</span>
      )}
      {colors.length > 0 && (
        <span className="vch-row"><span className="vch-k">Colours</span>{colors.map(c => <span key={c.label} className="vch-c"><i style={{ background: /^#[0-9a-fA-F]{6}$/.test(c.hex) ? c.hex : "#111111" }} aria-hidden="true" />{c.label}</span>)}</span>
      )}
    </span>
  );
}
