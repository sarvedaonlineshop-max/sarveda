"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import {
  Activity,
  BookOpen,
  Boxes,
  CalendarDays,
  CircleDollarSign,
  ClipboardList,
  FileText,
  GraduationCap,
  BarChart3,
  LayoutDashboard,
  MapPinHouse,
  PackageSearch,
  ScanSearch,
  ShoppingCart,
  Star,
  Tags,
  Server,
  Truck,
  UserRound,
  Users
} from "lucide-react";
import { logoutSession } from "@/lib/auth-client";
import { isAccountingEmailAllowed } from "@/lib/accounting-access";
import { isServersDashboardEmail } from "@/lib/servers-access";
import { AdminAccountingSidebarTree, isAccountingWorkspacePath } from "@/components/admin/accounting/AdminAccountingNav";
import { AdminChatsSidebarLink } from "@/components/admin/AdminChatsSidebarLink";
import { AdminOrdersSidebarLink } from "@/components/admin/AdminOrdersSidebarLink";
import { AdminProfileSidebarLink } from "@/components/admin/AdminProfileSidebarLink";
import { AdminReturnsSidebarLink } from "@/components/admin/AdminReturnsSidebarLink";
import { AdminQuotationsSidebarLink } from "@/components/admin/AdminQuotationsSidebarLink";
import { AdminShipmentsSidebarLink } from "@/components/admin/AdminShipmentsSidebarLink";
import { AdminTasksSidebarLink } from "@/components/admin/AdminTasksSidebarLink";
import { useAdminNavOptional } from "@/components/admin/AdminNavContext";
import { useAdminUser, useIsSuperAdmin } from "@/components/admin/AdminUserContext";
import { deskOnlyAdminHome, isDeskOnlyAdmin } from "@/lib/desk-only-access";
import { isReportsOnlyAdmin, reportsOnlyAdminHome } from "@/lib/reports-only-access";
import { canSeeGeneralPurchaseOrders } from "@/lib/purchases-api";
import { staffMenuHome, staffMenuKind, staffSeesDashboard, staffSeesEnrollments, staffSeesEvents } from "@/lib/staff-menu-access";
import { adminTheme as t } from "@/lib/admin-theme";
import {
  applySidebarHover,
  clearSidebarHover,
  sidebarLinkStyle,
  sidebarNavStyles
} from "@/components/admin/sidebarNavStyles";

type NavItem = {
  href: string;
  label: string;
  icon: React.ReactNode;
  match?: "exact" | "prefix";
};

const iconProps = { size: 20, strokeWidth: 2 } as const;

const icon = {
  dashboard: <LayoutDashboard {...iconProps} />,
  enrollments: <Users {...iconProps} />,
  inventory: <ClipboardList {...iconProps} />,
  products: <Boxes {...iconProps} />,
  courses: <BookOpen {...iconProps} />,
  events: <CalendarDays {...iconProps} />,
  customers: <UserRound {...iconProps} />,
  marketplaces: <Truck {...iconProps} />,
  reports: <PackageSearch {...iconProps} />,
  coupons: <Tags {...iconProps} />,
  mentors: <GraduationCap {...iconProps} />,
  reviews: <Star {...iconProps} />,
  reconciliation: <CircleDollarSign {...iconProps} />,
  pickup: <MapPinHouse {...iconProps} />,
  catalogGaps: <ScanSearch {...iconProps} />,
  purchases: <ShoppingCart {...iconProps} />,
  content: <FileText {...iconProps} />,
  activity: <Activity {...iconProps} />,
  servers: <Server {...iconProps} />,
  analytics: <BarChart3 {...iconProps} />
};

const purchasesEnabled =
  process.env.NEXT_PUBLIC_PURCHASES_ENABLED === "1" ||
  process.env.NEXT_PUBLIC_PURCHASES_ENABLED === "true";

const accountingFlagOn =
  process.env.NEXT_PUBLIC_ACCOUNTING_ENABLED === "1" ||
  process.env.NEXT_PUBLIC_ACCOUNTING_ENABLED === "true";

const primaryNav: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: icon.dashboard, match: "exact" },
  { href: "/admin/analytics", label: "Analytics", icon: icon.analytics },
  // Returns is rendered via AdminReturnsSidebarLink (pending-approval badge).
  { href: "/admin/products", label: "Products", icon: icon.products },
  { href: "/admin/inventory", label: "Inventory", icon: icon.inventory },
  { href: "/admin/content?type=courses", label: "Courses", icon: icon.courses },
  { href: "/admin/content?type=events", label: "Events", icon: icon.events },
  { href: "/admin/customers", label: "Customers", icon: icon.customers },
  { href: "/admin/enrollments", label: "Enrollments", icon: icon.enrollments },
  { href: "/admin/content", label: "Contents", icon: icon.content }
];

const secondaryNav: NavItem[] = [
  { href: "/admin/marketplaces", label: "Marketplaces", icon: icon.marketplaces },
  { href: "/admin/old-orders", label: "Old Orders", icon: icon.reports },
  { href: "/admin/old-marketplaces", label: "Old Marketplaces", icon: icon.marketplaces },
  { href: "/admin/reports", label: "Store Reports", icon: icon.reports },
  { href: "/admin/coupons", label: "Coupons", icon: icon.coupons },
  { href: "/admin/mentors", label: "Mentors", icon: icon.mentors },
  { href: "/admin/reviews", label: "Reviews", icon: icon.reviews },
  { href: "/admin/reconciliation", label: "Reconciliation", icon: icon.reconciliation }
];

const opsNavBase: NavItem[] = [
  { href: "/admin/settings/pickup-locations", label: "Pickup Locations", icon: icon.pickup },
  { href: "/admin/catalog-gaps", label: "Catalog Gaps", icon: icon.catalogGaps }
];

const superAdminNav: NavItem[] = [{ href: "/admin/activity", label: "Admin activity", icon: icon.activity }];

function NavLink({
  item,
  activePath,
  pendingHref,
  onNavigate,
  contentType,
  beginNavigation
}: {
  item: NavItem;
  activePath: string;
  pendingHref?: string | null;
  onNavigate?: () => void;
  contentType?: string | null;
  beginNavigation?: (href: string) => void;
}) {
  const hrefPath = item.href.split("?")[0];
  let isActive =
    item.match === "exact"
      ? activePath === hrefPath
      : activePath === hrefPath || activePath.startsWith(`${hrefPath}/`);

  // Books workspace highlight for flat Accounting link (when tree not used).
  if (hrefPath === "/admin/accounting" && item.match !== "exact") {
    isActive = isActive || activePath.startsWith("/admin/purchases");
  }

  if (item.href.includes("type=events")) {
    isActive =
      Boolean(pendingHref?.includes("type=events")) ||
      (activePath === "/admin/content" && contentType === "events") ||
      activePath.startsWith("/admin/content/events");
  }

  if (item.href.includes("type=courses")) {
    isActive =
      Boolean(pendingHref?.includes("type=courses")) ||
      (activePath === "/admin/content" && contentType === "courses") ||
      activePath.startsWith("/admin/content/courses") ||
      activePath === "/admin/courses" ||
      activePath.startsWith("/admin/courses/");
  }

  if (item.href === "/admin/mentors") {
    isActive =
      Boolean(pendingHref?.includes("type=mentors")) ||
      pendingHref === "/admin/mentors" ||
      Boolean(pendingHref?.startsWith("/admin/mentors")) ||
      (activePath === "/admin/content" && contentType === "mentors") ||
      activePath.startsWith("/admin/content/mentors") ||
      activePath === "/admin/mentors" ||
      activePath.startsWith("/admin/mentors/");
  }

  // Hub "Contents" — active for CMS types except courses/events/mentors (those have their own nav).
  if (item.href === "/admin/content") {
    const isDedicatedContent =
      contentType === "courses" ||
      contentType === "events" ||
      contentType === "mentors" ||
      activePath.startsWith("/admin/content/courses") ||
      activePath.startsWith("/admin/content/events") ||
      activePath.startsWith("/admin/content/mentors") ||
      Boolean(pendingHref?.includes("type=courses")) ||
      Boolean(pendingHref?.includes("type=events")) ||
      Boolean(pendingHref?.includes("type=mentors"));
    isActive =
      !isDedicatedContent &&
      (Boolean(pendingHref?.startsWith("/admin/content") &&
        !pendingHref?.includes("type=courses") &&
        !pendingHref?.includes("type=events") &&
        !pendingHref?.includes("type=mentors")) ||
        activePath === "/admin/content" ||
        (activePath.startsWith("/admin/content/") &&
          !activePath.startsWith("/admin/content/courses") &&
          !activePath.startsWith("/admin/content/events") &&
          !activePath.startsWith("/admin/content/mentors")));
  }

  return (
    <Link
      href={item.href}
      onClick={() => {
        beginNavigation?.(item.href);
        onNavigate?.();
      }}
      style={sidebarLinkStyle(isActive)}
      onMouseEnter={(e) => applySidebarHover(e.currentTarget, isActive)}
      onMouseLeave={(e) => clearSidebarHover(e.currentTarget, isActive)}
    >
      <span
        data-nav-icon
        style={{
          color: isActive ? sidebarNavStyles.activeIcon : sidebarNavStyles.idleIcon,
          flexShrink: 0,
          transition: "color 0.15s ease"
        }}
      >
        {item.icon}
      </span>
      {item.label}
    </Link>
  );
}

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const contentType = searchParams.get("type");
  const isSuper = useIsSuperAdmin();
  const adminUser = useAdminUser();
  const reportsOnly = isReportsOnlyAdmin(adminUser?.email);
  const deskOnly = isDeskOnlyAdmin(adminUser?.email);
  const accountingEnabled =
    accountingFlagOn && isAccountingEmailAllowed(adminUser?.email);
  const opsNav: NavItem[] = [...opsNavBase];
  const nav = useAdminNavOptional();
  const activePath = nav?.activePath ?? pathname;
  const pendingHref = nav?.pendingHref ?? null;
  const beginNavigation = nav?.beginNavigation;
  const accountingDesk = accountingEnabled && isAccountingWorkspacePath(pathname);
  const menuKind = staffMenuKind(adminUser?.email);
  const hideInsights = menuKind === "store-without-insights";
  const showItem = (href: string) => {
    if (!hideInsights) return true;
    const path = href.split("?")[0];
    return path !== "/admin" && path !== "/admin/analytics" && path !== "/admin/reports";
  };
  const linkProps = {
    activePath,
    pendingHref,
    onNavigate,
    beginNavigation
  };

  if (menuKind === "catalog" || menuKind === "orders-desk" || menuKind === "ads") {
    const products = primaryNav.find((item) => item.href === "/admin/products");
    const inventory = primaryNav.find((item) => item.href === "/admin/inventory");
    const courses = primaryNav.find((item) => item.href.includes("type=courses"));
    const events = primaryNav.find((item) => item.href.includes("type=events"));
    const enrollments = primaryNav.find((item) => item.href === "/admin/enrollments");
    const mentors = secondaryNav.find((item) => item.href === "/admin/mentors");
    return (
      <NavGroup label="Main Menu">
        {staffSeesDashboard(adminUser?.email) && primaryNav[0] ? (
          <NavLink item={primaryNav[0]} {...linkProps} />
        ) : null}
        {menuKind === "orders-desk" ? (
          <>
            <AdminChatsSidebarLink onNavigate={onNavigate} placedNextToShipments />
            <AdminOrdersSidebarLink onNavigate={onNavigate} />
          </>
        ) : null}
        {menuKind === "catalog" || menuKind === "ads" ? (
          <AdminTasksSidebarLink onNavigate={onNavigate} />
        ) : null}
        {menuKind !== "ads" && products ? (
          <NavLink item={products} {...linkProps} />
        ) : null}
        {menuKind === "orders-desk" ? <AdminTasksSidebarLink onNavigate={onNavigate} /> : null}
        {menuKind !== "ads" && courses ? (
          <NavLink item={courses} {...linkProps} contentType={contentType} />
        ) : null}
        {menuKind !== "ads" && mentors ? (
          <NavLink item={mentors} {...linkProps} />
        ) : null}
        {staffSeesEvents(adminUser?.email) && events ? (
          <NavLink item={events} {...linkProps} contentType={contentType} />
        ) : null}
        {staffSeesEnrollments(adminUser?.email) && enrollments ? (
          <NavLink item={enrollments} {...linkProps} />
        ) : null}
        <AdminProfileSidebarLink onNavigate={onNavigate} />
        {menuKind === "orders-desk" && inventory ? (
          <NavLink item={inventory} {...linkProps} />
        ) : null}
        {menuKind === "ads" ? (
          <NavLink
            item={{ href: "/admin/reports", label: "Ad sales", icon: icon.reports }}
            {...linkProps}
          />
        ) : null}
      </NavGroup>
    );
  }

  if (reportsOnly) {
    return (
      <NavGroup label="Reports">
        <NavLink
          item={{ href: reportsOnlyAdminHome(), label: "Store Reports", icon: icon.reports }}
          activePath={activePath}
          pendingHref={pendingHref}
          onNavigate={onNavigate}
          beginNavigation={beginNavigation}
        />
      </NavGroup>
    );
  }

  if (deskOnly) {
    return (
      <NavGroup label="Main Menu">
        <AdminTasksSidebarLink onNavigate={onNavigate} />
        <AdminProfileSidebarLink onNavigate={onNavigate} />
      </NavGroup>
    );
  }

  if (accountingDesk) {
    return (
      <>
        <Link href="/admin" onClick={onNavigate} style={{ ...sidebarLinkStyle(false), marginBottom: 10 }}>
          ← Store admin
        </Link>
        <AdminAccountingSidebarTree onNavigate={onNavigate} beginNavigation={beginNavigation} />
      </>
    );
  }

  return (
    <>
      <NavGroup label="Main Menu">
        {showItem(primaryNav[0]!.href) ? (
          <NavLink
            item={primaryNav[0]!}
            activePath={activePath}
            pendingHref={pendingHref}
            onNavigate={onNavigate}
            beginNavigation={beginNavigation}
          />
        ) : null}
        <AdminOrdersSidebarLink onNavigate={onNavigate} />
        {purchasesEnabled && canSeeGeneralPurchaseOrders(adminUser?.email) ? (
          <NavLink
            item={{
              href: "/admin/purchases/purchase-orders",
              label: "Purchase orders",
              icon: <ClipboardList {...iconProps} />
            }}
            activePath={activePath}
            pendingHref={pendingHref}
            onNavigate={onNavigate}
            beginNavigation={beginNavigation}
          />
        ) : null}
        <AdminShipmentsSidebarLink onNavigate={onNavigate} />
        <AdminReturnsSidebarLink onNavigate={onNavigate} />
        <AdminQuotationsSidebarLink onNavigate={onNavigate} />
        {primaryNav.slice(1, 6).filter((item) => showItem(item.href)).map((item) => (
          <NavLink
            key={item.href}
            item={item}
            activePath={activePath}
            pendingHref={pendingHref}
            onNavigate={onNavigate}
            contentType={contentType}
            beginNavigation={beginNavigation}
          />
        ))}
        <AdminChatsSidebarLink onNavigate={onNavigate} />
        {primaryNav.slice(6).map((item) => (
          <NavLink
            key={item.href}
            item={item}
            activePath={activePath}
            pendingHref={pendingHref}
            onNavigate={onNavigate}
            contentType={contentType}
            beginNavigation={beginNavigation}
          />
        ))}
      </NavGroup>

      <NavGroup label="Commerce">
        {secondaryNav.filter((item) => showItem(item.href)).map((item) => (
          <NavLink
            key={item.href}
            item={item}
            activePath={activePath}
            pendingHref={pendingHref}
            onNavigate={onNavigate}
            beginNavigation={beginNavigation}
          />
        ))}
      </NavGroup>

      <NavGroup label="Ops">
        {accountingEnabled ? (
          <NavLink
            item={{ href: "/admin/accounting", label: "Accounting", icon: icon.purchases }}
            activePath={activePath}
            pendingHref={pendingHref}
            onNavigate={onNavigate}
            beginNavigation={beginNavigation}
          />
        ) : null}
        {opsNav.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            activePath={activePath}
            pendingHref={pendingHref}
            onNavigate={onNavigate}
            beginNavigation={beginNavigation}
          />
        ))}
      </NavGroup>

      {isServersDashboardEmail(adminUser?.email) ? (
        <NavGroup label="Servers">
          <NavLink
            item={{ href: "/admin/servers", label: "Status", icon: icon.servers }}
            activePath={activePath}
            pendingHref={pendingHref}
            onNavigate={onNavigate}
            beginNavigation={beginNavigation}
          />
        </NavGroup>
      ) : null}

      {isSuper ? (
        <NavGroup label="Super admin">
          {superAdminNav.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              activePath={activePath}
              pendingHref={pendingHref}
              onNavigate={onNavigate}
              beginNavigation={beginNavigation}
            />
          ))}
        </NavGroup>
      ) : null}
    </>
  );
}

function NavGroup({
  label,
  children
}: {
  label?: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: "10px" }}>
      {label ? (
        <p
          style={{
            color: "rgba(185,138,62,0.5)",
            fontSize: "13px",
            fontWeight: 700,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            padding: "8px 10px 6px",
            marginTop: "4px",
            borderTop: "1px solid rgba(185,138,62,0.08)",
            paddingTop: "14px"
          }}
        >
          {label}
        </p>
      ) : null}
      {children}
    </div>
  );
}

export function AdminSidebar({
  onNavigate,
  preferDarkMain: _preferDarkMain,
  onToggleMainTheme: _onToggleMainTheme
}: {
  onNavigate?: () => void;
  preferDarkMain: boolean;
  onToggleMainTheme: () => void;
}) {
  const adminEmail = useAdminUser()?.email;
  const reportsHome = isReportsOnlyAdmin(adminEmail);
  const deskHome = isDeskOnlyAdmin(adminEmail);
  const limitedHome = staffMenuHome(adminEmail);
  return (
    <div
      className="flex h-full flex-col"
      style={{ background: t.sidebarBg, borderRight: `1px solid ${t.sidebarBorder}` }}
    >
      <div style={{ padding: "14px 12px 12px", borderBottom: "1px solid rgba(185,138,62,0.15)" }}>
        <Link
          href={
            limitedHome ??
            (reportsHome ? reportsOnlyAdminHome() : deskHome ? deskOnlyAdminHome() : "/admin")
          }
          onClick={onNavigate}
          style={{ display: "block", textDecoration: "none", width: "100%" }}
          aria-label="Sarveda admin home"
        >
          {/* Storefront footer mark — full sidebar width */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/brand/sarveda-logo-on-dark.svg"
            alt="Sarveda"
            width={426}
            height={144}
            style={{
              display: "block",
              width: "100%",
              height: "auto",
              objectFit: "contain",
              objectPosition: "left center"
            }}
            decoding="async"
          />
        </Link>
      </div>

      <nav style={{ flex: 1, padding: "12px 10px", overflowY: "auto" }}>
        <Suspense fallback={null}>
          <SidebarNav onNavigate={onNavigate} />
        </Suspense>
      </nav>

      <div style={{ padding: "12px 10px", borderTop: "1px solid rgba(255,255,255,0.07)" }}>
          {/* Theme locked to light */}
          {deskHome ? null : (
          <Link
          href="/store"
          onClick={onNavigate}
          style={{
            display: "block",
            padding: "8px 12px",
            color: "rgba(255,255,255,0.4)",
            fontSize: "15px",
            borderRadius: "8px",
            textDecoration: "none",
            background: "transparent",
            transition: "background 0.15s ease, color 0.15s ease"
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = sidebarNavStyles.hoverBg;
            e.currentTarget.style.color = sidebarNavStyles.hoverColor;
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "transparent";
            e.currentTarget.style.color = "rgba(255,255,255,0.4)";
          }}
        >
          ← Storefront
        </Link>
          )}
        <button
          type="button"
          style={{
            width: "100%",
            padding: "8px 12px",
            color: "rgba(255,255,255,0.4)",
            fontSize: "15px",
            textAlign: "left",
            background: "none",
            border: "none",
            cursor: "pointer",
            borderRadius: "8px",
            transition: "background 0.15s ease, color 0.15s ease"
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = sidebarNavStyles.hoverBg;
            e.currentTarget.style.color = sidebarNavStyles.hoverColor;
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "none";
            e.currentTarget.style.color = "rgba(255,255,255,0.4)";
          }}
          onClick={async () => {
            await logoutSession();
            window.location.href = "/";
          }}
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
