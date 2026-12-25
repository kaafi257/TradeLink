import "./driver/driverSkin.css";
import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Bell, Check, Globe, LogOut, Menu, Palette, PanelLeftClose, PanelLeftOpen, Search, ChevronDown } from "lucide-react";
import { Brand } from "../components/Brand";
import { useAuth } from "../lib/auth";
import { supabase, type Role } from "../lib/supabase";
import "./admin.css";
import "./adminPages.css";
import "../appThemes.css";
import ThemePicker from "../components/ThemePicker";
import NotificationBell from "./NotificationBell";
import NotificationsPage from "./pages/NotificationsPage";
import MfaGate from "../components/MfaGate";
import NotifyWatcher from "../components/NotifyWatcher";
import { AdminDataProvider, useAdmin } from "./AdminData";
import { LEGACY_GROUP, LEGACY_GROUPS, NAV, NAV_GROUPS, allowed, currentItem } from "./nav";
import Dashboard from "./pages/Dashboard";
import Products from "./pages/Products";
import Quotations from "./pages/Quotations";
import SalesPage from "./pages/Sales";
import Orders from "./pages/Orders";
import Deliveries from "./pages/Deliveries";
import Staff from "./pages/Staff";
import Todo from "./pages/Todo";
import HR from "./pages/HR";
import MyProfile from "./pages/MyProfile";
import StaffReports from "./pages/StaffReports";
import ControlCenter from "./pages/ControlCenter";
import Inventory from "./pages/Inventory";
const loadReports = () => import("./pages/Reports");
const Reports = lazy(loadReports);
import Customers from "./pages/Customers";
import Categories from "./pages/Categories";
import SupplierHub from "./pages/SupplierHub";
import Communication from "./pages/Communication";
import ActivityLog from "./pages/ActivityLog";
import SettingsPage from "./pages/Settings";
import Payments from "./pages/Payments";
import CommissionRates from "./pages/CommissionRates";
import Returns from "./pages/Returns";
import MarketingHub from "./marketing/MarketingHub";
import ReviewsPage from "./pages/ReviewsPage";
import Website from "./pages/Website";
import Support from "./pages/Support";

function Screen({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="login-screen"><div className="login-card">
      <Brand /><div className="login-heading"><h1>{title}</h1><p>{text}</p></div>{children}
    </div></div>
  );
}

/** A page that throws no longer blanks the whole admin: the menu stays and the person can retry. */
class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.error("Admin page error", e); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="empty-state" role="alert"><h3>This page could not load</h3><p>Please try again. Your data is safe.</p><button className="primary-button" onClick={() => this.setState({ failed: false })}>Try again</button></div>;
  }
}

function Guard({ role, roles, children }: { role: Role; roles: Role[]; children: ReactNode }) {
  return roles.includes(role) ? <>{children}</> : <Navigate to="/admin" replace />;
}

/** A newer page is open to whoever has been granted its permission (the owner always has it). */
function PermGuard({ perm, children }: { perm: string; children: ReactNode }) {
  const { can, loading } = useAdmin();
  if (loading) return <div className="page-skel" aria-busy="true"><i /><i /><i /></div>;
  return can(perm) ? <>{children}</> : <Navigate to="/admin" replace />;
}

/** Commissions now live inside Payments for anyone who can open it; people with only the commission permission keep the standalone page. */
function CommissionsHome() {
  const { can } = useAdmin();
  return can("payments.view") ? <Navigate to="/admin/payments?side=commissions" replace /> : <CommissionRates />;
}

function Shell() {
  const { profile, search, setSearch, newQuoteCount, notice, can, loading } = useAdmin();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [mobileNav, setMobileNav] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const [collapsed, setCollapsed] = useState(() => {
    try { const v = localStorage.getItem("tl-admin-collapsed"); if (v !== null) return v === "1"; } catch { /* storage blocked */ }
    return typeof window !== "undefined" && window.matchMedia("(min-width:901px) and (max-width:1100px)").matches;   // tablets start as a slim rail
  });
  const [wide, setWide] = useState(() => typeof window === "undefined" || window.matchMedia("(min-width:901px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(min-width:901px)");
    const on = () => setWide(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const toggleMenu = () => {
    if (!wide) { setMobileNav(o => !o); return; }
    setCollapsed(c => { const n = !c; try { localStorage.setItem("tl-admin-collapsed", n ? "1" : "0"); } catch { /* storage blocked */ } return n; });
  };
  const role = profile.role;
  const current = currentItem(pathname);
  const visible = NAV.filter(item => allowed(item, role, can, !!profile.super));
  const displayName = profile.full_name || profile.email;

  // Menu groups stay open until the person closes them, and the choice is remembered. The group of the page you are on opens when you arrive.
  const [openG, setOpenG] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem("tl-admin-open") || "{}") as Record<string, boolean>; } catch { return {}; } });
  const saveG = (n: Record<string, boolean>) => { try { localStorage.setItem("tl-admin-open", JSON.stringify(n)); } catch { /* storage blocked */ } return n; };
  const folds = !!profile.super;   // the foldable groups are the super admin's menu; everyone else keeps the five open groups
  const groupsList: string[] = folds ? NAV_GROUPS : LEGACY_GROUPS;
  const groupOf = (i: { path: string; group: string }) => (folds ? i.group : LEGACY_GROUP[i.path]);
  const isOpen = (g: string) => !folds || (collapsed && wide) || openG[g] === true;
  useEffect(() => { if (folds && current && openG[current.group] === undefined) setOpenG(o => saveG({ ...o, [current.group]: true })); }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new page closes the drawer and the phone search row.
  useEffect(() => { setMobileNav(false); setSearchOpen(false); }, [pathname]);
  // A single marker glides to the current page instead of jumping between rows.
  const placeMarker = useCallback(() => {
    const nav = navRef.current; if (!nav) return;
    const on = nav.querySelector<HTMLElement>("a.selected");
    nav.style.setProperty("--mk-o", on ? "1" : "0");
    if (on) { nav.style.setProperty("--mk-y", `${on.offsetTop}px`); nav.style.setProperty("--mk-h", `${on.offsetHeight}px`); }
  }, []);
  useLayoutEffect(() => { placeMarker(); }, [pathname, role, wide, collapsed, visible.length, openG, placeMarker]);
  useEffect(() => {
    window.addEventListener("resize", placeMarker);
    return () => window.removeEventListener("resize", placeMarker);
  }, [placeMarker]);
  // Warm the Reports bundle while the browser is idle so opening it never shows a blank page.
  useEffect(() => {
    if (!["owner", "manager"].includes(role)) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    const id = w.requestIdleCallback ? w.requestIdleCallback(() => void loadReports()) : window.setTimeout(() => void loadReports(), 1500);
    return () => { if (!w.requestIdleCallback) window.clearTimeout(id); };
  }, [role]);
  // Escape closes the drawer.
  useEffect(() => {
    if (!mobileNav) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMobileNav(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileNav]);
  useEffect(() => { if (searchOpen) searchRef.current?.focus(); }, [searchOpen]);

  const g = (roles: Role[], el: ReactNode) => <Guard role={role} roles={roles}>{el}</Guard>;
  // A page the owner can show or hide in Settings: opened only while the role is allowed to see it in the menu.
  const gm = (path: string, el: ReactNode) => { if (loading) return <div className="page-skel" aria-busy="true"><i /><i /><i /></div>; const it = NAV.find(n => n.path === path); return it && !allowed(it, role, can, !!profile.super) ? <Navigate to="/admin" replace /> : <>{el}</>; };

  return (
    <div className={`admin-layout${role === "delivery" ? " is-driver" : ""}${collapsed && wide ? " collapsed" : ""}${mobileNav ? " nav-open" : ""}`}>
      <aside id="admin-sidebar" className={`sidebar ${mobileNav ? "show" : ""}`}>
        <div className="sidebar-brand"><Brand light /></div>
        <nav className="side-nav" aria-label="Admin navigation" ref={navRef} onTransitionEnd={e => { if ((e.target as HTMLElement).classList.contains("nav-items")) placeMarker(); }}>
          <i className="nav-marker" aria-hidden="true" />
          {visible.filter(i => i.pinned).map(item => {
            const Icon = item.icon;
            return (
              <NavLink key={item.path} to={item.path} className={({ isActive }) => `nav-pinned${isActive ? " selected" : ""}`} title={collapsed && wide ? item.label : undefined} onClick={() => setMobileNav(false)}>
                <Icon size={18} /><span>{item.label}</span>
              </NavLink>);
          })}
          {groupsList.map(group => {
            const items = visible.filter(i => groupOf(i) === group && !i.pinned);
            if (!items.length) return null;
            return (
              <div className="nav-group" key={group} role="group" aria-label={group}>
                {folds ? (
                  <button type="button" className="nav-group-title" aria-expanded={isOpen(group)} aria-controls={`ng-${group}`} onClick={() => setOpenG(v => saveG({ ...v, [group]: !isOpen(group) }))}>
                    <span>{group}</span><ChevronDown size={14} aria-hidden="true" />
                  </button>
                ) : <p className="nav-group-title">{group}</p>}
                <div className={`nav-items${isOpen(group) ? " open" : ""}`} id={`ng-${group}`}><div>
                {items.map(item => {
                  const Icon = item.icon;
                  return (
                    <NavLink key={item.path} to={item.path} end={item.end} className={({ isActive }) => (isActive ? "selected" : "")} title={collapsed && wide ? item.label : undefined}
                      onClick={() => setMobileNav(false)} onMouseEnter={item.path === "/admin/reports" ? () => void loadReports() : undefined} onFocus={item.path === "/admin/reports" ? () => void loadReports() : undefined}>
                      <Icon size={18} /><span>{item.label}</span>
                    </NavLink>
                  );
                })}
                </div></div>
              </div>
            );
          })}
        </nav>
        <div className="side-theme"><span><Palette size={16} /><em>Theme</em></span><ThemePicker /></div>
        <div className="sidebar-user">
          <div className="avatar">{displayName.slice(0, 1).toUpperCase()}</div>
          <div><b>{displayName}</b><small>{profile?.super ? "Super admin" : role}</small></div>
        </div>
        {role !== "supplier" && role !== "delivery" && <a className="logout-button" href="/" target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}><Globe size={18} /><span>View website</span></a>}
        <button className="logout-button" onClick={() => void signOut().then(() => navigate("/"))}><LogOut size={18} /><span>Log out</span></button>
      </aside>

      <div className="admin-main">
        <button className={`scrim ${mobileNav ? "on" : ""}`} aria-label="Close menu" onClick={() => setMobileNav(false)} />
        <header className={`admin-topbar${searchOpen ? " search-open" : ""}`}>
          <button className="mobile-menu" aria-label={wide ? (collapsed ? "Expand menu" : "Collapse menu") : "Open menu"} aria-controls="admin-sidebar" aria-expanded={wide ? !collapsed : mobileNav} onClick={toggleMenu}>
            {wide ? (collapsed ? <PanelLeftOpen /> : <PanelLeftClose />) : <Menu />}
          </button>
          <h2 className="topbar-title">{current?.label ?? "Dashboard"}</h2>
          <div className="global-search"><Search size={19} /><input ref={searchRef} aria-label="Search this page" placeholder="Search this page…" value={search} onChange={e => setSearch(e.target.value)} /></div>
          <div className="top-actions">
            <button className="mobile-search" aria-label="Search this page" aria-expanded={searchOpen} onClick={() => setSearchOpen(o => !o)}><Search size={19} /></button>
            <NotifyWatcher />
            <NotificationBell role={role} />
            <div className="user-menu">
              <div className="avatar">{(displayName || "A").slice(0, 1).toUpperCase()}</div>
              <div><b>{displayName}</b><small>{profile?.super ? "Super admin" : role}</small></div>
            </div>
          </div>
        </header>

        <main className="admin-content dash-glass">
          <PageBoundary key={pathname}><Suspense fallback={<div className="page-skel" aria-busy="true"><i /><i /><i /></div>}><Routes>
            <Route index element={role === "delivery" || role === "dispatcher" ? <Navigate to="/admin/deliveries" replace /> : role === "marketing" ? <Navigate to="/admin/marketing" replace /> : role === "finance" ? <Navigate to="/admin/payments" replace /> : <Dashboard />} />
            <Route path="control" element={profile.super ? <ControlCenter /> : <Navigate to="/admin" replace />} />
            <Route path="products" element={gm("/admin/products", <Products />)} />
            <Route path="categories" element={gm("/admin/categories", <Categories />)} />
            <Route path="suppliers" element={<SupplierHub />} />
            <Route path="supplier-ops" element={<Navigate to="/admin/suppliers?tab=operations" replace />} />
            <Route path="quotations" element={gm("/admin/quotations", <Quotations />)} />
            <Route path="orders" element={gm("/admin/orders", <Orders />)} />
            <Route path="deliveries" element={gm("/admin/deliveries", <Deliveries />)} />
            <Route path="sales" element={gm("/admin/sales", <SalesPage />)} />
            <Route path="todo" element={<Todo />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="staff" element={gm("/admin/staff", <Staff />)} />
            <Route path="hr" element={g(["owner"], <HR />)} />
            <Route path="me" element={<MyProfile />} />
            <Route path="my-reports" element={<StaffReports />} />
            <Route path="inventory" element={gm("/admin/inventory", <Inventory />)} />
            <Route path="reports" element={gm("/admin/reports", <Reports />)} />
            <Route path="communication" element={gm("/admin/communication", <Communication />)} />
            <Route path="customers" element={gm("/admin/customers", <Customers />)} />
            <Route path="activity" element={gm("/admin/activity", <ActivityLog />)} />
            <Route path="settings" element={gm("/admin/settings", <SettingsPage />)} />
            <Route path="payments" element={<PermGuard perm="payments.view"><Payments /></PermGuard>} />
            <Route path="commissions" element={<PermGuard perm="commissions.manage"><CommissionsHome /></PermGuard>} />
            <Route path="returns" element={<PermGuard perm="returns.manage"><Returns /></PermGuard>} />
            <Route path="verification" element={<Navigate to="/admin/suppliers?tab=verification" replace />} />
            <Route path="banners" element={<Navigate to="/admin/marketing?view=sizes" replace />} />
            <Route path="marketing" element={<PermGuard perm="marketing.manage"><MarketingHub /></PermGuard>} />
            <Route path="reviews" element={<PermGuard perm="reviews.moderate"><ReviewsPage /></PermGuard>} />
            <Route path="website" element={<PermGuard perm="website.manage"><Website /></PermGuard>} />
            <Route path="support" element={<PermGuard perm="support.manage"><Support /></PermGuard>} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Routes></Suspense></PageBoundary>
        </main>
        <footer className="admin-footer"><small>© {new Date().getFullYear()} Ashawa Online Food Wholesale</small></footer>
      </div>
      {notice && <div className="toast" role="status"><Check size={17} />{notice}</div>}
    </div>
  );
}

/** Signing in is not enough: the user must also have an active staff profile. */
export default function AdminLayout() {
  const { loading, session, profile, profileError, signOut } = useAuth();
  if (loading) return <div className="loading-screen"><Brand /><p>Loading Ashawa Online…</p></div>;
  if (!supabase || !session) return <Navigate to="/login" replace />;
  if (profile?.role === "supplier") return <Navigate to="/supplier" replace />;   // suppliers have their own portal
  if (!profile || !profile.active) {
    return (
      <Screen title="No access yet" text="Your account is signed in, but it has not been activated for the Ashawa Online workspace. Ask the owner to give you access.">
        {profileError && <p className="form-error" role="alert">Technical detail: {profileError}</p>}
        <button className="btn green wide" onClick={() => void signOut()}>Sign out</button>
      </Screen>
    );
  }
  return <MfaGate><AdminDataProvider profile={profile}><Shell /></AdminDataProvider></MfaGate>;
}
