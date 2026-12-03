import { useState } from "react";
import { Bell, Check, Wallet, X } from "lucide-react";
import { callRpc } from "../suite";

const etb = (n: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(n) || 0)} ETB`;
type Mode = "pay" | "deposit" | "rest" | "reject";
const REASONS = ["Photo not clear", "Wrong amount", "Wrong account", "Money not received"];

/**
 * Checking a submitted transfer. The staff member types the amount they see in the bank or Telebirr/eBirr app.
 * Equal -> mark as paid. Short -> accept as a deposit, ask for the rest, or reject with a reason the customer sees.
 * Nothing here is read from the receipt picture (a picture can be faked); it only records what staff saw arrive.
 */
export default function PaymentVerify({ paymentId, amount, busy, act }: { paymentId: string; amount: number; busy: boolean; act: (fn: () => Promise<unknown>, msg: string) => void }) {
  const [seen, setSeen] = useState(String(amount));
  const [mode, setMode] = useState<Mode | null>(null);
  const [note, setNote] = useState("");
  const got = Number(seen);
  const valid = Number.isFinite(got) && got > 0;
  const short = valid && got < amount;
  const diff = valid ? Math.abs(Math.round((amount - got) * 100) / 100) : 0;
  const allowed: Mode[] = short ? ["deposit", "rest", "reject"] : ["pay", "reject"];
  const m: Mode = mode && allowed.includes(mode) ? mode : allowed[0];
  const noteNeeded = m === "reject";

  const go = () => {
    if (m === "pay") return act(() => callRpc("verify_bank_payment", { p_payment: paymentId, p_approve: true, p_note: note }), "Transfer verified. The order is paid.");
    if (m === "reject") return act(() => callRpc("verify_bank_payment", { p_payment: paymentId, p_approve: false, p_note: note }), "Transfer rejected. The customer can send new details.");
    return act(() => callRpc("verify_short_payment", { p_payment: paymentId, p_received: got, p_action: m, p_note: note }),
      m === "deposit" ? "Accepted as a deposit. The balance is paid to the driver at delivery." : "Accepted. The customer is asked to send the rest.");
  };

  const label = m === "pay" ? "I see the money. Mark as paid" : m === "deposit" ? "Accept as deposit" : m === "rest" ? "Accept and ask for the rest" : "Reject transfer";

  return (
    <div className="sv">
      <label className="sv-amt">Amount you see in your bank or Telebirr app (ETB)
        <input type="number" inputMode="decimal" step="0.01" min="0.01" value={seen} onChange={e => { setSeen(e.target.value); setMode(null); }} />
      </label>
      <div className="sv-cmp" role="status">
        <div><small>Order</small><b>{etb(amount)}</b></div>
        <div className={short ? "bad" : ""}><small>You see</small><b>{valid ? etb(got) : "–"}</b></div>
        <span className={`sv-pill ${!valid ? "" : short ? "bad" : got > amount ? "warn" : "ok"}`}>
          {!valid ? "Enter the amount" : short ? `${etb(diff)} short` : got > amount ? `${etb(diff)} more than the order` : "Amounts match"}
        </span>
      </div>
      {valid && got > amount && <p className="su-muted">Mark as paid credits the order amount only. Return the extra {etb(diff)} yourself.</p>}

      {valid && (
        <div className="sv-opts" role="group" aria-label="What do you want to do?">
          {allowed.includes("pay") && <button type="button" className={m === "pay" ? "on" : ""} aria-pressed={m === "pay"} onClick={() => setMode("pay")}><i><Check size={18} /></i><span>Mark as paid<small>Full amount arrived.</small></span></button>}
          {allowed.includes("deposit") && <button type="button" className={m === "deposit" ? "on" : ""} aria-pressed={m === "deposit"} onClick={() => setMode("deposit")}><i><Wallet size={18} /></i><span>Accept as deposit<small>Order is confirmed. {etb(diff)} is paid to the driver at delivery.</small></span></button>}
          {allowed.includes("rest") && <button type="button" className={m === "rest" ? "on" : ""} aria-pressed={m === "rest"} onClick={() => setMode("rest")}><i><Bell size={18} /></i><span>Ask for the rest<small>Order waits. The customer is asked to send {etb(diff)}.</small></span></button>}
          <button type="button" className={m === "reject" ? "on" : ""} aria-pressed={m === "reject"} onClick={() => setMode("reject")}><i><X size={18} /></i><span>Reject<small>Pick a reason. The customer sees it.</small></span></button>
        </div>
      )}

      {m === "reject" && (
        <div className="sv-chips" role="group" aria-label="Reason">
          {REASONS.map(r => <button type="button" key={r} className={note === r ? "on" : ""} aria-pressed={note === r} onClick={() => setNote(r)}>{r}</button>)}
        </div>
      )}
      <label>{noteNeeded ? "Reason (the customer sees it)" : "Note (optional)"}
        <input maxLength={300} value={note} onChange={e => setNote(e.target.value)} placeholder={noteNeeded ? "e.g. Wrong account" : "e.g. matches statement line 4012"} />
      </label>
      <button type="button" className={`btn ${m === "reject" ? "outline" : ""}`} disabled={busy || !valid || (noteNeeded && !note.trim())} onClick={go}>{label}</button>
    </div>
  );
}
