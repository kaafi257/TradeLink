import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import "./wideFrame.css";

/** Every phone already opens the shop as a 500 px screen (see index.html). On wider screens (desktop, large tablets) the homepage
 *  is shown inside a 500 px frame, so it looks exactly like it does on a phone. Other pages keep their normal layout:
 *  leaving the homepage inside the frame opens the page full size. */
const NAME = "suqlink-phone";
const wide = () => typeof window !== "undefined" && window.innerWidth > 520 && window.name !== NAME;

export default function WideFrame({ children }: { children: ReactNode }) {
  const [isWide, setIsWide] = useState(wide);
  useEffect(() => {
    const on = () => setIsWide(wide());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  if (!isWide) return <>{children}</>;
  return (
    <div className="wf-stage">
      <iframe className="wf-phone" name={NAME} title="SuqLink" src="/" allow="geolocation; clipboard-write" />
    </div>
  );
}

/** Mounted once in App: inside the phone frame, any page other than the homepage replaces the whole browser tab. */
export function FrameEscape() {
  const { pathname, search, hash } = useLocation();
  useEffect(() => {
    if (window.name === NAME && pathname !== "/" && window.top) window.top.location.assign(pathname + search + hash);
  }, [pathname, search, hash]);
  return null;
}
