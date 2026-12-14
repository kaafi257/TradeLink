import { MessageSquareText,
  Activity as ActivityIcon, BadgeCheck, Boxes, Box, Building2, ChartNoAxesCombined, ClipboardList, FileText, Globe, HandCoins, Headset, Layers, MessageCircle, Home, Megaphone,
  ListChecks, Percent, Receipt, RotateCcw, Settings, Star, LayoutDashboard, Truck, Users, Wallet,
  Bell,
} from "lucide-react";
import type { Role } from "../lib/supabase";

export type NavGroup = "Home" | "Sell" | "Catalogue" | "Money" | "Customers" | "Website" | "Team" | "Insights";
export const NAV_GROUPS: NavGroup[] = ["Home", "Sell", "Catalogue", "Money", "Customers", "Website", "Team", "Insights"];

/**
 * A page is shown to a role listed in `roles`, or (when `perm` is set) to anyone whose role has been granted that permission in Settings.
 * Pages with only `perm` are the newer finance, trust and engagement tools: the owner always has them and decides who else does.
 */
export type NavItem = { path: string; label: string; icon: typeof Home; group: NavGroup; roles: Role[] | "all"; perm?: string; hideWith?: string; pinned?: boolean; end?: boolean; superOnly?: boolean };

/** Mirrors the database row-level security, so people only see pages their role can actually use. */
export const NAV: NavItem[] = [
  { path: "/admin", label: "Dashboard", icon: Home, group: "Home", roles: ["owner", "manager", "sales", "inventory", "staff"], end: true },
  { path: "/admin/todo", label: "To do", icon: ListChecks, group: "Home", roles: ["owner", "manager", "sales", "inventory", "finance"], perm: "payments.verify" },
  { path: "/admin/notifications", label: "Notifications", icon: Bell, group: "Home", roles: "all" },
  { path: "/admin/me", label: "My profile", icon: BadgeCheck, group: "Home", roles: "all" },
  { path: "/admin/my-reports", label: "Staff reports", icon: MessageSquareText, group: "Team", roles: "all" },
  { path: "/admin/control", label: "Control Center", icon: LayoutDashboard, group: "Insights", roles: [], superOnly: true, pinned: true },
  { path: "/admin/reports", label: "Reports & Analytics", icon: ChartNoAxesCombined, group: "Insights", roles: ["owner", "manager"] },
  { path: "/admin/activity", label: "Activity Log", icon: ActivityIcon, group: "Insights", roles: ["owner", "manager"] },

  { path: "/admin/products", label: "Products", icon: Box, group: "Catalogue", roles: ["owner", "manager", "sales", "inventory"] },
  { path: "/admin/categories", label: "Categories", icon: Layers, group: "Catalogue", roles: ["owner", "manager", "inventory"] },
  { path: "/admin/suppliers", label: "Suppliers", icon: Building2, group: "Catalogue", roles: ["owner", "manager", "inventory"], perm: "verification.manage" },
  { path: "/admin/quotations", label: "Quotations", icon: FileText, group: "Sell", roles: ["owner", "manager", "sales"] },
  { path: "/admin/orders", label: "Orders", icon: ClipboardList, group: "Sell", roles: ["owner", "manager", "sales", "finance"] },
  { path: "/admin/deliveries", label: "Deliveries", icon: Truck, group: "Sell", roles: ["owner", "manager", "sales", "delivery", "dispatcher", "finance"] },
  { path: "/admin/inventory", label: "Inventory", icon: Boxes, group: "Catalogue", roles: ["owner", "manager", "inventory"] },
  { path: "/admin/returns", label: "Returns & Disputes", icon: RotateCcw, group: "Sell", roles: [], perm: "returns.manage" },
  { path: "/admin/reviews", label: "Reviews & Ratings", icon: Star, group: "Customers", roles: [], perm: "reviews.moderate" },

  { path: "/admin/sales", label: "Sales", icon: Receipt, group: "Sell", roles: ["owner", "manager", "sales"] },
  { path: "/admin/payments", label: "Payments & Payouts", icon: Wallet, group: "Money", roles: [], perm: "payments.view" },
  { path: "/admin/commissions", label: "Commissions", icon: Percent, group: "Money", roles: [], perm: "commissions.manage", hideWith: "payments.view" },

  { path: "/admin/banners", label: "Banner sizes", icon: Layers, group: "Website", roles: ["marketing"], perm: "marketing.manage" },
  { path: "/admin/marketing", label: "Marketing & Promotion", icon: Megaphone, group: "Website", roles: ["marketing"], perm: "marketing.manage" },
  { path: "/admin/customers", label: "Customers", icon: Users, group: "Customers", roles: ["owner", "manager", "sales"] },
  { path: "/admin/communication", label: "Communication", icon: MessageCircle, group: "Customers", roles: ["owner", "manager", "sales"], hideWith: "marketing.manage" },
  { path: "/admin/support", label: "Customer Support", icon: Headset, group: "Customers", roles: [], perm: "support.manage" },

  { path: "/admin/website", label: "Website Management", icon: Globe, group: "Website", roles: [], perm: "website.manage" },
  { path: "/admin/staff", label: "Staff Management", icon: HandCoins, group: "Team", roles: ["owner", "manager"] },
  { path: "/admin/hr", label: "Staff & HR", icon: BadgeCheck, group: "Team", roles: ["owner"] },
  { path: "/admin/settings", label: "Settings", icon: Settings, group: "Team", roles: ["owner", "manager"] },
];

/** Menu permission of each page the owner can show or hide per role in Settings. Pages not listed here are always shown to the roles they are meant for. */
export const MENU_KEYS: Record<string, string> = {
  "/admin/todo": "menu.todo", "/admin/reports": "menu.reports", "/admin/activity": "menu.activity", "/admin/products": "menu.products",
  "/admin/categories": "menu.categories", "/admin/suppliers": "menu.suppliers", "/admin/quotations": "menu.quotations", "/admin/orders": "menu.orders",
  "/admin/deliveries": "menu.deliveries", "/admin/inventory": "menu.inventory", "/admin/sales": "menu.sales", "/admin/customers": "menu.customers",
  "/admin/communication": "menu.communication", "/admin/staff": "menu.staff", "/admin/settings": "menu.settings",
};
/** Written by migration 0079 for every role. Until it exists, the menu keeps using the older role lists so nobody loses a page. */
export const MENU_ON = "menu.on";

/** Everyone except the super admin keeps the original five open groups. The eight foldable groups above are the super admin's menu. */
export const LEGACY_GROUPS = ["Overview", "Marketplace", "Finance", "Growth & Engagement", "Administration"];
export const LEGACY_GROUP: Record<string, string> = {"/admin": "Overview", "/admin/todo": "Overview", "/admin/notifications": "Overview", "/admin/me": "Overview", "/admin/my-reports": "Overview", "/admin/reports": "Overview", "/admin/activity": "Overview", "/admin/control": "Overview", "/admin/products": "Marketplace", "/admin/categories": "Marketplace", "/admin/suppliers": "Marketplace", "/admin/quotations": "Marketplace", "/admin/orders": "Marketplace", "/admin/deliveries": "Marketplace", "/admin/inventory": "Marketplace", "/admin/returns": "Marketplace", "/admin/reviews": "Marketplace", "/admin/sales": "Finance", "/admin/payments": "Finance", "/admin/commissions": "Finance", "/admin/marketing": "Growth & Engagement", "/admin/customers": "Growth & Engagement", "/admin/communication": "Growth & Engagement", "/admin/support": "Growth & Engagement", "/admin/website": "Administration", "/admin/staff": "Administration", "/admin/hr": "Administration", "/admin/settings": "Administration"};

export const allowed = (item: NavItem, role: Role, can: (permission: string) => boolean = () => false, isSuper = false) => {
  if (item.hideWith && can(item.hideWith)) return false;
  if (item.superOnly) return isSuper;
  if (item.roles === "all") return true;
  // Drivers and delivery managers start on Deliveries, so it can never be taken from them (that would be a redirect loop).
  if (item.path === "/admin/deliveries" && (role === "delivery" || role === "dispatcher")) return true;
  const key = MENU_KEYS[item.path];
  const byRole = key && can(MENU_ON) ? can(key) : item.roles.includes(role);
  return byRole || (!!item.perm && can(item.perm));
};

/** Longest matching path wins, so "/admin/supplier-ops" is not mistaken for "/admin/suppliers". */
export const currentItem = (pathname: string) =>
  NAV.filter(n => (n.end ? pathname === n.path : pathname === n.path || pathname.startsWith(n.path + "/"))).sort((a, b) => b.path.length - a.path.length)[0];
