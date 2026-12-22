import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Globe, UsersRound, Trophy, GitCompare, ScrollText, PiggyBank, Printer, RefreshCw, Sparkles, Activity, Banknote, Boxes, Building2, ClipboardList, FileQuestion, LayoutDashboard, Package, ShieldCheck, ShoppingCart, Store, Truck, UserPlus, Users, Wallet, Receipt, Percent, Undo2, Hourglass } from "lucide-react";
import { fmtDate, fmtDateTime, fmtMoney, fmtN, iso, num, rangeFor, TZ, useRpc, type Preset, type Range } from "../reports/api";
import { Donut, HBars, LineChart, PALETTE } from "../reports/charts";
import { Badge, Box, Cards, DataTable, DateBar, Err, Note, Select, Spin, type Card } from "../reports/parts";
import { requireSupabase } from "../../lib/supabase";
import { OrderSizes, Receivables, StockAlerts, TopCustomers, TrendHero, CompareChart, Delivery, Funnel, Heatmap, Kpi, Locations, Panel, Payments, TopProducts, useMetric } from "../reports/insights";
import { Couriers } from "../reports/couriers";
import { Audit, Market, Products, Suppliers } from "../reports/more";
import { Summary } from "../reports/summary";
import { Profit } from "../reports/profit";
import { Statements } from "../reports/statement";
import { Compare } from "../reports/compare";
import { SavedViews } from "../reports/views";
import { Team } from "../reports/team";
import { Groups } from "../reports/groups";
import { WhatChanged } from "../reports/whatChanged";
import { RLANGS, periodLabel, setRL, tr, useRL } from "../reports/lang";
import "../reports/reports.css";

type Tab = { key: string; label: string; icon: ReactNode; soon?: boolean };
const TABS: Tab[] = [
  { key: "summary", label: "Summary", icon: <Sparkles /> },
  { key: "overview", label: "Overview", icon: <LayoutDashboard /> },
  { key: "customers", label: "Customers", icon: <Users /> },
  { key: "groups", label: "Customer groups", icon: <UsersRound /> },
  { key: "suppliers", label: "Suppliers", icon: <Building2 /> },
  { key: "products", label: "Products", icon: <Package /> },
  { key: "orders", label: "Orders", icon: <ShoppingCart /> },
  { key: "inquiries", label: "Inquiries & RFQ", icon: <FileQuestion /> },
  { key: "inventory", label: "Inventory", icon: <Boxes /> },
  { key: "financial", label: "Financial", icon: <Banknote /> },
  { key: "profit", label: "Profit", icon: <PiggyBank /> },
  { key: "compare", label: "Compare", icon: <GitCompare /> },
  { key: "statements", label: "Statements", icon: <ScrollText /> },
  { key: "couriers", label: "Couriers", icon: <Truck /> },
  { key: "team", label: "Team goals", icon: <Trophy /> },
  { key: "audit", label: "User Activity", icon: <ShieldCheck /> },
  { key: "market", label: "Marketplace", icon: <Store /> },
];

type Ctx = { r: Range; args: { p_from: string; p_to: string }; go: (t: string) => void };
type Obj = Record<string, number>;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");
const slices = (o: Obj | undefined, order?: string[]) => Object.entries(o || {}).sort((a, b) => (order ? order.indexOf(a[0]) - order.indexOf(b[0]) : b[1] - a[1])).map(([k, v], i) => ({ label: cap(k), value: Number(v), color: PALETTE[i % PALETTE.length] }));

function useSeries(metric: string, c: Ctx) {
  const { data, error, loading } = useRpc<{ bucket: string; value: number }[]>("report_series", { p_metric: metric, ...c.args, p_bucket: c.r.bucket, p_tz: TZ });
  const pts = useMemo(() => (data || []).map(d => ({ label: c.r.bucket === "month" ? new Date(d.bucket + "T00:00").toLocaleString([], { month: "short" }) : new Date(d.bucket + "T00:00").toLocaleDateString([], { month: "short", day: "numeric" }), value: num(d.value) })), [data, c.r.bucket]);
  return { pts, error, loading };
}
function SeriesBox({ title, metric, c, money, bars, icon }: { title: string; metric: string; c: Ctx; money?: boolean; bars?: boolean; icon?: ReactNode }) {
  const { pts, error, loading } = useSeries(metric, c);
  return <Box title={title} icon={icon}><Err msg={error} />{loading && !pts.length ? <Spin /> : <LineChart data={pts} bars={bars} fmt={money ? fmtMoney : fmtN} />}</Box>;
}

function Overview({ c }: { c: Ctx }) {
  const nav = useNavigate();
  const { data: o, error, loading } = useRpc<Record<string, number>>("report_overview", c.args);
  const rev = useMetric("revenue", c.r, c.args), ord = useMetric("orders", c.r, c.args), qt = useMetric("quotes", c.r, c.args), cu = useMetric("new_customers", c.r, c.args);
  if (loading && !o) return <Spin />;
  if (!o) return <Err msg={error} />;
  const avg = num(o.orders_total) ? num(o.revenue) / num(o.orders_total) : 0;
  const mini: Card[] = [
    { key: "su", icon: <Building2 />, label: "Suppliers", value: fmtN(o.suppliers_total), note: `${fmtN(o.suppliers_verified)} verified · ${fmtN(o.suppliers_pending)} pending`, onClick: () => nav("/admin/suppliers") },
    { key: "pr", icon: <Package />, label: "Products", value: fmtN(o.products_total), note: `${fmtN(o.products_active)} active · ${fmtN(o.products_out)} out of stock`, onClick: () => c.go("inventory") },
    { key: "cs", icon: <Users />, label: "Customers", value: fmtN(o.customers_total), note: `${fmtN(o.customers_active)} active in period`, onClick: () => c.go("customers") },
    { key: "av", icon: <Receipt />, label: "Avg. order value", value: fmtMoney(avg), note: `${fmtN(o.orders_all)} orders all-time`, onClick: () => c.go("orders") },
    { key: "st", icon: <ShieldCheck />, label: "Staff", value: fmtN(o.staff_total), note: `${fmtN(o.staff_active)} active in period`, onClick: () => nav("/admin/staff") },
    { key: "ac", icon: <Activity />, label: "Activity", value: fmtN(o.activity), cur: o.activity, prev: o.activity_prev, onClick: () => nav("/admin/activity") },
  ];
  return (
    <>
      <div className="ix-kpis">
        <Kpi label="Revenue (orders)" icon={<Banknote />} value={fmtMoney(o.revenue)} cur={num(o.revenue)} prev={num(o.revenue_prev)} spark={rev.cv} color="#1479c2" onClick={() => c.go("financial")} />
        <Kpi label="Orders" icon={<ShoppingCart />} value={fmtN(o.orders_total)} cur={num(o.orders_total)} prev={num(o.orders_prev)} spark={ord.cv} color="#12935f" onClick={() => c.go("orders")} />
        <Kpi label="Inquiries" icon={<FileQuestion />} value={fmtN(o.quotes_total)} cur={num(o.quotes_total)} prev={num(o.quotes_prev)} spark={qt.cv} color="#d98a00" onClick={() => c.go("inquiries")} />
        <Kpi label="New customers" icon={<UserPlus />} value={fmtN(o.customers_new)} cur={num(o.customers_new)} prev={num(o.customers_new_prev)} spark={cu.cv} color="#6b4fd8" onClick={() => c.go("customers")} />
      </div>
      <div className="ix-row">
        <Panel title="Revenue" sub={`${c.r.label} · all orders placed, cancelled excluded`} icon={<Banknote />} wide right={<span className="ix-key"><i />This period<i className="p" />Previous</span>}>
          {rev.cur.loading && !rev.cv.length ? <Spin /> : <CompareChart cur={rev.cv} prev={rev.pv} labels={rev.labels} />}
        </Panel>
        <Funnel args={c.args} />
      </div>
      <Cards cards={mini} />
      <div className="ix-row three">
        <TopProducts args={c.args} />
        <Locations args={c.args} />
        <Payments args={c.args} />
      </div>
      <div className="ix-row">
        <Heatmap args={c.args} />
        <Delivery args={c.args} />
      </div>
    </>
  );
}

/** Filters survive switching tabs and leaving Reports, so coming back never resets what you were looking at. */
const kept = new Map<string, Record<string, string>>();
const keep = { tab: "summary", preset: "month" as Preset, cf: "", ct: "" };
function useDrill<T extends Record<string, string>>(init: T) {
  const id = JSON.stringify(Object.keys(init));
  const [f, setFull] = useState<T>(() => ({ ...init, ...(kept.get(id) as Partial<T> | undefined) }));
  const setF = (v: T | ((p: T) => T)) => setFull(p => { const n = typeof v === "function" ? (v as (p: T) => T)(p) : v; kept.set(id, n); return n; });
  const ref = useRef<HTMLDivElement>(null);
  const drill = (patch: Partial<T>) => { setF({ ...init, ...patch }); setTimeout(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); };
  return { f, set: (k: keyof T, v: string) => setF(p => ({ ...p, [k]: v })), drill, ref };
}
const sub = (c: Ctx) => c.r.label;

function Customers({ c }: { c: Ctx }) {
  const { f, set, drill, ref } = useDrill({ type: "" });
  const { data: s, error } = useRpc<Record<string, number>>("report_customer_summary", c.args);
  const cards: Card[] = s ? [
    { key: "a", icon: <Users />, label: "All customers", value: fmtN(s.total), onClick: () => drill({}) },
    { key: "b", icon: <Activity />, label: "Active", value: fmtN(s.active), note: "Last 30 days" },
    { key: "c", icon: <UserPlus />, label: "New", value: fmtN(s.new), note: "First seen in period" },
    { key: "d", icon: <Store />, label: "Wholesale", value: fmtN(s.business), onClick: () => drill({ type: "business" }) },
    { key: "e", icon: <Users />, label: "Retail", value: fmtN(s.retail), onClick: () => drill({ type: "individual" }) },
    { key: "f", icon: <ShoppingCart />, label: "Ordered", value: fmtN(s.ordering), note: `${fmtN(s.repeat)} repeat` },
  ] : [];
  return (
    <>
      <Err msg={error} /><Cards cards={cards} />
      <TrendHero title="New customers" sub={`${c.r.label} compared with the previous period`} metric="new_customers" r={c.r} args={c.args} icon={<UserPlus />} />
      <div className="rp-grid2"><TopCustomers args={c.args} />
        <Box title="Customer mix" icon={<Users />}>{s && <Donut data={[{ label: "Wholesale", value: num(s.business), color: PALETTE[1] }, { label: "Retail", value: num(s.retail), color: PALETTE[0] }]} />}</Box></div>
      <Note>Customers are identified from their real inquiries and orders. Phone numbers are masked unless you hold the sensitive-data permission.</Note>
      <DataTable anchor={ref} title="Customers" fn="report_customers" subtitle={sub(c)} searchHint="Name, phone or email" args={{ ...c.args, p_type: f.type || null }}
        filters={<Select label="Type" value={f.type} onChange={v => set("type", v)} options={[["", "All types"], ["business", "Wholesale"], ["individual", "Retail"]]} />}
        cols={[{ key: "name", label: "Customer" }, { key: "phone", label: "Phone" }, { key: "email", label: "Email" }, { key: "type", label: "Type", get: r => (r.type === "business" ? "Wholesale" : "Retail") }, { key: "quotes", label: "Inquiries" }, { key: "orders", label: "Orders" }, { key: "spent", label: "Spent (ETB)", get: r => num(r.spent) }, { key: "first_seen", label: "First seen", get: r => fmtDate(r.first_seen) }, { key: "last_seen", label: "Last activity", get: r => fmtDate(r.last_seen) }]}
        render={{ type: r => <Badge v={r.type === "business" ? "wholesale" : "retail"} />, spent: r => fmtMoney(r.spent), first_seen: r => fmtDate(r.first_seen), last_seen: r => fmtDate(r.last_seen), email: r => String(r.email || "—") }} />
    </>
  );
}

function Orders({ c }: { c: Ctx }) {
  const { f, set, drill, ref } = useDrill({ stage: "", type: "" });
  const { data: s, error } = useRpc<Record<string, any>>("report_order_summary", c.args);
  const cards: Card[] = s ? [
    { key: "t", icon: <ShoppingCart />, label: "Orders", value: fmtN(s.total), onClick: () => drill({}) },
    { key: "v", icon: <Banknote />, label: "Order value", value: fmtMoney(s.value), note: `${fmtMoney(s.paid)} paid` },
    { key: "p", icon: <Hourglass />, label: "Pending", value: fmtN(s.pending), onClick: () => drill({ stage: "pending" }) },
    { key: "r", icon: <Truck />, label: "Processing", value: fmtN(s.processing), onClick: () => drill({ stage: "processing" }) },
    { key: "c", icon: <ClipboardList />, label: "Completed", value: fmtN(s.completed), onClick: () => drill({ stage: "completed" }) },
    { key: "x", icon: <Undo2 />, label: "Cancelled", value: fmtN(s.cancelled), onClick: () => drill({ stage: "cancelled" }) },
  ] : [];
  return (
    <>
      <Err msg={error} /><Cards cards={cards} />
      <TrendHero title="Orders" sub={`${c.r.label} compared with the previous period`} metric="orders" r={c.r} args={c.args} icon={<ShoppingCart />} />
      <div className="rp-grid2"><OrderSizes args={c.args} />
        <Box title="Status" icon={<ClipboardList />}>{s && <Donut data={slices(s.by_status)} />}</Box>
        <Box title="Retail vs wholesale" icon={<Store />}>{s && <HBars data={[{ label: "Wholesale", value: num(s.wholesale) }, { label: "Retail", value: num(s.retail) }]} />}</Box>
        <Box title="Delivery" icon={<Truck />}>{s && <HBars data={slices(s.delivery)} />}</Box></div>
      <DataTable anchor={ref} title="Orders" fn="report_orders" subtitle={sub(c)} searchHint="Order no. or customer" args={{ ...c.args, p_stage: f.stage || null, p_type: f.type || null }}
        filters={<><Select label="Status" value={f.stage} onChange={v => set("stage", v)} options={[["", "All status"], ["pending", "Pending"], ["processing", "Processing"], ["completed", "Completed"], ["cancelled", "Cancelled"]]} />
          <Select label="Type" value={f.type} onChange={v => set("type", v)} options={[["", "All types"], ["wholesale", "Wholesale"], ["retail", "Retail"]]} /></>}
        cols={[{ key: "order_number", label: "Order" }, { key: "customer_name", label: "Customer" }, { key: "phone", label: "Phone" }, { key: "location", label: "Location" }, { key: "status", label: "Status" }, { key: "order_type", label: "Type" }, { key: "total", label: "Total (ETB)", get: r => num(r.total) }, { key: "paid", label: "Paid (ETB)", get: r => num(r.paid) }, { key: "delivery_status", label: "Delivery", get: r => String(r.delivery_status || "—") }, { key: "created_at", label: "Date", get: r => fmtDateTime(r.created_at) }]}
        render={{ status: r => <Badge v={String(r.status)} />, order_type: r => <Badge v={String(r.order_type)} />, total: r => fmtMoney(r.total), paid: r => fmtMoney(r.paid), delivery_status: r => (r.delivery_status ? <Badge v={String(r.delivery_status)} /> : "—"), created_at: r => fmtDateTime(r.created_at) }} />
    </>
  );
}

function Inquiries({ c }: { c: Ctx }) {
  const { f, set, drill, ref } = useDrill({ status: "", type: "" });
  const { data: s, error } = useRpc<Record<string, any>>("report_inquiry_summary", c.args);
  const cards: Card[] = s ? [
    { key: "t", icon: <FileQuestion />, label: "Inquiries", value: fmtN(s.total), onClick: () => drill({}) },
    { key: "p", icon: <Hourglass />, label: "Awaiting reply", value: fmtN(s.pending), onClick: () => drill({ status: "pending" }) },
    { key: "a", icon: <Receipt />, label: "Answered", value: fmtN(s.answered), onClick: () => drill({ status: "answered" }) },
    { key: "c", icon: <ShoppingCart />, label: "Converted", value: fmtN(s.converted), note: s.total ? `${Math.round((num(s.converted) / num(s.total)) * 100)}% conversion` : undefined, onClick: () => drill({ status: "converted" }) },
    { key: "r", icon: <Undo2 />, label: "Rejected", value: fmtN(s.rejected), onClick: () => drill({ status: "rejected" }) },
    { key: "h", icon: <Activity />, label: "Avg. response", value: s.avg_response_hours == null ? "—" : `${s.avg_response_hours} h` },
  ] : [];
  return (
    <>
      <Err msg={error} /><Cards cards={cards} />
      <TrendHero title="Inquiries" sub={`${c.r.label} compared with the previous period`} metric="quotes" r={c.r} args={c.args} icon={<FileQuestion />} />
      <div className="rp-grid2">
        <Box title="Status" icon={<FileQuestion />}>{s && <Donut data={slices(s.by_status)} />}</Box>
        <Box title="Retail vs wholesale" icon={<Store />}>{s && <HBars data={[{ label: "Wholesale", value: num(s.wholesale) }, { label: "Retail", value: num(s.retail) }]} />}</Box>
        <Box title="Quoted value" icon={<Banknote />}>{s && <div className="rp-big">{fmtMoney(s.value)}</div>}</Box></div>
      <DataTable anchor={ref} title="Inquiries" fn="report_inquiries" subtitle={sub(c)} searchHint="Number, customer or location" args={{ ...c.args, p_status: f.status || null, p_type: f.type || null }}
        filters={<><Select label="Status" value={f.status} onChange={v => set("status", v)} options={[["", "All status"], ["pending", "Awaiting reply"], ["answered", "Answered"], ["new", "New"], ["reviewing", "Reviewing"], ["quoted", "Quoted"], ["accepted", "Accepted"], ["converted", "Converted"], ["rejected", "Rejected"]]} />
          <Select label="Type" value={f.type} onChange={v => set("type", v)} options={[["", "All types"], ["business", "Wholesale"], ["individual", "Retail"]]} /></>}
        cols={[{ key: "quote_number", label: "Inquiry" }, { key: "customer_name", label: "Customer" }, { key: "phone", label: "Phone" }, { key: "location", label: "Location" }, { key: "status", label: "Status" }, { key: "customer_type", label: "Type", get: r => (r.customer_type === "business" ? "Wholesale" : "Retail") }, { key: "items", label: "Items" }, { key: "estimated_total", label: "Estimate (ETB)", get: r => num(r.estimated_total) }, { key: "created_at", label: "Received", get: r => fmtDateTime(r.created_at) }]}
        render={{ status: r => <Badge v={String(r.status)} />, customer_type: r => <Badge v={r.customer_type === "business" ? "wholesale" : "retail"} />, estimated_total: r => fmtMoney(r.estimated_total), created_at: r => fmtDateTime(r.created_at) }} />
    </>
  );
}

function Inventory({ c }: { c: Ctx }) {
  const { f, set, drill, ref } = useDrill({ status: "", category: "" });
  const [cats, setCats] = useState<string[]>([]);
  useEffect(() => { requireSupabase().from("categories").select("name").order("name").then(({ data }) => setCats((data || []).map(x => String(x.name)))); }, []);
  const { data: s, error } = useRpc<Record<string, any>>("report_inventory_summary", c.args);
  const cards: Card[] = s ? [
    { key: "p", icon: <Package />, label: "Active products", value: fmtN(s.products), onClick: () => drill({}) },
    { key: "v", icon: <Banknote />, label: "Stock value", value: fmtMoney(s.stock_value) },
    { key: "l", icon: <Hourglass />, label: "Low stock", value: fmtN(s.low), onClick: () => drill({ status: "low" }) },
    { key: "o", icon: <Undo2 />, label: "Out of stock", value: fmtN(s.out), onClick: () => drill({ status: "out" }) },
    { key: "i", icon: <Boxes />, label: "Units in", value: fmtN(s.units_in), note: "This period" },
    { key: "u", icon: <Truck />, label: "Units out", value: fmtN(s.units_out), note: "This period" },
  ] : [];
  return (
    <>
      <Err msg={error} /><Cards cards={cards} />
      <TrendHero title="Stock movements" sub={`${c.r.label} compared with the previous period`} metric="stock_movements" r={c.r} args={c.args} icon={<Boxes />} />
      <div className="rp-grid2"><StockAlerts />
        <Box title="Stock health" icon={<Package />}>{s && <Donut data={[{ label: "Healthy", value: num(s.ok), color: "#14a37f" }, { label: "Low", value: num(s.low), color: "#e0a030" }, { label: "Out", value: num(s.out), color: "#d9534f" }]} />}</Box>
        <Box title="Movement types" icon={<Boxes />} wide>{s && <HBars data={slices(s.by_type)} />}</Box></div>
      <DataTable anchor={ref} title="Stock levels" fn="report_stock" subtitle="Current stock" searchHint="Product or SKU" args={{ p_status: f.status || null, p_category: f.category || null }}
        filters={<><Select label="Status" value={f.status} onChange={v => set("status", v)} options={[["", "All stock"], ["ok", "Healthy"], ["low", "Low"], ["out", "Out"]]} />
          <Select label="Category" value={f.category} onChange={v => set("category", v)} options={[["", "All categories"], ...cats.map(x => [x, x] as [string, string])]} /></>}
        cols={[{ key: "name", label: "Product" }, { key: "sku", label: "SKU", get: r => String(r.sku || "") }, { key: "category", label: "Category", get: r => String(r.category || "") }, { key: "stock", label: "In stock", get: r => num(r.stock) }, { key: "unit", label: "Unit" }, { key: "reorder_level", label: "Reorder at", get: r => num(r.reorder_level) }, { key: "status", label: "Status" }, { key: "value", label: "Value (ETB)", get: r => num(r.value) }]}
        render={{ status: r => <Badge v={String(r.status)} />, value: r => fmtMoney(r.value), stock: r => fmtN(r.stock), reorder_level: r => fmtN(r.reorder_level) }} />
      <MovementsTable c={c} />
    </>
  );
}
function MovementsTable({ c }: { c: Ctx }) {
  const [type, setType] = useState("");
  return (
    <DataTable title="Stock movements" fn="report_movements" subtitle={sub(c)} searchHint="Product, reference or user" args={{ ...c.args, p_type: type || null }}
      filters={<Select label="Movement" value={type} onChange={setType} options={[["", "All movements"], ["purchase", "Purchase"], ["sale", "Sale"], ["adjustment_in", "Adjustment in"], ["adjustment_out", "Adjustment out"], ["damage", "Damage"], ["return", "Return"]]} />}
      cols={[{ key: "created_at", label: "Date", get: r => fmtDateTime(r.created_at) }, { key: "product", label: "Product" }, { key: "movement_type", label: "Type", get: r => cap(String(r.movement_type)) }, { key: "quantity", label: "Qty", get: r => num(r.quantity) }, { key: "reference", label: "Reference", get: r => String(r.reference || "") }, { key: "by_name", label: "By", get: r => String(r.by_name || "") }, { key: "notes", label: "Notes", get: r => String(r.notes || "") }]}
      render={{ created_at: r => fmtDateTime(r.created_at), movement_type: r => <Badge v={String(r.movement_type)} />, quantity: r => fmtN(r.quantity), reference: r => String(r.reference || "—"), by_name: r => String(r.by_name || "—"), notes: r => String(r.notes || "—") }} />
  );
}

function Financial({ c }: { c: Ctx }) {
  const { f, set, drill, ref } = useDrill({ method: "" });
  const { data: s, error } = useRpc<Record<string, any>>("report_financial_summary", c.args);
  const { data: per } = useRpc<{ bucket: string; revenue: number; collected: number }[]>("report_financial_periods", { ...c.args, p_bucket: c.r.bucket, p_tz: TZ });
  const lbl = (b: string) => (c.r.bucket === "month" ? new Date(b + "T00:00").toLocaleString([], { month: "short" }) : new Date(b + "T00:00").toLocaleDateString([], { month: "short", day: "numeric" }));
  const hasComm = s != null && s.commissions != null;
  const commRef = useRef<HTMLDivElement>(null);
  const { data: bySup } = useRpc<{ supplier_id: string; supplier_name: string; rate: number; units: number; supplier_amount: number; commission: number; supplier_earning: number }[]>("report_commission_suppliers", c.args, hasComm);
  const cards: Card[] = s ? [
    { key: "r", icon: <Banknote />, label: "Completed sales", value: fmtMoney(s.revenue), note: "Finished and paid orders", cur: num(s.revenue), prev: num(s.revenue_prev), onClick: () => drill({}) },
    { key: "c", icon: <Wallet />, label: "Collected", value: fmtMoney(s.collected) },
    { key: "o", icon: <Hourglass />, label: "Outstanding", value: fmtMoney(s.outstanding) },
    { key: "n", icon: <Receipt />, label: "Sales", value: fmtN(s.sales), note: `${fmtMoney(s.average)} average` },
    hasComm
      ? { key: "m", icon: <Percent />, label: "Commissions", value: fmtMoney(s.commissions), note: "On supplier products", onClick: () => commRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }) }
      : { key: "m", icon: <Percent />, label: "Commissions", value: "—", note: "Run the commissions update", muted: true },
    hasComm
      ? { key: "e", icon: <Store />, label: "Supplier earnings", value: fmtMoney(s.supplier_earnings), note: "After commission" }
      : { key: "e", icon: <Store />, label: "Supplier earnings", value: "—", note: "Run the commissions update", muted: true },
    { key: "f", icon: <Undo2 />, label: "Refunds", value: "—", note: "Sales cannot be reversed yet", muted: true },
  ] : [];
  const methods = (s?.by_method || []) as { method: string; count: number; amount: number }[];
  return (
    <>
      <Err msg={error} /><Cards cards={cards} />
      <TrendHero title="Order revenue" sub={`${c.r.label} · all orders placed, cancelled excluded`} metric="revenue" r={c.r} args={c.args} money icon={<Banknote />} />
      <div className="rp-grid2">
        <Receivables args={c.args} />
        <Box title="Completed sales by period" icon={<Banknote />}><LineChart data={(Array.isArray(per) ? per : []).map(p => ({ label: lbl(p.bucket), value: num(p.revenue) }))} fmt={fmtMoney} /></Box>
        <Box title="Collected" icon={<Wallet />}><LineChart bars data={(Array.isArray(per) ? per : []).map(p => ({ label: lbl(p.bucket), value: num(p.collected) }))} fmt={fmtMoney} /></Box>
        <Box title="Payment methods" icon={<Banknote />} wide>{methods.length ? <HBars data={methods.map((m, i) => ({ label: cap(m.method), value: num(m.amount), color: PALETTE[i % PALETTE.length] }))} fmt={fmtMoney} /> : <p className="rp-empty">No sales in this period.</p>}</Box>
      </div>
      {hasComm && Array.isArray(bySup) && (
        <Box title="Commission by supplier" icon={<Percent />} wide>
          {bySup.length ? <HBars data={bySup.filter(x => num(x.commission) > 0).map((x, i) => ({ label: `${x.supplier_name} · ${num(x.rate)}%`, value: num(x.commission), color: PALETTE[i % PALETTE.length] }))} fmt={fmtMoney} /> : <p className="rp-empty">No approved suppliers yet.</p>}
          {bySup.every(x => num(x.commission) === 0) && <p className="rp-empty">No commission earned in this period. Set a supplier's rate in Admin → Suppliers.</p>}
        </Box>
      )}
      <Note>Commission is the supplier's rate applied to the supplier's price on each recorded sale of a supplier product. Refunds are not estimated.</Note>
      <DataTable anchor={ref} title="Sales & payments" fn="report_sales" subtitle={sub(c)} searchHint="Receipt or customer" args={{ ...c.args, p_method: f.method || null }}
        filters={<Select label="Payment" value={f.method} onChange={v => set("method", v)} options={[["", "All payments"], ...methods.map(m => [m.method, cap(m.method)] as [string, string])]} />}
        cols={[{ key: "receipt_number", label: "Receipt" }, { key: "customer_name", label: "Customer" }, { key: "payment_method", label: "Payment", get: r => cap(String(r.payment_method || "other")) }, { key: "total", label: "Total (ETB)", get: r => num(r.total) }, { key: "paid", label: "Paid (ETB)", get: r => num(r.paid) }, { key: "outstanding", label: "Balance (ETB)", get: r => Math.max(0, num(r.total) - num(r.paid)) }, { key: "sold_at", label: "Date", get: r => fmtDateTime(r.sold_at) }]}
        render={{ payment_method: r => <Badge v={String(r.payment_method || "other")} />, total: r => fmtMoney(r.total), paid: r => fmtMoney(r.paid), outstanding: r => fmtMoney(Math.max(0, num(r.total) - num(r.paid))), sold_at: r => fmtDateTime(r.sold_at) }} />
      {hasComm && <Commissions c={c} bySup={Array.isArray(bySup) ? bySup : []} anchor={commRef} />}
    </>
  );
}

function Commissions({ c, bySup, anchor }: { c: Ctx; bySup: { supplier_id: string; supplier_name: string }[]; anchor: React.Ref<HTMLDivElement> }) {
  const [sup, setSup] = useState("");
  return (
    <DataTable anchor={anchor} title="Commissions" fn="report_commissions" subtitle={sub(c)} searchHint="Supplier, product or order" args={{ ...c.args, p_supplier: sup || null }}
      filters={<Select label="Supplier" value={sup} onChange={setSup} options={[["", "All suppliers"], ...bySup.map(x => [x.supplier_id, x.supplier_name] as [string, string])]} />}
      cols={[{ key: "created_at", label: "Date", get: r => fmtDateTime(r.created_at) }, { key: "supplier_name", label: "Supplier" }, { key: "order_number", label: "Order", get: r => String(r.order_number || "") }, { key: "product_name", label: "Product" }, { key: "quantity", label: "Qty", get: r => num(r.quantity) },
        { key: "supplier_unit_price", label: "Supplier price (ETB)", get: r => num(r.supplier_unit_price) }, { key: "rate", label: "Rate %", get: r => num(r.rate) }, { key: "supplier_amount", label: "Supplier amount (ETB)", get: r => num(r.supplier_amount) },
        { key: "commission", label: "Commission (ETB)", get: r => num(r.commission) }, { key: "supplier_earning", label: "Supplier earns (ETB)", get: r => num(r.supplier_earning) }]}
      render={{ created_at: r => fmtDateTime(r.created_at), quantity: r => fmtN(r.quantity), supplier_unit_price: r => fmtMoney(r.supplier_unit_price), rate: r => `${num(r.rate)}%`, supplier_amount: r => fmtMoney(r.supplier_amount), commission: r => fmtMoney(r.commission), supplier_earning: r => fmtMoney(r.supplier_earning), order_number: r => String(r.order_number || "—") }} />
  );
}

function Soon({ t }: { t: Tab }) {
  return <div className="panel rp-soon">{t.icon}<b>{t.label}</b><p>Arrives in the next reports update.</p></div>;
}

export default function Reports() {
  const [tab, setTabRaw] = useState(keep.tab);
  const [preset, setPresetRaw] = useState<Preset>(keep.preset);
  const [cf, setCfRaw] = useState(keep.cf), [ct, setCtRaw] = useState(keep.ct);
  const setTab = (v: string) => { keep.tab = v; setTabRaw(v); };
  const setPreset = (v: Preset) => { keep.preset = v; setPresetRaw(v); };
  const setCf = (v: string) => { keep.cf = v; setCfRaw(v); };
  const setCt = (v: string) => { keep.ct = v; setCtRaw(v); };
  const r = useMemo(() => rangeFor(preset, cf, ct), [preset, cf, ct]);
  const args = useMemo(() => ({ p_from: iso(r.from), p_to: iso(r.to) }), [r]);
  const c: Ctx = { r, args, go: setTab };
  const cur = TABS.find(t => t.key === tab)!;
  const tabsRef = useRef<HTMLDivElement>(null);
  const rl = useRL();
  const [nonce, setNonce] = useState(0);
  const updated = useMemo(() => new Date().toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }), [nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  // The highlight glides to the chosen tab; on phones the tab bar scrolls to keep it in view.
  useLayoutEffect(() => {
    const bar = tabsRef.current; const on = bar?.querySelector<HTMLElement>("button.on");
    if (!bar || !on) return;
    bar.style.setProperty("--tx", `${on.offsetLeft}px`); bar.style.setProperty("--tw", `${on.offsetWidth}px`);
    const l = on.offsetLeft - 16, r = on.offsetLeft + on.offsetWidth + 16;
    if (l < bar.scrollLeft) bar.scrollTo({ left: Math.max(0, l), behavior: "smooth" });
    else if (r > bar.scrollLeft + bar.clientWidth) bar.scrollTo({ left: r - bar.clientWidth, behavior: "smooth" });
  }, [tab]);
  const body = cur.soon ? <Soon t={cur} /> : tab === "summary" ? <Summary c={c} updated={updated} /> : tab === "profit" ? <Profit c={c} /> : tab === "statements" ? <Statements c={c} /> : tab === "compare" ? <Compare /> : tab === "team" ? <Team c={c} /> : tab === "groups" ? <Groups c={c} /> : tab === "overview" ? <Overview c={c} /> : tab === "customers" ? <Customers c={c} /> : tab === "suppliers" ? <Suppliers c={c} /> : tab === "products" ? <Products c={c} /> : tab === "couriers" ? <Couriers c={c} /> : tab === "audit" ? <Audit c={c} /> : tab === "market" ? <Market c={c} /> : tab === "orders" ? <Orders c={c} /> : tab === "inquiries" ? <Inquiries c={c} /> : tab === "inventory" ? <Inventory c={c} /> : <Financial c={c} />;
  return (
    <div className="rp-printroot">
      <div className="rp-printhead"><b>Ashawa Online</b><span>{tr("report", rl)} · {cur.label} · {periodLabel(r.label, rl)}</span><small>{tr("generated", rl)} {updated}</small></div>
      <header className="rp-hero">
        <div className="rp-hero-top">
          <div><small className="rp-eyebrow">Analytics</small><h1>Reports &amp; Analytics</h1><p>{r.label} · updated {updated}</p></div>
          <div className="rp-tools rp-noprint">
            <label className="rp-langpick" title={tr("language", rl)}><Globe /><select value={rl} onChange={e => setRL(e.target.value as "en" | "so" | "am")} aria-label={tr("language", rl)}>{RLANGS.map(x => <option key={x.code} value={x.code}>{x.label}</option>)}</select></label>
            <SavedViews tab={tab} tabLabel={cur.label} preset={preset} cf={cf} ct={ct} onApply={v => { if (TABS.some(t => t.key === v.tab)) setTab(v.tab); setPreset(v.preset); setCf(v.cf); setCt(v.ct); }} />
            <button type="button" onClick={() => setNonce(n => n + 1)} title="Reload the numbers"><RefreshCw />Refresh</button>
            <button type="button" onClick={() => window.print()} title="Print or save as PDF"><Printer />Print / PDF</button>
          </div>
          {!cur.soon && tab !== "compare" && tab !== "groups" && <DateBar preset={preset} setPreset={setPreset} cf={cf} ct={ct} setCf={setCf} setCt={setCt} label={r.label} />}
        </div>
      <div className="rp-tabs rp-noprint" role="tablist" ref={tabsRef}><i className="rp-tab-pill" aria-hidden="true" />{TABS.map(t => <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? "on" : ""} onClick={() => setTab(t.key)}>{t.icon}<span>{t.label}</span></button>)}</div>
      </header>
      <WhatChanged key={"w" + nonce} tab={tab} args={args} r={r} />
      <div key={tab + nonce} className="rp-body">{body}</div>
    </div>
  );
}
