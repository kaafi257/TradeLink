import { useEffect, useState } from "react";
import { Download, PlusSquare, Share, X } from "lucide-react";
import { useInstall } from "../lib/install";
import "./install-prompt.css";

const KEY = "tl-install-until";
const DAYS = 14;
const hidden = () => { try { return Number(localStorage.getItem(KEY) || 0) > Date.now(); } catch { return false; } };
const hide = () => { try { localStorage.setItem(KEY, String(Date.now() + DAYS * 864e5)); } catch { /* optional */ } };

/** A small card on phones that offers to install Ashawa Online. Android and Chrome get an Install button; iPhone gets the two taps. */
export function InstallPrompt() {
  const app = useInstall();
  const [open, setOpen] = useState(false);
  const phone = typeof window !== "undefined" && window.matchMedia("(max-width: 820px)").matches;
  const can = phone && !app.installed && (app.canInstall || app.isIos);
  useEffect(() => {
    if (!can || hidden()) return;
    const t = window.setTimeout(() => { hide(); setOpen(true); }, 6000); // counts as shown, so a refresh never brings it back
    return () => window.clearTimeout(t);
  }, [can]);
  useEffect(() => { if (app.installed) setOpen(false); }, [app.installed]);
  if (!open || !can) return null;
  const close = () => { hide(); setOpen(false); };
  return (
    <aside className="tl-inst" role="dialog" aria-label="Install Ashawa Online">
      <div className="tl-inst-top">
        <span className="tl-inst-ic"><img src="/brand/logo-mark.png?v=ash1" alt="" width={34} height={29} /></span>
        <div><b>Install Ashawa Online</b><small>{app.canInstall ? "Faster ordering, one tap from your home screen" : "Tap Share, then Add to Home Screen"}</small></div>
        <button type="button" className="tl-inst-x" aria-label="Close" onClick={close}><X size={18} /></button>
      </div>
      {app.canInstall
        ? <div className="tl-inst-act"><button type="button" className="tl-inst-no" onClick={close}>Not now</button><button type="button" className="tl-inst-go" onClick={() => { void app.install().then(() => { hide(); setOpen(false); }); }}><Download size={18} /> Install</button></div>
        : <div className="tl-inst-ios"><Share size={20} /> Share <span aria-hidden="true">→</span> <PlusSquare size={20} /> Add to Home Screen</div>}
    </aside>
  );
}
