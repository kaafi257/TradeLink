import { useEffect, useState } from "react";
import { Brand } from "../../components/Brand";

/** Shown over the page while the catalogue loads: logo, tagline and a small progress bar. Fades out when ready (and never stays longer than 6 seconds). */
export function Splash({ show }: { show: boolean }) {
  const [gone, setGone] = useState(false);
  const [fade, setFade] = useState(false);
  useEffect(() => {
    if (!show) { setFade(true); return; }
    const t = window.setTimeout(() => setFade(true), 6000);
    return () => window.clearTimeout(t);
  }, [show]);
  useEffect(() => { if (!fade) return; const t = window.setTimeout(() => setGone(true), 450); return () => window.clearTimeout(t); }, [fade]);
  if (gone) return null;
  return (
    <div className={`tl-splash${fade ? " out" : ""}`} role="status" aria-label="Loading Ashawa Online">
      <div className="tl-splash-in">
        <Brand />
        <p>Wholesale and retail, one marketplace</p>
        <span className="tl-splash-bar" aria-hidden="true"><i /></span>
      </div>
    </div>
  );
}
