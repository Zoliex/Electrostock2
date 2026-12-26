import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Wrench,
  Barcode,
  Coins,
  Loader2,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { directus, Component } from "../lib/directus";
import { readItems } from "@directus/sdk";
import { AnimatedPillTabs } from "../components/ui/tabs";
import { CardSpotlight } from "../components/ui/card-spotlight";
import { GradientPillButton } from "../components/ui/gradient-pill-button";
import { BatchBarcodes } from "./BatchBarcodes";
import { BatchAutoPricingModal } from "../components/BatchAutoPricingModal";

type ToolsTab = "labels" | "pricing";

export function Tools() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTabParam = searchParams.get("tab") as ToolsTab | null;
  const [activeTab, setActiveTabState] = useState<ToolsTab>(
    initialTabParam && ["labels", "pricing"].includes(initialTabParam)
      ? initialTabParam
      : "labels"
  );

  const setActiveTab = (next: ToolsTab) => {
    setActiveTabState(next);
    setSearchParams(
      (prev) => {
        if (next === "labels") prev.delete("tab");
        else prev.set("tab", next);
        return prev;
      },
      { replace: true }
    );
  };

  // Auto-Price State
  const [isPricingOpen, setIsPricingOpen] = useState(false);
  const [pricingComponents, setPricingComponents] = useState<Component[]>([]);
  const [loadingPricing, setLoadingPricing] = useState(false);

  const handleOpenPricing = async () => {
    setLoadingPricing(true);
    try {
      const data = await directus.request(
        readItems("components", {
          fields: ["*", "type.*", "package.*", "location.*"] as any,
          limit: -1,
          sort: ["-id"],
        })
      );
      setPricingComponents(data as unknown as Component[]);
      setIsPricingOpen(true);
    } catch {
      toast.error("Failed to load components");
    } finally {
      setLoadingPricing(false);
    }
  };

  return (
    <main className="flex-1 flex flex-col w-full">
      {/* Top Tools Header & Navigation Tabs */}
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-6 pb-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-blue-500/15 border border-blue-500/25 flex items-center justify-center text-blue-500 dark:text-blue-300">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Lab Tools
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Batch barcode labels and automated stock valuation.
              </p>
            </div>
          </div>

          <AnimatedPillTabs<ToolsTab>
            layoutId="tools-hub-tabs"
            value={activeTab}
            onChange={setActiveTab}
            className="flex-wrap max-w-full"
            options={[
              {
                value: "labels",
                label: "Batch Labels",
                icon: <Barcode className="w-3.5 h-3.5" />,
              },
              {
                value: "pricing",
                label: "Auto-Price",
                icon: <Coins className="w-3.5 h-3.5" />,
              },
            ]}
          />
        </div>
      </div>

      {/* TAB 1: BATCH LABELS */}
      {activeTab === "labels" && <BatchBarcodes />}

      {/* TAB 2: STOCK VALUATION / AUTO-PRICE */}
      {activeTab === "pricing" && (
        <div className="max-w-4xl mx-auto w-full px-4 sm:px-6 pb-10">
          <CardSpotlight className="p-6 sm:p-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
              <div className="space-y-1.5">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Coins className="w-5 h-5 text-blue-500" />
                  <span>Batch Stock Auto-Pricing & Valuation</span>
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xl">
                  Scans your unpriced components, queries LCSC pricing tiers and AI estimates, and updates unit prices in Directus.
                </p>
              </div>
              <GradientPillButton
                variant="primary"
                size="lg"
                disabled={loadingPricing}
                onClick={handleOpenPricing}
                className="shrink-0"
              >
                {loadingPricing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>{loadingPricing ? "Loading SKUs..." : "Launch Auto-Pricer"}</span>
              </GradientPillButton>
            </div>
          </CardSpotlight>

          <BatchAutoPricingModal
            isOpen={isPricingOpen}
            onClose={() => setIsPricingOpen(false)}
            initialComponents={pricingComponents}
          />
        </div>
      )}
    </main>
  );
}
