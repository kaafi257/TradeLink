import { useState } from "react";
import { callRpc } from "../suite";

const etb = (n: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(n) || 0)} ETB`;
type Mode = "pay" | "deposit" | "rest" | "reject";
const REASONS = ["Photo not clear", "Wrong amount", "Wrong account", "Money not received"];

/**
 * Checking a submitted transfer. The staff member types the amount they see in the bank or Telebirr/eBirr app.
 * Equal -> mark as paid. Short -> accept as a deposit or ask for the rest. Or reject with a reason the customer sees.
 * Nothing is read from the receipt picture (a picture can be faked); this only records what staff saw arrive.
 */
export default function PaymentVerify({ paymentId, amount, busy, act }: { paymentId: string; amount: number; busy: boolean; act: (fn: () => Promise<unknown>, msg: string) => void }) {
  const [seen, setSeen] = useState(String(amount));
  const [mode, setMode] = useState<Mode | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const got = Number(seen);
  const valid = Number.isFinite(got) && got > 0;
  const short = valid && got < amount;
  const diff = valid ? Math.abs(Math.round((amount - got) * 100) / 100) : 0;
  const m: Mode = rejecting ? "reject" : short ? (mode === "rest" ? "rest" : "deposit") : "pay";

  const go = () => {
    if (m === "pay") return act(() => callRpc("verify_bank_payment", { p_payment: paymentId, p_approve: true, p_note: "" }), "Transfer verified. The order is paid.");
    if (m === "reject") return act(() => callRpc("verify_bank_payment", { p_payment: paymentId, p_approve: false, p_note: note }), "Transfer rejected. The customer can send new details.");
    return act(() => callRpc("verify_short_payment", { p_payment: paymentId, p_received: got, p_action: m, p_note: "" }),
      m === "deposit" ? "Accepted as a deposit. The balance is paid to the driver at delivery." : "Accepted. The customer is asked to send the rest.");
  };
  const label = m === "pay" ? "Mark as paid" : m === "deposit" ? "Accept deposit" : m === "rest" ? "Ask for the rest" : "Send rejection";
  const status = !valid ? "" : short ? `${etb(diff)} short` : got > amount ? `${etb(diff)} extra` : "Matches";
  const cls = !valid ? "" : short ? "bad" : got > amount ? "warn" : "ok";

  return (
    <div className="pv">
      <div className="pv-row">
        <div className="pv-due"><small>Order</small><b>{etb(amount)}</b></div>
        <label className="pv-in"><small>You received</small>
          <span><input type="number" inputMode="decimal" step="0.01" min="0.01" value={seen} onChange={e => { setSeen(e.target.value); setMode(null); }} aria-label="Amount you received in ETB" /><em>ETB</em></span>
        </label>
        {status && <span className={`pv-st ${cls}`} role="status">{status}</span>}
      </div>

      {!rejecting && short && (
        <div className="pv-seg" role="group" aria-label="Short payment">
          <button type="button" className={m === "deposit" ? "on" : ""} aria-pressed={m === "deposit"} onClick={() => setMode("deposit")}>Deposit</button>
          <button type="button" className={m === "rest" ? "on" : ""} aria-pressed={m === "rest"} onClick={() => setMode("rest")}>Ask for the rest</button>
        </div>
      )}
      {!rejecting && short && <p className="pv-hint">{m === "deposit" ? `Order is confirmed. ${etb(diff)} is paid to the driver.` : "The order waits until the customer sends the rest."}</p>}
      {!rejecting && valid && got > amount && <p className="pv-hint">Only the order amount is credited. Return the extra {etb(diff)} yourself.</p>}

      {rejecting && (
        <div className="pv-why">
          <div className="sv-chips" role="group" aria-label="Reason">
            {REASONS.map(r => <button type="button" key={r} className={note === r ? "on" : ""} aria-pressed={note === r} onClick={() => setNote(r)}>{r}</button>)}
          </div>
          <input maxLength={300} value={note} onChange={e => setNote(e.target.value)} placeholder="Or write a reason" aria-label="Reason the customer sees" />
        </div>
      )}

      <div className="pv-acts">
        <button type="button" className={`btn${rejecting ? " red" : ""}`} disabled={busy || !valid || (rejecting && !note.trim())} onClick={go}>{label}</button>
        <button type="button" className="btn outline" disabled={busy} onClick={() => { setRejecting(r => !r); setNote(""); }}>{rejecting ? "Back" : "Reject"}</button>
      </div>
    </div>
  );
}
