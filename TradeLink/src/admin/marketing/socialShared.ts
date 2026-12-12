import type { SocialKey } from "../../lib/socials";

export type Post = {
  id: string; title: string; caption: string; networks: (SocialKey | string)[]; scheduled_at: string | null;
  status: "idea" | "planned" | "posted" | "skipped"; image_url: string | null; link: string | null;
  reach: number | null; likes: number | null; clicks: number | null; posted_at: string | null; created_at: string;
};
export const STATUS: Record<Post["status"], { label: string; tone: "idea" | "plan" | "done" | "skip" }> = {
  idea: { label: "Idea", tone: "idea" }, planned: { label: "Planned", tone: "plan" }, posted: { label: "Posted", tone: "done" }, skipped: { label: "Skipped", tone: "skip" },
};
export const SHARE = [{ key: "whatsapp", label: "WhatsApp" }, { key: "telegram", label: "Telegram" }, { key: "facebook", label: "Facebook" }] as const;

const text = (p: Post) => [p.caption || p.title, p.link].filter(Boolean).join("\n\n");
/** One-tap share links. The network opens with the caption ready; the person finishes posting there. */
export function shareUrl(k: (typeof SHARE)[number]["key"], p: Post) {
  if (k === "whatsapp") return `https://wa.me/?text=${encodeURIComponent(text(p))}`;
  if (k === "telegram") return `https://t.me/share/url?url=${encodeURIComponent(p.link || "https://tradelink-wholesale.vercel.app")}&text=${encodeURIComponent(p.caption || p.title)}`;
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(p.link || "https://tradelink-wholesale.vercel.app")}&quote=${encodeURIComponent(p.caption || p.title)}`;
}
export function postWhen(iso: string | null) {
  if (!iso) return "No date yet";
  return new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
