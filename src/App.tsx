/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BrowserRouter as Router, Routes, Route, useNavigate, useLocation } from "react-router-dom";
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
import { RemoteScanner } from "./pages/RemoteScanner";
import { useEffect, useState } from "react";
import { ServerCrash, RefreshCw } from "lucide-react";

function AppContent() {
  const navigate = useNavigate();
  const location = useLocation();
  const [isBackendDown, setIsBackendDown] = useState(false);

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
            const sessionMatch =
              buffer.match(/[?&]session=([A-Za-z0-9_-]+)/i) ||
              buffer.match(/^SESSION:([A-Za-z0-9_-]+)$/i);
            if (buffer.includes("/remote-scan") || sessionMatch) {
              const sid = sessionMatch ? sessionMatch[1].toUpperCase() : "AUTO";
              navigate(`/remote-scan?session=${encodeURIComponent(sid)}`);
            } else {
              navigate(`/inventory?q=${encodeURIComponent(buffer)}`);
            }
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

  if (location.pathname.startsWith("/remote-scan")) {
    return (
      <div className="min-h-screen w-full bg-slate-950 text-white font-display">
        <Toaster position="top-center" richColors />
        <RemoteScanner />
      </div>
    );
  }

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
      <Toaster
        position="top-right"
        richColors
        offset="76px"
        toastOptions={{ className: "font-sans" }}
      />
      <AppShell>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/inventory" element={<Inventory />} />
          <Route path="/inventory/add" element={<AddComponent />} />
          <Route path="/inventory/edit/:id" element={<AddComponent />} />
          <Route path="/inventory/:id" element={<ComponentDetails />} />
          <Route path="/categories" element={<Categories />} />
          <Route path="/boxes" element={<Boxes />} />
          <Route path="/barcodes" element={<BatchBarcodes />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/remote-scan" element={<RemoteScanner />} />
        </Routes>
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
