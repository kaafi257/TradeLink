import { useRef, useState, type ReactNode } from "react";
import { useEffect } from "react";
import { Camera, Flashlight, FlashlightOff, KeyRound, RefreshCw, ScanLine, SwitchCamera, X } from "lucide-react";
import { createPortal } from "react-dom";
import { imageToDataUrl } from "../../lib/photo";

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="dv-sheet" onClick={onClose} role="presentation">
      <div role="dialog" aria-label={title} onClick={e => e.stopPropagation()}>
        <h2 style={{ fontSize: 18 }}>{title}</h2>
        {children}
        <button type="button" className="dv-big soft" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

export const FAIL_KINDS: [string, string][] = [["customer_unreachable", "Customer not answering"], ["wrong_address", "Wrong or unclear address"], ["customer_refused", "Customer refused the order"], ["driver_problem", "My vehicle or safety problem"], ["other", "Something else"]];

/** Rejecting or cancelling needs a short reason so the team can act on it. With `categories`, the driver also picks what kind of problem it was. */
export function ReasonSheet({ title, hint, cta, busy, categories, onSubmit, onClose }: { title: string; hint: string; cta: string; busy: boolean; categories?: [string, string][]; onSubmit: (reason: string, category?: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [cat, setCat] = useState("");
  return (
    <Sheet title={title} onClose={onClose}>
      {categories && (
        <div className="dv-cats" role="radiogroup" aria-label="What kind of problem">
          {categories.map(([k, v]) => <button key={k} type="button" role="radio" aria-checked={cat === k} className={`dv-cat ${cat === k ? "on" : ""}`} onClick={() => setCat(k)}>{v}</button>)}
        </div>
      )}
      <label className="dv-field">{hint}<textarea value={reason} maxLength={300} onChange={e => setReason(e.target.value)} /></label>
      <button type="button" className="dv-big danger" disabled={busy || reason.trim().length < 3 || (!!categories && !cat)} onClick={() => onSubmit(reason.trim(), cat || undefined)}>{cta}</button>
    </Sheet>
  );
}

/** Completing a delivery: the customer's 6-digit code, plus a photo of the delivered order as extra proof. The server checks the code. */
export function ProofSheet({ ref_, busy, onSubmit, onClose }: { ref_: string; busy: boolean; onSubmit: (photo: string, code: string) => Promise<string | null>; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [sending, setSending] = useState(false);
  const pick = async (f?: File) => { if (!f) return; setErr(""); try { setPhoto(await imageToDataUrl(f, 1000, 0.7)); } catch (e) { setErr(e instanceof Error ? e.message : "Could not read the photo."); } };
  const send = async () => {
    setSending(true); setErr("");
    const m = await onSubmit(photo, code);
    setSending(false);
    if (m) { setErr(m); setCode(""); }
  };
  return (
    <Sheet title={`Confirm delivery · ${ref_}`} onClose={onClose}>
      <label className="dv-field"><span><KeyRound size={14} style={{ verticalAlign: -2 }} /> Customer's 6-digit code</span>
        <input className="dv-code" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" maxLength={6} placeholder="• • • • • •" value={code} aria-label="Customer's 6-digit code" onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
      </label>
      <p className="dv-muted">Ask the customer for the code once they have their order. It is on their phone.</p>
      <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={e => void pick(e.target.files?.[0])} />
      {photo && <img className="dv-photo" src={photo} alt="Delivery proof" />}
      {err && <p className="dv-err" role="alert">{err}</p>}
      <button type="button" className={`dv-big ${photo ? "soft" : "blue"}`} onClick={() => input.current?.click()}>{photo ? <><RefreshCw size={18} /> Retake photo</> : <><Camera size={18} /> Take photo of the order</>}</button>
      <button type="button" className="dv-big" disabled={!photo || code.length !== 6 || busy || sending} onClick={() => void send()}>{sending ? "Checking…" : "Confirm delivered"}</button>
    </Sheet>
  );
}

const KINDS: [string, string][] = [["customer_unreachable", "Customer not answering"], ["wrong_address", "Wrong or unclear address"], ["vehicle_problem", "Vehicle problem"], ["safety", "Safety concern"], ["other", "Something else"]];
export function ReportSheet({ jobs, busy, onSubmit, onClose }: { jobs: { id: string; ref: string }[]; busy: boolean; onSubmit: (delivery: string | null, kind: string, note: string) => void; onClose: () => void }) {
  const [kind, setKind] = useState("customer_unreachable");
  const [d, setD] = useState(jobs[0]?.id ?? "");
  const [note, setNote] = useState("");
  return (
    <Sheet title="Report a problem" onClose={onClose}>
      <label className="dv-field">What happened?<select value={kind} onChange={e => setKind(e.target.value)}>{KINDS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      {jobs.length > 0 && <label className="dv-field">Which delivery?<select value={d} onChange={e => setD(e.target.value)}>{jobs.map(j => <option key={j.id} value={j.id}>{j.ref}</option>)}<option value="">Not about one delivery</option></select></label>}
      <label className="dv-field">Details (optional)<textarea value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></label>
      <button type="button" className="dv-big" disabled={busy} onClick={() => onSubmit(d || null, kind, note)}>Send to the team</button>
    </Sheet>
  );
}

/** Pickup: scan the supplier's QR with the camera (where the phone supports it) or type the 8 characters under the QR. The server checks the code. */
export function ScanSheet({ ref_, busy, onCode, onClose }: { ref_: string; busy: boolean; onCode: (code: string) => Promise<string | null>; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [cam, setCam] = useState<"starting" | "on" | "off">("starting");
  const sending = useRef(false);
  const send = async (c: string) => {
    if (sending.current || !c.trim()) return;
    sending.current = true; setErr("");
    const m = await onCode(c.trim());
    sending.current = false;
    if (m) setErr(m);
  };
  const [why, setWhy] = useState("");
  const [reading, setReading] = useState(false);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [canFlip, setCanFlip] = useState(false);
  const [torch, setTorch] = useState<boolean | null>(null); // null = this phone cannot switch the light from the browser
  const [typing, setTyping] = useState(false);
  const track = useRef<MediaStreamTrack | null>(null);
  const toggleTorch = async () => {
    try { await track.current?.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch); }
    catch { setTorch(null); }
  };
  const photo = useRef<HTMLInputElement>(null);
  // Camera blocked in the browser? Take a photo with the phone's own camera instead and read the QR from the picture.
  const readPhoto = async (file: File | undefined) => {
    if (!file) return;
    setReading(true); setErr("");
    try {
      const bmp = await createImageBitmap(file);
      const w = Math.min(1280, bmp.width), h = Math.round((w * bmp.height) / bmp.width);
      const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
      const g = canvas.getContext("2d", { willReadFrequently: true });
      if (!g) throw new Error("canvas");
      g.drawImage(bmp, 0, 0, w, h);
      const jsQR = (await import("jsqr")).default;
      const raw = jsQR(g.getImageData(0, 0, w, h).data, w, h)?.data ?? "";
      if (raw) await send(raw); else setErr("Could not read the QR in that photo. Try again closer, or type the 8 numbers.");
    } catch { setErr("Could not read that photo. Type the 8 numbers under the QR."); }
    finally { setReading(false); if (photo.current) photo.current.value = ""; }
  };
  useEffect(() => {
    let stop = false, stream: MediaStream | null = null, timer = 0;
    const Detector = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
    setCam("starting"); setTorch(null); track.current = null;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setWhy("This browser has no camera access here."); setCam("off"); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } });
      } catch { setWhy("Camera is blocked. Allow the camera for this site in your browser settings."); setCam("off"); return; }
      if (stop || !video.current) { stream.getTracks().forEach(t => t.stop()); return; }
      try {
        video.current.srcObject = stream; await video.current.play(); setCam("on");
        track.current = stream.getVideoTracks?.()[0] ?? null;
        if ((track.current?.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) setTorch(false);
        navigator.mediaDevices.enumerateDevices?.().then(l => { if (!stop) setCanFlip(l.filter(x => x.kind === "videoinput").length > 1); }).catch(() => {});
        // Phones with a built-in QR reader use it; every other phone uses the small jsQR reader on a camera snapshot.
        const det = Detector ? new Detector({ formats: ["qr_code"] }) : null;
        const jsQR = det ? null : (await import("jsqr")).default;
        const canvas = document.createElement("canvas"), g = canvas.getContext("2d", { willReadFrequently: true });
        // The camera sees the same QR many times a second. Do not send a code that was just refused again for 10 seconds.
        let lastRaw = "", lastAt = 0;
        const tick = async () => {
          if (stop) return;
          const v = video.current;
          try {
            let raw = "";
            if (det && v) raw = (await det.detect(v))[0]?.rawValue ?? "";
            else if (jsQR && g && v && v.videoWidth) {
              const w = Math.min(640, v.videoWidth), h = Math.round((w * v.videoHeight) / v.videoWidth);
              canvas.width = w; canvas.height = h; g.drawImage(v, 0, 0, w, h);
              raw = jsQR(g.getImageData(0, 0, w, h).data, w, h)?.data ?? "";
            }
            if (raw && !sending.current && (raw !== lastRaw || Date.now() - lastAt > 10000)) {
              await send(raw);
              lastRaw = raw; lastAt = Date.now();
            }
          } catch { /* keep scanning */ }
          timer = window.setTimeout(() => void tick(), 300);
        };
        void tick();
      } catch { setWhy("Could not start the camera."); setCam("off"); }
    })();
    return () => { stop = true; window.clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facing]);
  const digits = code.replace(/\s/g, "");
  const hint = reading || busy ? "Checking…" : err || (cam === "off" ? why || "The camera is not available." : cam === "starting" ? "Starting the camera…" : "Point the camera at the supplier's QR");
  // Full screen, drawn at the top of the app so the bottom menu and the job card cannot cover it.
  return createPortal(
    <div className="dv-qr" role="dialog" aria-modal="true" aria-label={`Scan pickup · ${ref_}`}>
      <video ref={video} className={`dv-qr-video ${facing === "user" ? "mirror" : ""}`} hidden={cam === "off"} playsInline muted />
      <div className="dv-qr-top">
        <button type="button" className="dv-qr-round" onClick={onClose} aria-label="Close"><X size={20} /></button>
        <h2>Scan pickup<small>{ref_}</small></h2>
        {torch === null ? <span className="dv-qr-gap" /> : <button type="button" className={`dv-qr-round ${torch ? "on" : ""}`} onClick={() => void toggleTorch()} aria-pressed={torch} aria-label="Light">{torch ? <Flashlight size={20} /> : <FlashlightOff size={20} />}</button>}
      </div>
      <div className="dv-qr-mid">{!typing && <div className="dv-qr-frame" aria-hidden><i /><i /><i /><i /></div>}</div>
      <div className="dv-qr-bottom">
        <p className={`dv-qr-pill ${err ? "bad" : ""}`} role="status"><ScanLine size={18} /> <span>{hint}</span></p>
        {typing && (
          <div className="dv-qr-type">
            <label className="dv-field"><span><KeyRound size={14} style={{ verticalAlign: -2 }} /> Number under the QR · {Math.min(8, digits.length)}/8</span>
              <input className="dv-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={9} placeholder="1234 5678" value={code} aria-label="Pickup number" onChange={e => setCode(e.target.value.replace(/[^0-9 ]/g, ""))} />
            </label>
            <button type="button" className="dv-big" disabled={busy || digits.length < 8} onClick={() => void send(digits)}>Confirm pickup</button>
          </div>)}
        <input ref={photo} type="file" accept="image/*" capture="environment" hidden onChange={e => void readPhoto(e.target.files?.[0])} />
        <div className="dv-qr-tools">
          <button type="button" className="dv-qr-round" disabled={busy || reading} onClick={() => photo.current?.click()} aria-label="Take photo of the QR"><Camera size={22} /></button>
          <button type="button" className="dv-qr-num" aria-expanded={typing} onClick={() => setTyping(!typing)}><KeyRound size={16} /> {typing ? "Hide number" : "Type the number"}</button>
          {canFlip && cam !== "off" ? <button type="button" className="dv-qr-round" onClick={() => setFacing(facing === "user" ? "environment" : "user")} aria-label="Switch camera"><SwitchCamera size={22} /></button> : <span className="dv-qr-gap" />}
        </div>
      </div>
    </div>,
    document.querySelector(".admin-layout") ?? document.body,
  );
}
