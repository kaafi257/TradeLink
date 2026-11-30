/** Real image sharing. A plain WhatsApp/Telegram link can never attach a picture, so the picture is shared as a FILE through the phone's
 *  native share sheet (Web Share API level 2: Android Chrome and most mobile browsers). Where that is not supported, the caller falls back to a text link. */

export async function fetchImageFile(url: string | null, baseName: string): Promise<File | null> {
  if (!url) return null;
  try {
    const r = await fetch(url, { mode: "cors" });
    if (!r.ok) return null;
    const blob = await r.blob();
    if (!blob.type.startsWith("image/")) return null;
    const ext = blob.type.split("/")[1]?.replace("jpeg", "jpg").replace(/[^a-z0-9]/g, "") || "jpg";
    const safe = baseName.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "product";
    return new File([blob], `${safe}.${ext}`, { type: blob.type });
  } catch { return null; }
}

export const canShareFile = (file: File | null) => {
  try { return !!file && typeof navigator !== "undefined" && typeof navigator.share === "function" && !!navigator.canShare && navigator.canShare({ files: [file] }); } catch { return false; }
};

/** "shared" = the share sheet was used, "cancelled" = the customer closed it, "unsupported" = use the link fallback. */
export async function shareWithImage(file: File | null, text: string, title: string): Promise<"shared" | "cancelled" | "unsupported"> {
  if (!file || !canShareFile(file)) return "unsupported";
  try { await navigator.share({ files: [file], text, title }); return "shared"; }
  catch (e) { return (e as { name?: string })?.name === "AbortError" ? "cancelled" : "unsupported"; }
}
