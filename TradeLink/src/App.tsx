import { lazy, Suspense, useEffect, useRef } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { track } from "./lib/track";
import { Brand } from "./components/Brand";
import { AuthProvider, useAuth } from "./lib/auth";
import { arrivedFromEmailLink } from "./lib/supabase";
import PublicHome from "./pages/PublicHome";
import Login from "./pages/Login";
import SetPassword from "./pages/SetPassword";
import { SiteGate } from "./lib/siteControls";
import { ActAsBanner } from "./lib/viewAs";
import { MaintenanceGate, SeoHead } from "./lib/SiteChrome";

// The admin workspace (and its charts) is only downloaded by people who sign in.
import NavEnhance from "./ux/NavEnhance";
import CommandMenu from "./ux/CommandMenu";
import { ToastHost } from "./ux/toast";
const AdminLayout = lazy(() => import("./admin/AdminLayout"));
// The fashion storefront is its own chunk, so the main shop never downloads it.
const SupplierRegister = lazy(() => import("./pages/supplier/Register"));
const SupplierPortal = lazy(() => import("./pages/supplier/Portal"));
const Clothing = lazy(() => import("./pages/clothing/Clothing"));
const IndustryStore = lazy(() => import("./pages/industry/IndustryStore"));
const Checkout = lazy(() => import("./pages/checkout/Checkout"));
const Order = lazy(() => import("./pages/checkout/Order"));
const Account = lazy(() => import("./pages/checkout/Account"));
const Help = lazy(() => import("./pages/checkout/Help"));
const ContentPage = lazy(() => import("./pages/ContentPage"));

/** Invite and reset emails land on the site root; send those visitors to choose a password first. */
function EmailLinkGate() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const done = useRef(false);
  useEffect(() => {
    if (arrivedFromEmailLink && !loading && session && !done.current) { done.current = true; navigate("/set-password", { replace: true }); }
  }, [loading, session, navigate]);
  return null;
}

/** The shop uses the phone's real width. Marks shop pages with the "fluid" class (set before the page draws in index.html, kept right here when moving between shop and staff pages without a reload). Staff, supplier and sign-in pages do not get it. */
function ShopLayout() {
  const { pathname } = useLocation();
  useEffect(() => {
    const staff = /^\/(admin|supplier|login|set-password)(\/|$)/.test(pathname);
    document.documentElement.classList.toggle("fluid", !staff);
  }, [pathname]);
  return null;
}

/** Gives the pages that have no title of their own a clear browser tab title; pages that set their own (products, content pages) are left alone. */
const PAGE_TITLES: [RegExp, string][] = [
  [/^\/checkout/, "Checkout"], [/^\/order\//, "Your order"], [/^\/account/, "My orders"], [/^\/help/, "Help"],
  [/^\/login/, "Sign in"], [/^\/set-password/, "Choose a password"], [/^\/supplier\/register/, "Become a supplier"],
];
function PageTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const hit = PAGE_TITLES.find(([re]) => re.test(pathname));
    if (hit) document.title = `${hit[1]} · Ashawa Online`;
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <ShopLayout />
      <PageTitle />
      <NavEnhance />
      <CommandMenu />
      <ToastHost />
      <EmailLinkGate />
      <ActAsBanner />
      <Suspense fallback={<div className="loading-screen"><Brand /><p>Loading Ashawa Online…</p></div>}>
        <SeoHead />
        <MaintenanceGate>
        <Routes>
          <Route path="/" element={<SiteGate site="marketplace"><PublicHome /></SiteGate>} />
          <Route path="/clothing/*" element={<SiteGate site="clothing"><Clothing /></SiteGate>} />
          <Route path="/industry/:id" element={<IndustryStore />} />
          <Route path="/supplier/register" element={<SiteGate site="supplier"><SupplierRegister /></SiteGate>} />
          <Route path="/supplier/*" element={<SiteGate site="supplier"><SupplierPortal /></SiteGate>} />
          <Route path="/p/:slug" element={<ContentPage />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/order/:number" element={<Order />} />
          <Route path="/account" element={<Account />} />
          <Route path="/help" element={<Help />} />
          <Route path="/login" element={<Login />} />
          <Route path="/set-password" element={<SetPassword />} />
          <Route path="/admin/*" element={<AdminLayout />} />
          <Route path="*" element={<NotFoundRedirect />} />
        </Routes>
        </MaintenanceGate>
      </Suspense>
    </AuthProvider>
  );
}

/** Unknown addresses still go to the homepage, but the path is counted (anonymously) so staff can see broken links. */
function NotFoundRedirect() {
  const { pathname } = useLocation();
  useEffect(() => { track("not_found", { term: pathname }); }, [pathname]);
  return <Navigate to="/" replace />;
}
