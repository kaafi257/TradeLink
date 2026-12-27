import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Ban, Check, CheckCircle2, Clock, Copy, Hourglass, Lock, RotateCcw, ShieldAlert, Undo2, XCircle } from "lucide-react";
import { Brand } from "../../components/Brand";
import { STATUS_HINT, STATUS_LABEL, STATUS_TONE, type OrderPayment, type PayStatus } from "../../lib/checkout";
import { startI18n, stopI18n } from "../../lib/i18n";
import "./checkout.css";

export function Copy1({ text, label }: { text: string; label: string }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="co-copy" aria-label={`Copy ${label}`} onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setOk(true); window.setTimeout(() => setOk(false), 1500); }); }}>{ok ? <Check size={15} /> : <Copy size={15} />}</button>;
}

export const etb = (n: number) => `${new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(n) || 0)} ETB`;
export const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

export function CoShell({ children, back }: { children: ReactNode; back?: { to: string; label: string } }) {
  useEffect(() => { startI18n(); return () => stopI18n(); }, []);
  return (
    <div className="co-page">
      <header className="co-top">
        <Link to="/" aria-label="Ashawa Online home"><Brand /></Link>
        <span className="co-secure"><Lock size={15} aria-hidden="true" /> <span className="co-sec-t">Secure checkout</span></span>
        {back && <Link className="co-back" to={back.to}>{back.label}</Link>}
        {!back && <Link className="co-back" to="/account">My orders</Link>}
      </header>
      <main className="co-main">{children}</main>
    </div>
  );
}

const ICON: Record<PayStatus, ReactNode> = {
  pending: <Clock />, submitted: <Hourglass />, processing: <RotateCcw />, paid: <CheckCircle2 />, failed: <ShieldAlert />,
  expired: <XCircle />, cancelled: <Ban />, refunded: <Undo2 />, partially_refunded: <Undo2 />,
};
export function StatusPill({ status }: { status: PayStatus }) {
  return <span className={`co-pill ${STATUS_TONE(status)}`}>{STATUS_LABEL[status]}</span>;
}
/** The big result banner: what happened to the payment, in words the customer can act on. */
export function StatusBanner({ payment }: { payment: OrderPayment }) {
  return (
    <div className={`co-banner ${STATUS_TONE(payment.status)}`} role="status">
      <span className="co-banner-ic">{ICON[payment.status]}</span>
      <div><b>{`Payment ${STATUS_LABEL[payment.status].toLowerCase()}`}</b><p>{STATUS_HINT(payment)}</p></div>
    </div>
  );
}
