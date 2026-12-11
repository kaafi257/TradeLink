import { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { photoUrl, requireSupabase } from "../lib/supabase";

/** Product picture that never shows a broken-image icon. If the public link fails it tries a private signed link
 *  (works when the storage folder is not public but the person may read it), then shows a quiet "no picture" icon. */
export function ProductPhoto({ value, alt = "", size = 24, onOpen }: { value: string | null | undefined; alt?: string; size?: number; onOpen?: (src: string) => void }) {
  const first = photoUrl(value);
  const [src, setSrc] = useState<string | null>(first);
  const [tried, setTried] = useState(false);
  const [dead, setDead] = useState(false);
  useEffect(() => { setSrc(first); setTried(false); setDead(false); }, [first]);
  const fail = async () => {
    const m = value?.match(/^storage:([^/]+)\/(.+)$/);
    if (m && !tried) {
      setTried(true);
      try {
        const { data } = await requireSupabase().storage.from(m[1]).createSignedUrl(m[2], 3600);
        if (data?.signedUrl) { setSrc(data.signedUrl); return; }
      } catch { /* fall through */ }
    }
    setDead(true);
  };
  if (!src || dead) return <ImageOff size={size} aria-label="No picture" />;
  return <img src={src} alt={alt} loading="lazy" decoding="async" onError={fail} onClick={onOpen ? () => onOpen(src) : undefined} />;
}
