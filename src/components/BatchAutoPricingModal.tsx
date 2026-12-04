import React, { useState, useEffect, useMemo } from "react";
import {
  X,
  Sparkles,
  Coins,
  CheckCircle2,
  Loader2,
  Check,
  TrendingUp,
  Tag,
  Package,
} from "lucide-react";
import { directus, Component } from "../lib/directus";
import { updateItem } from "@directus/sdk";
import { toast } from "sonner";
import { AnimatedModal } from "./ui/animated-modal";
import { GradientPillButton } from "./ui/gradient-pill-button";
import { Input } from "./ui/input";
import { TechBadge, BadgeTone } from "./ui/tech-badge";

export interface BatchAutoPricingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  initialComponents?: Component[];
}

interface ComponentPriceItem {
  component: Component;
  status: "idle" | "pricing" | "done" | "error";
  price: number | null;
  suggestedPrice: number | null;
  sourceLabel?: string;
  source?:
    | "supplier_url"
    | "serpapi_shopping"
    | "lcsc_part"
    | "lcsc_search"
    | "ai_estimate"
    | "fallback";
  confidence?: "high" | "medium" | "low";
  notes?: string;
  selected: boolean;
}

export function BatchAutoPricingModal({
  isOpen,
  onClose,
  onSuccess,
  initialComponents = [],
}: BatchAutoPricingModalProps) {
  const [items, setItems] = useState<ComponentPriceItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [searchFilter, setSearchFilter] = useState("");
  const [processedCount, setProcessedCount] = useState(0);

  useEffect(() => {
    if (!isOpen) return;

    const unpriced = initialComponents.filter(
      (c) =>
        c.price === null ||
        c.price === undefined ||
        Number(c.price) <= 0 ||
        isNaN(Number(c.price))
    );

    setItems(
      unpriced.map((c) => ({
        component: c,
        status: "idle",
        price: null,
        suggestedPrice: null,
        selected: true,
      }))
    );
    setProcessedCount(0);
  }, [isOpen, initialComponents]);

  const filteredItems = useMemo(() => {
    if (!searchFilter.trim()) return items;
    const q = searchFilter.toLowerCase();
    return items.filter(
      (it) =>
        it.component.name.toLowerCase().includes(q) ||
        (it.component.packet_reference &&
          it.component.packet_reference.toLowerCase().includes(q)) ||
        (it.component.barcode && it.component.barcode.toLowerCase().includes(q))
    );
  }, [items, searchFilter]);

  const stats = useMemo(() => {
    const totalUnpriced = items.length;
    const pricedItems = items.filter(
      (it) => it.price !== null && it.price > 0 && it.selected
    );
    const estimatedCount = pricedItems.length;

    const totalAddedValue = pricedItems.reduce((sum, it) => {
      const qty = Number(it.component.quantity_available) || 0;
      const unit = it.price || 0;
      return sum + qty * unit;
    }, 0);

    return {
      totalUnpriced,
      estimatedCount,
      totalAddedValue,
    };
  }, [items]);

  const startAutoPricing = async () => {
    if (items.length === 0 || isProcessing) return;

    setIsProcessing(true);
    setProcessedCount(0);

    const updated = [...items];
    let currentProcessed = 0;

    for (let i = 0; i < updated.length; i++) {
      const it = updated[i];
      if (!it.selected || it.price !== null) continue;

      updated[i] = { ...it, status: "pricing" };
      setItems([...updated]);

      try {
        const categoryName =
          typeof it.component.type === "object" && it.component.type
            ? it.component.type.name
            : "";
        const packageName =
          typeof it.component.package === "object" && it.component.package
            ? it.component.package.name
            : "";

        const res = await fetch("/api/auto-price", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            component: {
              id: it.component.id,
              name: it.component.name,
              packet_reference: it.component.packet_reference,
              barcode: it.component.barcode,
              category: categoryName,
              package: packageName,
              description: it.component.description,
              url: it.component.url,
            },
          }),
        });

        if (res.ok) {
          const data = await res.json();
          const foundPrice = data.price || 0.05;
          updated[i] = {
            ...updated[i],
            status: "done",
            price: foundPrice,
            suggestedPrice: foundPrice,
            source: data.source,
            sourceLabel: data.sourceLabel,
            confidence: data.confidence,
            notes: data.notes,
          };
        } else {
          updated[i] = {
            ...updated[i],
            status: "error",
            price: 0.1,
            suggestedPrice: 0.1,
            source: "fallback",
            sourceLabel: "Forfait par défaut",
          };
        }
      } catch {
        updated[i] = {
          ...updated[i],
          status: "error",
          price: 0.1,
          suggestedPrice: 0.1,
          source: "fallback",
          sourceLabel: "Forfait par défaut",
        };
      }

      currentProcessed++;
      setProcessedCount(currentProcessed);
      setItems([...updated]);
      await new Promise((r) => setTimeout(r, 120));
    }

    setIsProcessing(false);
    toast.success(
      `Auto-pricing completed: ${currentProcessed} components evaluated!`
    );
  };

  const savePricesToDirectus = async () => {
    const toSave = items.filter(
      (it) => it.selected && it.price !== null && it.price > 0
    );
    if (toSave.length === 0) {
      toast.error("No components selected with a valid price.");
      return;
    }

    setIsSaving(true);
    const toastId = toast.loading(
      `Saving prices for ${toSave.length} component(s)...`
    );

    let savedCount = 0;
    try {
      for (const it of toSave) {
        await directus.request(
          updateItem("components", it.component.id, {
            price: it.price,
          })
        );
        savedCount++;
      }

      toast.success(
        `Success! ${savedCount} component(s) updated (+${stats.totalAddedValue.toFixed(
          2
        )} € added value)`,
        { id: toastId }
      );
      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      console.error("Failed to save component prices:", err);
      toast.error(`Save error: ${err.message}`, { id: toastId });
    } finally {
      setIsSaving(false);
    }
  };

  const sourceTone = (src?: ComponentPriceItem["source"]): BadgeTone => {
    if (src === "supplier_url") return "amber";
    if (src === "serpapi_shopping") return "cyan";
    if (src === "lcsc_part") return "emerald";
    if (src === "lcsc_search") return "indigo";
    return "purple";
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={() => !isSaving && onClose()}
      className="max-w-4xl max-h-[90vh] flex flex-col"
    >
      {/* Header */}
      <div className="px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
            <Coins className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Auto-Price Inventory
              </h2>
              <TechBadge tone="amber" mono>
                {items.length} unpriced
              </TechBadge>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Automatically query supplier URLs, LCSC catalog, live market prices, and Gemini AI.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={isSaving}
          className="flex size-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Stats Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 bg-slate-50/70 dark:bg-[#080d1a]/80 border-b border-slate-200/80 dark:border-white/10">
        <div className="p-3.5 rounded-xl bg-white dark:bg-[#0c1222] border border-slate-200/80 dark:border-white/10 flex items-center gap-3">
          <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-500">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Added Stock Value
            </p>
            <p className="text-lg font-black font-mono text-emerald-500">
              +{stats.totalAddedValue.toFixed(2)} €
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-[#0c1222] border border-slate-200/80 dark:border-white/10 flex items-center gap-3">
          <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-500">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Priced SKUs
            </p>
            <p className="text-lg font-black font-mono text-slate-900 dark:text-white">
              {stats.estimatedCount}{" "}
              <span className="text-xs font-normal text-slate-400">
                / {stats.totalUnpriced}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center justify-center">
          <GradientPillButton
            variant="primary"
            size="md"
            onClick={startAutoPricing}
            disabled={isProcessing || items.length === 0}
            className="w-full h-12"
          >
            {isProcessing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Pricing... ({processedCount})</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Start Auto-Pricing</span>
              </>
            )}
          </GradientPillButton>
        </div>
      </div>

      {/* Filter & Bulk Select */}
      <div className="px-5 py-3 border-b border-slate-200/70 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
        <Input
          value={searchFilter}
          onChange={(e) => setSearchFilter(e.target.value)}
          placeholder="Filter by component name, MPN, or barcode..."
          className="h-9 text-xs"
          wrapperClassName="flex-1 min-w-[200px] max-w-md"
        />

        <button
          type="button"
          onClick={() =>
            setItems((prev) =>
              prev.map((it) => ({
                ...it,
                selected: prev.some((x) => !x.selected),
              }))
            )
          }
          className="text-xs text-cyan-500 font-bold hover:underline cursor-pointer"
        >
          {items.every((it) => it.selected) ? "Deselect All" : "Select All"}
        </button>
      </div>

      {/* Unpriced Items List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
        {filteredItems.length === 0 ? (
          <div className="py-16 text-center text-slate-400">
            <Package className="w-12 h-12 mx-auto mb-3 opacity-25" />
            <p className="text-sm font-semibold">
              {items.length === 0
                ? "All components in your inventory already have a unit price!"
                : "No components match your filter."}
            </p>
          </div>
        ) : (
          filteredItems.map((it) => {
            const qty = Number(it.component.quantity_available) || 0;
            const unitPrice = it.price || 0;
            const lineTotal = qty * unitPrice;

            return (
              <div
                key={it.component.id}
                className={`p-3.5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  it.selected
                    ? "bg-white dark:bg-[#080d1a] border-slate-200 dark:border-white/10 hover:border-cyan-400/45"
                    : "bg-slate-50/50 dark:bg-white/[0.01] border-slate-200/50 dark:border-white/5 opacity-55"
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    checked={it.selected}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setItems((prev) =>
                        prev.map((item) =>
                          item.component.id === it.component.id
                            ? { ...item, selected: checked }
                            : item
                        )
                      );
                    }}
                    className="mt-1 size-4 rounded text-cyan-500 focus:ring-cyan-400 cursor-pointer"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {it.component.name}
                      </span>
                      {it.component.packet_reference && (
                        <TechBadge tone="slate" mono>
                          {it.component.packet_reference}
                        </TechBadge>
                      )}
                      <span className="text-xs font-mono text-slate-400">
                        Stock:{" "}
                        <strong className="text-slate-700 dark:text-slate-200">
                          {qty}
                        </strong>{" "}
                        pcs
                      </span>
                    </div>

                    <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                      {it.status === "pricing" ? (
                        <span className="text-[11px] text-cyan-500 flex items-center gap-1 font-semibold">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Looking up supplier, LCSC & market pricing...
                        </span>
                      ) : it.sourceLabel ? (
                        <TechBadge tone={sourceTone(it.source)}>
                          <Tag className="w-2.5 h-2.5" />
                          <span>{it.sourceLabel}</span>
                        </TechBadge>
                      ) : (
                        <span className="text-[11px] text-slate-400 italic">
                          Awaiting pricing
                        </span>
                      )}

                      {it.notes && (
                        <span className="text-[11px] text-slate-400 truncate max-w-xs">
                          {it.notes}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Editable Unit Price & Line Total */}
                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <div className="flex flex-col items-end">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">
                      Unit price (€)
                    </span>
                    <input
                      type="number"
                      step="0.0001"
                      min="0"
                      value={it.price !== null ? it.price : ""}
                      placeholder="0.0000"
                      onChange={(e) => {
                        const val =
                          e.target.value === ""
                            ? null
                            : parseFloat(e.target.value);
                        setItems((prev) =>
                          prev.map((item) =>
                            item.component.id === it.component.id
                              ? { ...item, price: val }
                              : item
                          )
                        );
                      }}
                      className="w-28 px-2.5 py-1.5 text-right font-mono text-xs font-bold rounded-xl border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-[#0c1222] text-slate-900 dark:text-white outline-none focus:border-cyan-400"
                    />
                  </div>

                  <div className="w-24 text-right">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                      Line total
                    </p>
                    <p className="text-sm font-black font-mono text-emerald-500">
                      {lineTotal > 0 ? `${lineTotal.toFixed(2)} €` : "—"}
                    </p>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div className="px-6 py-4 border-t border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-[#080d1a]/80">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
            {stats.estimatedCount}
          </span>{" "}
          component(s) ready • Added value:{" "}
          <strong className="text-emerald-500 font-mono">
            +{stats.totalAddedValue.toFixed(2)} €
          </strong>
        </p>

        <div className="flex items-center gap-2.5">
          <GradientPillButton
            variant="secondary"
            size="sm"
            onClick={onClose}
            disabled={isSaving}
          >
            Cancel
          </GradientPillButton>
          <GradientPillButton
            variant="emerald"
            size="md"
            onClick={savePricesToDirectus}
            disabled={isSaving || stats.estimatedCount === 0}
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>Apply Prices to Inventory</span>
              </>
            )}
          </GradientPillButton>
        </div>
      </div>
    </AnimatedModal>
  );
}
