import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Bot,
  Play,
  Pause,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Sparkles,
  Check,
  X,
  Cpu,
  SlidersHorizontal,
} from "lucide-react";
import { directus, Component, ComponentPackage, ComponentType } from "../lib/directus";
import { updateItem } from "@directus/sdk";
import {
  ELECTRONIC_UNIT_GROUPS,
  toHumanValueAndUnit,
  toSiValueAndUnit,
} from "../lib/units";
import { AnimatedModal } from "./ui/animated-modal";
import { GradientPillButton } from "./ui/gradient-pill-button";
import { TechBadge } from "./ui/tech-badge";
import { toast } from "sonner";

export interface AgenticValueAnalyzerModalProps {
  isOpen: boolean;
  onClose: () => void;
  components: Component[];
  onUpdated?: () => void;
}

interface AnalyzedItemState {
  component: Component;
  status: "queued" | "analyzing" | "done" | "saved" | "error";
  value: string;
  unit: string;
  confidence: number;
  reason: string;
  error?: string;
}

export function AgenticValueAnalyzerModal({
  isOpen,
  onClose,
  components,
  onUpdated,
}: AgenticValueAnalyzerModalProps) {
  const [ollamaStatus, setOllamaStatus] = useState<{
    checking: boolean;
    available: boolean;
    model: string;
    error?: string;
  }>({ checking: true, available: false, model: "qwen2.5:1.5b" });

  const [onlyUnvalued, setOnlyUnvalued] = useState(true);
  const [autoSaveHighConf, setAutoSaveHighConf] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const pauseRequestedRef = useRef(false);

  const [queueItems, setQueueItems] = useState<AnalyzedItemState[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [isSavingBulk, setIsSavingBulk] = useState(false);

  // Check local Ollama status on modal open
  useEffect(() => {
    if (!isOpen) return;
    setOllamaStatus((prev) => ({ ...prev, checking: true }));
    fetch("/api/ollama/status")
      .then((r) => r.json())
      .then((data) => {
        setOllamaStatus({
          checking: false,
          available: Boolean(data.available),
          model: data.model || "qwen2.5:1.5b",
          error: data.error,
        });
      })
      .catch((err) => {
        setOllamaStatus({
          checking: false,
          available: false,
          model: "qwen2.5:1.5b",
          error: err.message || "Unable to reach backend",
        });
      });
  }, [isOpen]);

  // Build queue when modal opens or filter toggles (only when not running)
  useEffect(() => {
    if (!isOpen || isRunning) return;
    const targetList = onlyUnvalued
      ? components.filter((c) => !c.value || String(c.value).trim() === "")
      : components;

    setQueueItems(
      targetList.map((c) => {
        const human = toHumanValueAndUnit(c.value, c.unit);
        return {
          component: c,
          status: "queued",
          value: human.value || "",
          unit: human.unit || "",
          confidence: 0,
          reason: "",
        };
      })
    );
  }, [isOpen, onlyUnvalued, components, isRunning]);

  const stats = useMemo(() => {
    const total = queueItems.length;
    const queued = queueItems.filter((i) => i.status === "queued").length;
    const completed = queueItems.filter(
      (i) => i.status === "done" || i.status === "saved"
    ).length;
    const saved = queueItems.filter((i) => i.status === "saved").length;
    const errors = queueItems.filter((i) => i.status === "error").length;
    const pct = total > 0 ? Math.round(((total - queued) / total) * 100) : 0;
    return { total, queued, completed, saved, errors, pct };
  }, [queueItems]);

  const handleStartOrResume = async () => {
    if (!ollamaStatus.available) {
      toast.error("Ollama local n'est pas joignable sur le serveur.");
      return;
    }

    pauseRequestedRef.current = false;
    setIsRunning(true);

    // Snapshot of items currently queued
    const pendingIds = queueItems
      .filter((i) => i.status === "queued" || i.status === "error")
      .map((i) => i.component.id);

    for (const compId of pendingIds) {
      if (pauseRequestedRef.current) break;

      const currentItem = queueItems.find((q) => q.component.id === compId);
      if (!currentItem) continue;

      setActiveId(compId);
      setQueueItems((prev) =>
        prev.map((it) =>
          it.component.id === compId ? { ...it, status: "analyzing", error: undefined } : it
        )
      );

      try {
        const comp = currentItem.component;
        const catName =
          typeof comp.type === "object" && comp.type
            ? (comp.type as ComponentType).name
            : "";
        const pkgName =
          typeof comp.package === "object" && comp.package
            ? (comp.package as ComponentPackage).name
            : "";

        const res = await fetch("/api/ollama/extract-value", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: ollamaStatus.model,
            component: {
              id: comp.id,
              name: comp.name,
              description: comp.description,
              category: catName,
              packageName: pkgName,
            },
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Extraction failed");
        }

        const si = toSiValueAndUnit(data.value, data.unit);
        const human = toHumanValueAndUnit(si.value, si.unit);
        const extractedVal = human.value || "";
        const extractedUnit = human.unit || "";
        const confidence = Number(data.confidence) || 0;
        const reason = String(data.reason || "");

        let nextStatus: AnalyzedItemState["status"] = "done";

        if (autoSaveHighConf && confidence >= 75 && si.value) {
          try {
            await directus.request(
              updateItem("components", comp.id, {
                value: si.value,
                unit: si.unit || null,
              } as any)
            );
            nextStatus = "saved";
          } catch (saveErr: any) {
            console.warn("Directus auto-save warning:", saveErr);
          }
        }

        setQueueItems((prev) =>
          prev.map((it) =>
            it.component.id === compId
              ? {
                  ...it,
                  status: nextStatus,
                  value: extractedVal,
                  unit: extractedUnit,
                  confidence,
                  reason,
                }
              : it
          )
        );
      } catch (err: any) {
        setQueueItems((prev) =>
          prev.map((it) =>
            it.component.id === compId
              ? {
                  ...it,
                  status: "error",
                  error: err.message || "Erreur Ollama",
                }
              : it
          )
        );
      }
    }

    setActiveId(null);
    setIsRunning(false);
    if (!pauseRequestedRef.current) {
      toast.success("Analyse Ollama terminée !");
      onUpdated?.();
    }
  };

  const handlePause = () => {
    pauseRequestedRef.current = true;
    setIsRunning(false);
  };

  const handleSaveSingle = async (compId: number) => {
    const item = queueItems.find((q) => q.component.id === compId);
    if (!item) return;

    try {
      const si = toSiValueAndUnit(item.value, item.unit);
      await directus.request(
        updateItem("components", compId, {
          value: si.value,
          unit: si.value ? si.unit : null,
        } as any)
      );
      setQueueItems((prev) =>
        prev.map((q) => (q.component.id === compId ? { ...q, status: "saved" } : q))
      );
      toast.success(`Enregistré pour ${item.component.name}`);
      onUpdated?.();
    } catch (err: any) {
      toast.error(err.message || "Erreur lors de la sauvegarde Directus");
    }
  };

  const handleSaveAllReady = async () => {
    const ready = queueItems.filter(
      (q) => q.status === "done" && q.value.trim() !== ""
    );
    if (ready.length === 0) return;

    setIsSavingBulk(true);
    let savedCount = 0;
    for (const item of ready) {
      try {
        const si = toSiValueAndUnit(item.value, item.unit);
        if (!si.value) continue;
        await directus.request(
          updateItem("components", item.component.id, {
            value: si.value,
            unit: si.unit,
          } as any)
        );
        savedCount++;
        setQueueItems((prev) =>
          prev.map((q) =>
            q.component.id === item.component.id ? { ...q, status: "saved" } : q
          )
        );
      } catch (err) {
        console.error("Failed saving item", item.component.id, err);
      }
    }
    setIsSavingBulk(false);
    toast.success(`${savedCount} valeur(s) enregistrée(s) dans Directus`);
    onUpdated?.();
  };

  const unvaluedCount = useMemo(
    () => components.filter((c) => !c.value || String(c.value).trim() === "").length,
    [components]
  );

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={() => {
        if (isRunning) pauseRequestedRef.current = true;
        onClose();
      }}
      className="max-w-4xl w-[95vw] h-[88vh] flex flex-col"
    >
      {/* Header */}
      <div className="px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-xl bg-gradient-to-br from-blue-600/20 to-indigo-700/20 border border-blue-500/30 flex items-center justify-center text-blue-500 dark:text-blue-300">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                AI Value Agent (Local Ollama)
              </h2>
              {ollamaStatus.checking ? (
                <TechBadge tone="slate">Checking Ollama...</TechBadge>
              ) : ollamaStatus.available ? (
                <TechBadge tone="cyan" mono dot pulseDot>
                  {ollamaStatus.model}
                </TechBadge>
              ) : (
                <TechBadge tone="red" dot>
                  Offline
                </TechBadge>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              100% local inference • {unvaluedCount} component(s) currently without a value
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (isRunning) pauseRequestedRef.current = true;
            onClose();
          }}
          className="size-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Controls & Agentic Progress Strip */}
      <div className="px-6 py-4 border-b border-slate-200/70 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] space-y-3 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyUnvalued}
                disabled={isRunning}
                onChange={(e) => setOnlyUnvalued(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 accent-blue-600"
              />
              <span>Unanalyzed only ({unvaluedCount})</span>
            </label>

            <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSaveHighConf}
                onChange={(e) => setAutoSaveHighConf(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 accent-blue-600"
              />
              <span>Auto-save when confidence ≥ 75%</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            {!isRunning ? (
              <GradientPillButton
                variant="primary"
                size="sm"
                disabled={!ollamaStatus.available || stats.queued === 0}
                onClick={handleStartOrResume}
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  {stats.completed > 0 && stats.queued > 0
                    ? `Resume (${stats.queued} left)`
                    : `Start Agent (${stats.queued})`}
                </span>
              </GradientPillButton>
            ) : (
              <GradientPillButton variant="amber" size="sm" onClick={handlePause}>
                <Pause className="w-3.5 h-3.5" />
                <span>Pause Agent</span>
              </GradientPillButton>
            )}

            {queueItems.some((q) => q.status === "done" && q.value.trim() !== "") && (
              <GradientPillButton
                variant="secondary"
                size="sm"
                disabled={isSavingBulk}
                onClick={handleSaveAllReady}
              >
                {isSavingBulk ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5 text-blue-500" />
                )}
                <span>Apply Remaining</span>
              </GradientPillButton>
            )}
          </div>
        </div>

        {/* Agentic Live Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-slate-500 dark:text-slate-400 flex items-center gap-2">
              {isRunning && activeId ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
                  <span className="text-blue-500 dark:text-blue-300 font-semibold">
                    Analyzing #{activeId}...
                  </span>
                </>
              ) : (
                <>
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    Queue: {stats.queued} remaining • {stats.saved} saved • {stats.errors} errors
                  </span>
                </>
              )}
            </span>
            <span className="font-bold text-slate-700 dark:text-slate-200">
              {stats.pct}% ({stats.total - stats.queued}/{stats.total})
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-blue-600 via-blue-500 to-sky-400 transition-all duration-300"
              style={{ width: `${stats.pct}%` }}
            />
          </div>
        </div>

        {!ollamaStatus.checking && !ollamaStatus.available && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-500 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              Local Ollama unreachable ({ollamaStatus.error || "port 11434"}). Make sure{" "}
              <code className="font-mono">ollama serve</code> is running on your Raspberry Pi 4.
            </span>
          </div>
        )}
      </div>

      {/* Scrollable Queue / Live Results Feed */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-2.5">
        {queueItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Sparkles className="w-10 h-10 text-blue-500/50 mb-3" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              All components already have values!
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Uncheck &ldquo;Unanalyzed only&rdquo; above if you want to re-scan the entire catalog.
            </p>
          </div>
        ) : (
          queueItems.map((item) => {
            const isAnalyzing = item.status === "analyzing";
            const isSaved = item.status === "saved";
            const confTone =
              item.confidence >= 80 ? "cyan" : item.confidence >= 55 ? "amber" : "red";

            return (
              <div
                key={item.component.id}
                className={`rounded-xl border p-3.5 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                  isAnalyzing
                    ? "border-blue-500/60 bg-blue-500/10 ring-1 ring-blue-500/30"
                    : isSaved
                    ? "border-emerald-500/30 bg-emerald-500/5"
                    : item.status === "error"
                    ? "border-rose-500/30 bg-rose-500/5"
                    : "border-slate-200/80 dark:border-white/10 bg-white/70 dark:bg-white/[0.02]"
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="size-8 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200/70 dark:border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                    {isAnalyzing ? (
                      <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                    ) : isSaved ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    ) : item.status === "error" ? (
                      <AlertCircle className="w-4 h-4 text-rose-500" />
                    ) : (
                      <Cpu className="w-4 h-4 text-slate-400" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {item.component.name}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        #{item.component.id}
                      </span>
                      {(item.status === "done" || item.status === "saved") && (
                        <TechBadge tone={confTone} mono>
                          {item.confidence}% conf
                        </TechBadge>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {item.status === "analyzing"
                        ? "Reasoning on title & description..."
                        : item.status === "error"
                        ? item.error
                        : item.reason || "Waiting in queue..."}
                    </p>
                  </div>
                </div>

                {/* Editable Value + Unit + Save */}
                <div className="flex items-center gap-2 shrink-0 pl-11 lg:pl-0">
                  <input
                    type="text"
                    value={item.value}
                    disabled={isAnalyzing}
                    placeholder="Value"
                    onChange={(e) =>
                      setQueueItems((prev) =>
                        prev.map((q) =>
                          q.component.id === item.component.id
                            ? {
                                ...q,
                                value: e.target.value,
                                status: q.status === "saved" ? "done" : q.status,
                              }
                            : q
                        )
                      )
                    }
                    className="w-24 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white focus:border-blue-500 outline-none"
                  />

                  <select
                    value={item.unit}
                    disabled={isAnalyzing}
                    onChange={(e) =>
                      setQueueItems((prev) =>
                        prev.map((q) =>
                          q.component.id === item.component.id
                            ? {
                                ...q,
                                unit: e.target.value,
                                status: q.status === "saved" ? "done" : q.status,
                              }
                            : q
                        )
                      )
                    }
                    className="h-8 px-2 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white focus:border-blue-500 outline-none"
                  >
                    <option value="">—</option>
                    {ELECTRONIC_UNIT_GROUPS.map((grp) => (
                      <optgroup key={grp.label} label={grp.label}>
                        {grp.units.map((u) => (
                          <option key={u.value} value={u.value}>
                            {u.value}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>

                  {isSaved ? (
                    <TechBadge tone="emerald" mono>
                      Saved
                    </TechBadge>
                  ) : (
                    <GradientPillButton
                      variant="secondary"
                      size="xs"
                      disabled={isAnalyzing}
                      onClick={() => handleSaveSingle(item.component.id)}
                    >
                      Save
                    </GradientPillButton>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </AnimatedModal>
  );
}
