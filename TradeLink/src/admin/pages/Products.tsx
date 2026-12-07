import { useState } from "react";
import { ChevronDown, Package, Plus, Search } from "lucide-react";
import { money } from "../../lib/format";
import { photoUrl, type Product } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { ProductModal } from "../modals";
import "./orders.css";

/** Supplier products have no counted stock: the supplier's In stock switch is the stock. */
const bySupplier = (p: Product) => !!p.supplier_product_id;
const low = (p: Product) => !bySupplier(p) && Number(p.reorder_level) > 0 && Number(p.stock_quantity) <= Number(p.reorder_level);
const TABS: [string, string, (p: Product) => boolean][] = [
  ["all", "All", () => true],
  ["active", "Active", p => p.active],
  ["off", "Off", p => !p.active],
  ["low", "Low stock", p => !bySupplier(p) && (low(p) || Number(p.stock_quantity) <= 0)],
];
const AUD: Record<string, string> = { b2b: "Wholesale only", b2c: "Retail only", both: "Wholesale and retail" };

/** Same quiet list as Orders, Inventory and Payments: header, tabs with counts, one row per product, details on tap. */
export default function Products() {
  const { products, can, search } = useAdmin();
  const [modal, setModal] = useState<{ editing: Product | null } | null>(null);
  const [tab, setTab] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const canEdit = can("products.edit");
  const s = search.toLowerCase();
  const match = (p: Product, k: string) => TABS.find(t => t[0] === k)![2](p);
  const count = (k: string) => products.filter(p => match(p, k)).length;
  const rows = products.filter(p => match(p, tab) && `${p.name} ${p.category} ${p.sku || ""} ${p.brand || ""}`.toLowerCase().includes(s));

  return (
    <div className="ord prd">
      <header className="ord-h act">
        <div><h1>Products</h1><p>Add, update and manage your catalogue, prices and stock.</p></div>
        {canEdit && <button className="ord-b main" onClick={() => setModal({ editing: null })}><Plus size={15} /> Add product</button>}
      </header>
      <nav className="ord-tabs" aria-label="Product status">
        {TABS.map(([k, label]) => <button key={k} className={tab === k ? "on" : ""} aria-pressed={tab === k} onClick={() => setTab(k)}>{label}<span>{count(k)}</span></button>)}
      </nav>
      {rows.length === 0 ? (
        <div className="ord-empty"><Package size={26} /><b>{products.length ? "No products match" : "No products yet"}</b>{search && <small><Search size={13} /> Search: {search}</small>}</div>
      ) : (
        <div className="ord-table" role="table" aria-label="Products">
          <div className="ord-row head" role="row"><span>Product</span><span>Category</span><span>Pack</span><span className="r">Price</span><span className="r">In stock</span><span>Status</span><span /></div>
          {rows.map(p => {
            const isOpen = open === p.id;
            const img = photoUrl(p.image_url);
            const stock = Number(p.stock_quantity);
            const lvl = bySupplier(p) ? null : stock <= 0 ? { label: "Out of stock", dot: "red" } : low(p) ? { label: "Low", dot: "amber" } : null;
            const st = !p.active ? { label: "Off", dot: "grey" } : lvl ?? { label: "Active", dot: "green" };
            const retail = Number(p.retail_price), sale = p.sale_price != null ? Number(p.sale_price) : 0;
            return (
              <div key={p.id} className={`ord-item${isOpen ? " open" : ""}`} role="rowgroup">
                <div className="ord-row" role="row">
                  <button className="prd-pb" onClick={() => setOpen(isOpen ? null : p.id)} aria-expanded={isOpen} aria-label={`Details of ${p.name}`}>
                    <span className="prd-th">{img ? <img src={img} alt="" loading="lazy" /> : <Package size={20} />}</span>
                    <span className="ord-cu"><b>{p.name}</b><small>{p.sku || "No SKU"}</small></span>
                    <ChevronDown size={15} />
                  </button>
                  <span className="ord-dt prd-cat">{p.category || "—"}</span>
                  <span className="ord-dt prd-pk">{p.package_size || "—"}</span>
                  <span className="ord-am r prd-pr"><b>{p.wholesale_price ? money(p.wholesale_price) : "Set price"}</b>{retail > 0 && <small>Retail {money(retail)}</small>}</span>
                  <span className="ord-am r prd-sk"><b>{bySupplier(p) ? "In stock" : `${p.stock_quantity} ${p.unit}`}</b></span>
                  <span className={`ord-st ${st.dot}`}><i />{st.label}</span>
                  <span className="ord-ac">{canEdit && <button className="ord-b main" onClick={() => setModal({ editing: p })} aria-label={`Edit ${p.name}`}>Edit</button>}</span>
                </div>
                {isOpen && (
                  <dl className="ord-more">
                    <div><dt>Category</dt><dd>{p.category || "—"}</dd></div>
                    <div><dt>Brand</dt><dd>{p.brand || "—"}</dd></div>
                    <div><dt>Sold to</dt><dd>{AUD[p.audience] ?? "—"}</dd></div>
                    <div><dt>Wholesale price</dt><dd>{p.wholesale_price ? `${money(p.wholesale_price)} per ${p.unit}` : "Not set"}</dd></div>
                    <div><dt>Retail price</dt><dd>{retail > 0 ? money(retail) : "—"}{sale > 0 ? ` · sale ${money(sale)}` : ""}</dd></div>
                    <div><dt>Minimum order</dt><dd>{p.min_order_quantity} {p.unit}</dd></div>
                    <div><dt>Reorder at</dt><dd>{Number(p.reorder_level) > 0 ? `${p.reorder_level} ${p.unit}` : "—"}</dd></div>
                    <div className="wide"><dt>Description</dt><dd>{p.description || "—"}</dd></div>
                  </dl>)}
              </div>);
          })}
        </div>)}
      {modal && <ProductModal editing={modal.editing} onClose={() => setModal(null)} />}
    </div>
  );
}
