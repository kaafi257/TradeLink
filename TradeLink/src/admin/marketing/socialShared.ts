import type { SocialKey } from "../../lib/socials";

export type Status = "idea" | "drafting" | "review" | "approved" | "planned" | "posted" | "skipped";
export type Kind = "post" | "video" | "story" | "ad" | "live";
export type Post = {
  id: string; title: string; caption: string; networks: (SocialKey | string)[]; scheduled_at: string | null;
  status: Status; image_url: string | null; link: string | null;
  reach: number | null; likes: number | null; clicks: number | null; posted_at: string | null; created_at: string;
  kind?: Kind; assignee?: string | null; promotion_id?: string | null; notes?: string; updated_at?: string;
};
export type Member = { id: string; full_name: string; role: string };

/** The team's workflow, left to right. "planned" is kept as the stored word for Scheduled. */
export const FLOW: Status[] = ["idea", "drafting", "review", "approved", "planned", "posted"];
export const STATUS: Record<Status, { label: string; tone: string; hint: string }> = {
  idea: { label: "Idea", tone: "idea", hint: "Not started" },
  drafting: { label: "Drafting", tone: "draft", hint: "Being written or designed" },
  review: { label: "In review", tone: "review", hint: "Waiting for approval" },
  approved: { label: "Approved", tone: "ok", hint: "Ready to schedule" },
  planned: { label: "Scheduled", tone: "plan", hint: "Has a date" },
  posted: { label: "Posted", tone: "done", hint: "Live" },
  skipped: { label: "Skipped", tone: "skip", hint: "Not going ahead" },
};
export const KINDS: Record<Kind, string> = { post: "Post", video: "Video / Reel", story: "Story", ad: "Ad", live: "Live" };
export const SHARE = [{ key: "whatsapp", label: "WhatsApp" }, { key: "telegram", label: "Telegram" }, { key: "facebook", label: "Facebook" }] as const;
/** Longest caption each network accepts, so the editor can warn before anyone pastes a post that gets cut. */
export const LIMITS: Record<string, number> = { x: 280, instagram: 2200, tiktok: 2200, facebook: 63000, linkedin: 3000, youtube: 5000, telegram: 4096, whatsapp: 1000 };
export const EXTRA_NETS = [{ key: "telegram", label: "Telegram" }, { key: "whatsapp", label: "WhatsApp" }];

const text = (p: Post) => [p.caption || p.title, p.link].filter(Boolean).join("\n\n");
export function shareUrl(k: (typeof SHARE)[number]["key"], p: Post) {
  if (k === "whatsapp") return `https://wa.me/?text=${encodeURIComponent(text(p))}`;
  if (k === "telegram") return `https://t.me/share/url?url=${encodeURIComponent(p.link || "https://tradelink-wholesale.vercel.app")}&text=${encodeURIComponent(p.caption || p.title)}`;
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(p.link || "https://tradelink-wholesale.vercel.app")}&quote=${encodeURIComponent(p.caption || p.title)}`;
}
export const postWhen = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "No date yet");
export const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("") || "?";
export const isOverdue = (p: Post) => p.status === "planned" && !!p.scheduled_at && new Date(p.scheduled_at).getTime() < Date.now();
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Adds tracking tags to a link so website visits from social posts can be told apart. */
export function withTracking(link: string, network: string, title: string) {
  try {
    const u = new URL(link);
    u.searchParams.set("utm_source", network || "social"); u.searchParams.set("utm_medium", "social");
    u.searchParams.set("utm_campaign", title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "post");
    return u.toString();
  } catch { return link; }
}
export const csvOf = (rows: Post[], who: (id?: string | null) => string | undefined) => {
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["Title", "Stage", "Type", "Networks", "Date", "Responsible", "Caption", "Link", "Reached", "Likes", "Clicks"];
  return [head.map(q).join(","), ...rows.map(p => [p.title, STATUS[p.status].label, p.kind ? KINDS[p.kind] : "Post", p.networks.join(" "), p.scheduled_at ?? "", who(p.assignee) ?? "", p.caption, p.link ?? "", p.reach ?? "", p.likes ?? "", p.clicks ?? ""].map(q).join(","))].join("\n");
};
