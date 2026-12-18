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

/** On phones and tablets the shop is always laid out as a 500 px wide screen, then scaled to fit: smaller than 500 shrinks it, wider zooms it up, so it looks the same on every device.
 *  (Desktop browsers ignore this and keep the full-width layout.) Staff, supplier and sign-in pages keep the normal size. The width (500) is set in index.html. */
function ShopScale() {
  const { pathname } = useLocation();
  useEffect(() => {
    const staff = /^\/(admin|supplier|login|set-password)(\/|$)/.test(pathname);
    const w = window as unknown as { __shopScaled?: boolean; __shopFluid?: boolean };
    const fluid = !!w.__shopFluid;
    const want = !staff && !fluid;
    document.documentElement.classList.toggle("fluid", !staff && fluid);
    // The page opened in the other mode (for example shop, then sign in): a browser only applies a new viewport cleanly on a fresh load.
    if (w.__shopScaled !== undefined && w.__shopScaled !== want) window.location.reload();
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <ShopScale />
      <EmailLinkGate />
      <ActAsBanner />
      <Suspense fallback={<div className="loading-screen"><Brand /><p>Loading SuqLink…</p></div>}>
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
