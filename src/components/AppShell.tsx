import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "motion/react";
import {
  Cpu,
  LayoutDashboard,
  Package,
  PlusCircle,
  Layers,
  Warehouse,
  Barcode,
  Smartphone,
  Settings,
  Camera,
  Menu,
  Sun,
  Moon,
  Plus,
} from "lucide-react";
import {
  Sidebar,
  DesktopSidebar,
  MobileSidebar,
  SidebarLink,
  SidebarLinkItem,
  useSidebar,
} from "./ui/sidebar";
import { AmbientBackground } from "./ui/grid-and-dot-background";
import { PlaceholdersAndVanishInput } from "./ui/placeholders-and-vanish-input";
import { GradientPillLink } from "./ui/gradient-pill-button";
import { TechBadge } from "./ui/tech-badge";
import { BarcodeScanner } from "./BarcodeScanner";
import { Footer } from "./Footer";
import { cn } from "../lib/utils";

const PRIMARY_LINKS: SidebarLinkItem[] = [
  {
    label: "Dashboard",
    href: "/",
    exact: true,
    icon: <LayoutDashboard className="w-5 h-5" />,
  },
  {
    label: "Inventory",
    href: "/inventory",
    exact: true,
    icon: <Package className="w-5 h-5" />,
  },
  {
    label: "Add Component",
    href: "/inventory/add",
    icon: <PlusCircle className="w-5 h-5" />,
  },
  {
    label: "Categories",
    href: "/categories",
    icon: <Layers className="w-5 h-5" />,
  },
  {
    label: "Storage Boxes",
    href: "/boxes",
    icon: <Warehouse className="w-5 h-5" />,
  },
  {
    label: "Batch Labels",
    href: "/barcodes",
    icon: <Barcode className="w-5 h-5" />,
  },
  {
    label: "Scanner PC",
    href: "/remote-scan",
    icon: <Smartphone className="w-5 h-5" />,
  },
];

const SETTINGS_LINK: SidebarLinkItem = {
  label: "Settings",
  href: "/settings",
  icon: <Settings className="w-5 h-5" />,
};

const GLOBAL_SEARCH_PLACEHOLDERS = [
  "Search ATmega328P, ESP32-S3, LM358, NE555...",
  "Scan or type bag SKU (X130138209)...",
  "Lookup LCSC C2040, SMD 0805, LQFP-48...",
  "Filter resistors, capacitors, microcontrollers...",
];

function SidebarBrand() {
  const { open } = useSidebar();
  return (
    <Link
      to="/"
      className="flex items-center gap-3 px-2 py-2 rounded-xl group focus-visible:outline-none"
    >
      <div className="relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 via-sky-500 to-indigo-600 text-white shadow-[0_6px_20px_-4px_rgba(14,165,233,0.6),inset_0_1px_0_0_rgba(255,255,255,0.4)]">
        <Cpu className="w-5 h-5" />
      </div>
      <motion.div
        animate={{
          display: open ? "flex" : "none",
          opacity: open ? 1 : 0,
        }}
        transition={{ duration: 0.15 }}
        className="flex-col min-w-0"
      >
        <div className="flex items-center gap-2">
          <span className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
            ElectroStock
          </span>
          <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.2 text-[9px] font-mono font-bold text-cyan-600 dark:text-cyan-300">
            LAB
          </span>
        </div>
        <span className="text-[11px] font-mono text-slate-400 truncate">
          Hardware Inventory
        </span>
      </motion.div>
    </Link>
  );
}

function ColorModeButton({
  isDark,
  onToggle,
}: {
  isDark: boolean;
  onToggle: () => void;
}) {
  const { open } = useSidebar();
  return (
    <button
      type="button"
      onClick={onToggle}
      title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
      className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-white/[0.05] transition-colors cursor-pointer w-full"
    >
      {isDark ? (
        <Sun className="w-5 h-5 shrink-0 text-amber-400" />
      ) : (
        <Moon className="w-5 h-5 shrink-0 text-indigo-500" />
      )}
      <motion.span
        animate={{
          display: open ? "inline-block" : "none",
          opacity: open ? 1 : 0,
        }}
        transition={{ duration: 0.15 }}
        className="truncate"
      >
        {isDark ? "Light Mode" : "Dark Mode"}
      </motion.span>
    </button>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchQuery = searchParams.get("q") || "";

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isDark, setIsDark] = useState(() =>
    typeof document !== "undefined" ? document.documentElement.classList.contains("dark") : true
  );

  const toggleColorMode = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    if (nextDark) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("electrostock-color-mode", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("electrostock-color-mode", "light");
    }
  };

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains("dark"));
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  const handleGlobalSearchChange = (value: string) => {
    if (location.pathname !== "/inventory" && value) {
      navigate(`/inventory?q=${encodeURIComponent(value)}`);
    } else if (location.pathname === "/inventory") {
      setSearchParams((prev) => {
        if (value) prev.set("q", value);
        else prev.delete("q");
        return prev;
      });
    }
  };

  const handleGlobalSearchSubmit = (_e: React.FormEvent, value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (location.pathname !== "/inventory") {
      navigate(`/inventory?q=${encodeURIComponent(trimmed)}`);
    }
  };

  const handleScan = (decodedText: string) => {
    setIsScannerOpen(false);
    const trimmed = decodedText.trim();
    if (!trimmed) return;

    const sessionUrlMatch =
      trimmed.match(/[?&]session=([A-Za-z0-9_-]+)/i) ||
      trimmed.match(/^SESSION:([A-Za-z0-9_-]+)$/i);

    if (trimmed.includes("/remote-scan") || sessionUrlMatch) {
      const sid = sessionUrlMatch ? sessionUrlMatch[1].toUpperCase() : "AUTO";
      navigate(`/remote-scan?session=${encodeURIComponent(sid)}`);
      return;
    }

    const pdiMatch = trimmed.match(/(?:pdi|pi)\s*[:=]\s*"?(\d{5,15})"?/i);
    const pcMatch = trimmed.match(/(?:pc|p|part|code)\s*[:=]\s*"?(C\d{3,10})"?/i);
    if (pdiMatch) {
      navigate(`/inventory?q=${encodeURIComponent(`X${pdiMatch[1]}`)}`);
      return;
    }
    if (pcMatch) {
      navigate(`/inventory?q=${encodeURIComponent(pcMatch[1].toUpperCase())}`);
      return;
    }

    navigate(`/inventory?q=${encodeURIComponent(trimmed)}`);
  };

  const isBarcodesPage = location.pathname.startsWith("/barcodes");
  const isWizardPage =
    location.pathname.startsWith("/inventory/add") ||
    location.pathname.startsWith("/inventory/edit");

  const currentSectionLabel = (() => {
    const p = location.pathname;
    if (p === "/") return "Overview";
    if (p.startsWith("/inventory/add")) return "New Component";
    if (p.startsWith("/inventory/edit")) return "Edit Component";
    if (p.startsWith("/inventory/")) return "Datasheet & Specs";
    if (p.startsWith("/inventory")) return "Inventory";
    if (p.startsWith("/categories")) return "Categories";
    if (p.startsWith("/boxes")) return "Storage Boxes";
    if (p.startsWith("/barcodes")) return "Label Studio";
    if (p.startsWith("/settings")) return "System Settings";
    return "Workspace";
  })();

  return (
    <AmbientBackground variant="dots" showSpotlight={true}>
      <Sidebar open={sidebarOpen} setOpen={setSidebarOpen}>
        <div className="flex min-h-screen w-full flex-col md:flex-row">
          {/* Desktop Animated Collapsible Sidebar */}
          <DesktopSidebar className="justify-between no-print">
            <div className="flex flex-col gap-6 overflow-y-auto overflow-x-hidden hide-scrollbar">
              <SidebarBrand />
              <nav aria-label="Main navigation" className="flex flex-col gap-1">
                {PRIMARY_LINKS.map((link) => (
                  <SidebarLink key={link.href} link={link} />
                ))}
              </nav>
            </div>

            <div className="flex flex-col gap-1 pt-4 border-t border-slate-200/70 dark:border-white/10">
              <ColorModeButton isDark={isDark} onToggle={toggleColorMode} />
              <SidebarLink link={SETTINGS_LINK} />
            </div>
          </DesktopSidebar>

          {/* Mobile Drawer Sidebar */}
          <MobileSidebar className="no-print">
            <div className="flex flex-col gap-6 overflow-y-auto">
              <Link to="/" onClick={() => setSidebarOpen(false)} className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 via-sky-500 to-indigo-600 text-white shadow-md">
                  <Cpu className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-base font-extrabold text-slate-900 dark:text-white block leading-tight">
                    ElectroStock
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">Hardware Inventory</span>
                </div>
              </Link>
              <nav className="flex flex-col gap-1.5">
                {PRIMARY_LINKS.map((link) => (
                  <SidebarLink key={link.href} link={link} />
                ))}
              </nav>
            </div>

            <div className="flex flex-col gap-1.5 pt-4 border-t border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={toggleColorMode}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
              >
                {isDark ? (
                  <Sun className="w-5 h-5 text-amber-400" />
                ) : (
                  <Moon className="w-5 h-5 text-indigo-500" />
                )}
                <span>{isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}</span>
              </button>
              <SidebarLink link={SETTINGS_LINK} />
            </div>
          </MobileSidebar>

          {/* Main Workspace Column */}
          <div className="flex flex-1 flex-col min-w-0">
            {/* Floating Aceternity Top Command Bar */}
            <header className="sticky top-0 z-30 px-3 sm:px-6 pt-3 pb-2 no-print">
              <div className="mx-auto max-w-7xl flex items-center justify-between gap-2.5 sm:gap-4 rounded-full border border-slate-200/85 dark:border-white/12 bg-white/80 dark:bg-[#090e1c]/80 px-3 sm:px-4 py-2 backdrop-blur-2xl shadow-[0_8px_30px_-10px_rgba(15,23,42,0.12)] dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.7),inset_0_1px_0_0_rgba(255,255,255,0.06)]">
                {/* Mobile Menu & Active Route Pill */}
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(true)}
                    aria-label="Open menu"
                    className="md:hidden flex size-9 items-center justify-center rounded-full border border-slate-200/80 dark:border-white/10 bg-slate-100/80 dark:bg-white/5 text-slate-700 dark:text-slate-200 hover:text-cyan-500 transition-colors cursor-pointer"
                  >
                    <Menu className="w-4 h-4" />
                  </button>

                  <Link to="/" className="md:hidden flex items-center gap-2">
                    <div className="flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-cyan-500 to-indigo-600 text-white">
                      <Cpu className="w-4 h-4" />
                    </div>
                  </Link>

                  <TechBadge tone="cyan" mono className="hidden sm:inline-flex">
                    {currentSectionLabel}
                  </TechBadge>
                </div>

                {/* Global PlaceholdersAndVanishInput */}
                <div className="flex-1 max-w-xl">
                  <PlaceholdersAndVanishInput
                    placeholders={GLOBAL_SEARCH_PLACEHOLDERS}
                    value={location.pathname === "/inventory" ? searchQuery : ""}
                    onValueChange={handleGlobalSearchChange}
                    onSubmit={handleGlobalSearchSubmit}
                    className="h-9 sm:h-10"
                    rightSlot={
                      <button
                        type="button"
                        onClick={() => setIsScannerOpen(true)}
                        title="Scanner un code-barres ou QR 2D"
                        className="flex size-7 items-center justify-center rounded-full text-slate-500 dark:text-slate-300 hover:bg-cyan-500/15 hover:text-cyan-500 dark:hover:text-cyan-300 transition-colors cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" />
                      </button>
                    }
                  />
                </div>

                {/* Quick Actions */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={toggleColorMode}
                    title={isDark ? "Light mode" : "Dark mode"}
                    className="hidden sm:flex size-9 items-center justify-center rounded-full border border-slate-200/80 dark:border-white/10 bg-slate-100/70 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 hover:border-cyan-500/40 hover:text-cyan-500 transition-colors cursor-pointer"
                  >
                    {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-500" />}
                  </button>

                  {!isWizardPage && (
                    <GradientPillLink to="/inventory/add" size="sm" className="hidden lg:inline-flex">
                      <Plus className="w-4 h-4" />
                      <span>New Part</span>
                    </GradientPillLink>
                  )}
                </div>
              </div>
            </header>

            {/* Page Content */}
            <div className={cn("flex-1 flex flex-col", !isBarcodesPage && "pb-16 md:pb-0")}>
              {children}
            </div>

            {!isBarcodesPage && !isWizardPage && <Footer />}
          </div>
        </div>

        {/* Mobile FloatingNav Dock */}
        {!isWizardPage && !isBarcodesPage && (
          <nav
            aria-label="Quick mobile dock"
            className="md:hidden fixed bottom-3 inset-x-4 z-40 flex items-center justify-around rounded-full border border-slate-200/90 dark:border-white/15 bg-white/90 dark:bg-[#090e1c]/90 px-3 py-2 backdrop-blur-2xl shadow-[0_12px_35px_-8px_rgba(0,0,0,0.65)] no-print"
          >
            <Link
              to="/"
              className={cn(
                "flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-full text-[10px] font-semibold transition-colors",
                location.pathname === "/" ? "text-cyan-500" : "text-slate-500 dark:text-slate-400"
              )}
            >
              <LayoutDashboard className="w-4 h-4" />
              <span>Home</span>
            </Link>
            <Link
              to="/inventory"
              className={cn(
                "flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-full text-[10px] font-semibold transition-colors",
                location.pathname === "/inventory" ? "text-cyan-500" : "text-slate-500 dark:text-slate-400"
              )}
            >
              <Package className="w-4 h-4" />
              <span>Stock</span>
            </Link>
            <button
              type="button"
              onClick={() => setIsScannerOpen(true)}
              className="flex size-10 -mt-4 items-center justify-center rounded-full bg-gradient-to-r from-cyan-500 via-sky-500 to-indigo-600 text-white shadow-[0_8px_20px_-4px_rgba(14,165,233,0.65),inset_0_1px_0_0_rgba(255,255,255,0.4)] cursor-pointer"
              title="Scan Barcode"
            >
              <Camera className="w-4 h-4" />
            </button>
            <Link
              to="/boxes"
              className={cn(
                "flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-full text-[10px] font-semibold transition-colors",
                location.pathname.startsWith("/boxes") ? "text-cyan-500" : "text-slate-500 dark:text-slate-400"
              )}
            >
              <Warehouse className="w-4 h-4" />
              <span>Boxes</span>
            </Link>
            <Link
              to="/inventory/add"
              className={cn(
                "flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-full text-[10px] font-semibold transition-colors",
                location.pathname.startsWith("/inventory/add") ? "text-cyan-500" : "text-slate-500 dark:text-slate-400"
              )}
            >
              <PlusCircle className="w-4 h-4" />
              <span>Add</span>
            </Link>
          </nav>
        )}

        {isScannerOpen && (
          <BarcodeScanner
            onScan={handleScan}
            onClose={() => setIsScannerOpen(false)}
          />
        )}
      </Sidebar>
    </AmbientBackground>
  );
}
