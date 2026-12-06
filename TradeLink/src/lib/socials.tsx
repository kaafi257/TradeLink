import { Linkedin } from "lucide-react";
import type { ReactNode } from "react";
import "./socials.css";

const TT = "M16.6 3c.3 2.4 1.7 3.9 4 4.1v3.1c-1.4.1-2.7-.3-4-1.1v6.2c0 3.6-2.5 5.9-5.6 5.9A5.6 5.6 0 0 1 5.5 15c0-3.3 2.8-5.9 6.3-5.5v3.2c-1.7-.4-3.2.8-3.2 2.4 0 1.4 1.1 2.5 2.4 2.5 1.5 0 2.5-1 2.5-2.7V3z";
const Tiktok = ({ size = 20 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={TT} fill="#25F4EE" transform="translate(1 0)" /><path d={TT} fill="#FE2C55" transform="translate(-1 0)" /><path d={TT} fill="#000" /></svg>;
const Fb = ({ size = 20 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 22v-8.2h2.8l.5-3.4h-3.3V8.2c0-1 .4-1.7 1.8-1.7h1.6V3.5c-.3 0-1.3-.1-2.4-.1-2.5 0-4.1 1.5-4.1 4.2v2.8H7.6v3.4h2.8V22z" /></svg>;
const Ig = ({ size = 20 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="url(#tl-ig)" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><defs><linearGradient id="tl-ig" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#FEDA75" /><stop offset=".3" stopColor="#FA7E1E" /><stop offset=".6" stopColor="#D62976" /><stop offset="1" stopColor="#4F5BD5" /></linearGradient></defs><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><path d="M17.5 6.5h.01" /></svg>;
const Yt = ({ size = 20 }: { size?: number }) => <svg width={size + 2} height={size + 2} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2C2 8.8 2 12 2 12s0 3.2.4 4.8a2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8c.4-1.6.4-4.8.4-4.8s0-3.2-.4-4.8zM10 15V9l5.2 3z" /></svg>;
const XLogo = ({ size = 20 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.8 3h3.1l-6.8 7.700L22 21h-6.2l-4.9-6.300L5.300 21H2.200l7.300-8.3L2 3h6.400l4.400 5.800L17.800 3zm-1.100 16.2h1.700L7.300 4.700H5.500l11.200 14.500z"/></svg>;

export type SocialKey = "facebook" | "instagram" | "tiktok" | "youtube" | "linkedin" | "x";
export const NETWORKS: { key: SocialKey; label: string; hosts: string[]; placeholder: string; icon: (size?: number) => ReactNode }[] = [
  { key: "facebook", label: "Facebook", hosts: ["facebook.com", "fb.com", "fb.me"], placeholder: "https://facebook.com/yourpage", icon: s => <Fb size={s} /> },
  { key: "instagram", label: "Instagram", hosts: ["instagram.com"], placeholder: "https://instagram.com/yourname", icon: s => <Ig size={s} /> },
  { key: "tiktok", label: "TikTok", hosts: ["tiktok.com"], placeholder: "https://tiktok.com/@yourname", icon: s => <Tiktok size={s} /> },
  { key: "youtube", label: "YouTube", hosts: ["youtube.com", "youtu.be"], placeholder: "https://youtube.com/@yourchannel", icon: s => <Yt size={s} /> },
  { key: "linkedin", label: "LinkedIn", hosts: ["linkedin.com"], placeholder: "https://linkedin.com/company/yourname", icon: s => <Linkedin size={s} /> },
  { key: "x", label: "X", hosts: ["x.com", "twitter.com"], placeholder: "https://x.com/yourname", icon: s => <XLogo size={s} /> },
];

/** Returns a clean https address for the network, "" when empty, or null when it is not a real link to that network. */
export function cleanSocial(key: SocialKey, raw: string): string | null {
  const v = raw.trim();
  if (!v) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    const n = NETWORKS.find(x => x.key === key);
    if (!n || !["http:", "https:"].includes(u.protocol) || !n.hosts.some(h => host === h || host.endsWith(`.${h}`))) return null;
    u.protocol = "https:";
    return u.toString().slice(0, 300);
  } catch { return null; }
}

/** Icons only (no text). A network without a link is not shown; nothing renders when none are set. */
export function SocialIcons({ socials }: { socials: Partial<Record<SocialKey, string>> | undefined }) {
  const list = NETWORKS.filter(n => (socials?.[n.key] ?? "").trim());
  if (!list.length) return null;
  return (
    <ul className="mk-social" aria-label="Social media">
      {list.map(n => <li key={n.key}><a className={`sn sn-${n.key}`} href={socials![n.key]} target="_blank" rel="noopener noreferrer" aria-label={n.label} title={n.label}>{n.icon(20)}</a></li>)}
    </ul>
  );
}
