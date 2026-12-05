import { Facebook, Instagram, Linkedin, Youtube } from "lucide-react";
import type { ReactNode } from "react";
import "./socials.css";

const Tiktok = ({ size = 20 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.6 3c.3 2.4 1.7 3.9 4 4.1v3.1c-1.4.1-2.7-.3-4-1.1v6.2c0 3.6-2.5 5.9-5.6 5.9A5.6 5.6 0 0 1 5.5 15c0-3.3 2.8-5.9 6.3-5.5v3.2c-1.7-.4-3.2.8-3.2 2.4 0 1.4 1.1 2.5 2.4 2.5 1.5 0 2.5-1 2.5-2.7V3z"/></svg>;
const XLogo = ({ size = 20 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.8 3h3.1l-6.8 7.700L22 21h-6.2l-4.9-6.300L5.300 21H2.200l7.300-8.3L2 3h6.400l4.400 5.800L17.800 3zm-1.100 16.2h1.700L7.300 4.700H5.500l11.200 14.500z"/></svg>;

export type SocialKey = "facebook" | "instagram" | "tiktok" | "youtube" | "linkedin" | "x";
export const NETWORKS: { key: SocialKey; label: string; hosts: string[]; placeholder: string; icon: (size?: number) => ReactNode }[] = [
  { key: "facebook", label: "Facebook", hosts: ["facebook.com", "fb.com", "fb.me"], placeholder: "https://facebook.com/yourpage", icon: s => <Facebook size={s} /> },
  { key: "instagram", label: "Instagram", hosts: ["instagram.com"], placeholder: "https://instagram.com/yourname", icon: s => <Instagram size={s} /> },
  { key: "tiktok", label: "TikTok", hosts: ["tiktok.com"], placeholder: "https://tiktok.com/@yourname", icon: s => <Tiktok size={s} /> },
  { key: "youtube", label: "YouTube", hosts: ["youtube.com", "youtu.be"], placeholder: "https://youtube.com/@yourchannel", icon: s => <Youtube size={s} /> },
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
      {list.map(n => <li key={n.key}><a href={socials![n.key]} target="_blank" rel="noopener noreferrer" aria-label={n.label} title={n.label}>{n.icon(20)}</a></li>)}
    </ul>
  );
}
