/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BrowserRouter as Router, Routes, Route, useNavigate, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { Toaster } from "sonner";
import ScrollToTop from "./components/ScrollToTop";
import { AppShell } from "./components/AppShell";
import { AmbientBackground } from "./components/ui/grid-and-dot-background";
import { CardSpotlight } from "./components/ui/card-spotlight";
import { GradientPillButton } from "./components/ui/gradient-pill-button";
import { Dashboard } from "./pages/Dashboard";
import { Inventory } from "./pages/Inventory";
import { ComponentDetails } from "./pages/ComponentDetails";
import { Categories } from "./pages/Categories";
import { AddComponent } from "./pages/AddComponent";
import { BatchBarcodes } from "./pages/BatchBarcodes";
import { Boxes } from "./pages/Boxes";
import { Settings } from "./pages/Settings";
import { Tools } from "./pages/Tools";
import { useEffect, useState } from "react";
import { ServerCrash, RefreshCw } from "lucide-react";

function AppContent() {
  const navigate = useNavigate();
  const location = useLocation();
  const [isBackendDown, setIsBackendDown] = useState(false);
  const [isRouteLoading, setIsRouteLoading] = useState(false);

  useEffect(() => {
    setIsRouteLoading(true);
    const t = setTimeout(() => setIsRouteLoading(false), 320);
    return () => clearTimeout(t);
  }, [location.pathname]);

  useEffect(() => {
    const handleBackendError = () => {
      setIsBackendDown(true);
    };

    window.addEventListener("directus-error", handleBackendError);
    return () => window.removeEventListener("directus-error", handleBackendError);
  }, []);

  useEffect(() => {
    const path = location.pathname;
    let pageName = "Dashboard";
    if (path === "/") pageName = "Dashboard";
    else if (path.startsWith("/remote-scan")) pageName = "Remote Scanner";
    else if (path.startsWith("/inventory/add")) pageName = "Add Component";
    else if (path.startsWith("/inventory/edit")) pageName = "Edit Component";
    else if (path.startsWith("/inventory")) pageName = "Inventory";
    else if (path.startsWith("/categories")) pageName = "Categories";
    else if (path.startsWith("/boxes")) pageName = "Boxes";
    else if (path.startsWith("/barcodes")) pageName = "Batch Barcodes";
    else if (path.startsWith("/settings")) pageName = "Settings";

    document.title = `ElectroStock - ${pageName}`;
  }, [location]);

  // Global USB Hardware Barcode Scanner Listener (<100ms inter-keystroke detection)
  useEffect(() => {
    let buffer = "";
    let lastKeyTime = Date.now();

    const handleKeyDown = (e: KeyboardEvent) => {
      const currentTime = Date.now();
      const char = e.key;

      if (currentTime - lastKeyTime > 100) {
        buffer = "";
      }

      lastKeyTime = currentTime;

      if (char === "Enter") {
        if (buffer.length > 2) {
          const activeTag = document.activeElement?.tagName;
          const isAddOrEditPage =
            window.location.pathname.includes("/inventory/add") ||
            window.location.pathname.includes("/inventory/edit") ||
            window.location.pathname.includes("/remote-scan");

          if (activeTag !== "INPUT" && activeTag !== "TEXTAREA" && !isAddOrEditPage) {
            navigate(`/inventory?q=${encodeURIComponent(buffer)}`);
          }
        }
        buffer = "";
      } else if (char.length === 1) {
        buffer += char;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [navigate]);

  if (isBackendDown) {
    return (
      <AmbientBackground variant="dots">
        <div className="flex flex-1 items-center justify-center p-6">
          <CardSpotlight
            spotlightColor="rgba(239, 68, 68, 0.2)"
            className="max-w-md w-full p-8 text-center"
          >
            <div className="mx-auto mb-6 flex size-16 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/15 text-rose-500">
              <ServerCrash className="w-8 h-8" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight mb-3">
              Backend Inaccessible
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-7 leading-relaxed">
              L'application n'arrive pas à joindre le serveur Directus. Vérifiez que la base de données est bien en ligne.
            </p>
            <GradientPillButton
              variant="danger"
              size="lg"
              onClick={() => window.location.reload()}
              className="w-full"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Réessayer la connexion</span>
            </GradientPillButton>
          </CardSpotlight>
        </div>
      </AmbientBackground>
    );
  }

  return (
    <>
      <ScrollToTop />
      <AnimatePresence>
        {isRouteLoading && (
          <motion.div
            key={`loader-${location.pathname}`}
            initial={{ scaleX: 0, opacity: 1 }}
            animate={{ scaleX: 1, opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformOrigin: "left" }}
            className="fixed top-0 left-0 right-0 z-[100] h-[3px] bg-gradient-to-r from-blue-500 via-sky-400 to-indigo-500 shadow-[0_0_12px_rgba(59,130,246,0.85)] pointer-events-none"
          />
        )}
      </AnimatePresence>
      <Toaster
        position="top-right"
        offset="76px"
        toastOptions={{
          classNames: {
            toast:
              "!rounded-2xl !border !border-slate-200/80 dark:!border-white/12 !bg-white/90 dark:!bg-[#0c1222]/95 !text-slate-900 dark:!text-slate-100 !backdrop-blur-2xl !shadow-[0_16px_40px_-10px_rgba(0,0,0,0.65)] !font-sans",
            title: "!text-sm !font-semibold",
            description: "!text-xs !text-slate-500 dark:!text-slate-400",
            success: "!border-blue-500/35",
            error: "!border-rose-500/40",
            warning: "!border-amber-500/40",
            info: "!border-blue-500/35",
          },
        }}
      />
      <AppShell>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 12, filter: "blur(4px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -8, filter: "blur(2px)" }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="flex-1 flex flex-col"
          >
            <Routes location={location}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/inventory" element={<Inventory />} />
              <Route path="/inventory/add" element={<AddComponent />} />
              <Route path="/inventory/edit/:id" element={<AddComponent />} />
              <Route path="/inventory/:id" element={<ComponentDetails />} />
              <Route path="/categories" element={<Categories />} />
              <Route path="/boxes" element={<Boxes />} />
              <Route path="/barcodes" element={<BatchBarcodes />} />
              <Route path="/tools" element={<Tools />} />
              <Route path="/settings" element={<Settings />} />
            </Routes>
          </motion.div>
        </AnimatePresence>
      </AppShell>
    </>
  );
}

export default function App() {
  return (
    <Router>
      <AppContent />
    </Router>
  );
}
