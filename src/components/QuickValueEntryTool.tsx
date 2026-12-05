import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Link } from "react-router-dom";
import MDEditor from "@uiw/react-md-editor";
import {
  Check,
  SkipForward,
  Undo2,
  Sparkles,
  Image as ImageIcon,
  Loader2,
  Search,
  ExternalLink,
  ZoomIn,
  X,
  CheckCircle2,
  Layers,
  Zap,
  MapPin,
  Cpu,
} from "lucide-react";
import { toast } from "sonner";
import { readItems, updateItem } from "@directus/sdk";
import {
  directus,
  Component,
  ComponentType,
  ComponentPackage,
  Box,
  getFileUrl,
} from "../lib/directus";
import {
  ELECTRONIC_UNIT_GROUPS,
  SiBaseUnit,
  extractCandidateValuesFromText,
  formatSiValue,
  getQuickUnitsForBase,
  inferCategoryValueSpec,
  toHumanValueAndUnit,
  toSiValueAndUnit,
} from "../lib/units";
import { CardSpotlight } from "./ui/card-spotlight";
import { GradientPillButton } from "./ui/gradient-pill-button";
import { TechBadge } from "./ui/tech-badge";
import { cn } from "../lib/utils";

export interface CategoryMetaHint {
  id: number;
  name: string;
  subcategory: string;
  eligible: boolean;
  targetMetric?: string | null;
  targetSiUnit?: SiBaseUnit | null;
}

export interface PendingValueProposalHint {
  id: string;
  componentId?: number;
  proposedValue?: string | null;
  proposedUnit?: string | null;
  confidence: number;
  reason: string;
}

interface QuickValueEntryToolProps {
  categoriesOverview?: CategoryMetaHint[];
  pendingValueProposals?: PendingValueProposalHint[];
  onSavedProposal?: () => void;
}

interface HistoryAction {
  componentId: number;
  componentName: string;
  previousSkipped: boolean;
  savedHumanValue?: string;
  savedHumanUnit?: string;
  savedSiValue?: string | null;
  savedSiUnit?: string | null;
}

function cleanDescriptionMarkdown(rawDesc: string, compName: string): string {
  const raw = (rawDesc || "").trim();
  if (!raw) return "*Aucune description enregistrée pour ce composant.*";

  const lines = raw.split(/\r?\n/);
  const cleaned: string[] = [];
  let inTechSpecs = false;
  let techSpecTableStarted = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (
      i === 0 &&
      /^#{1,3}\s+/.test(line) &&
      line.replace(/^#{1,3}\s+/, "").trim().toLowerCase() === compName.trim().toLowerCase()
    ) {
      continue;
    }

    if (/^###\s+Technical Specifications/i.test(line)) {
      inTechSpecs = true;
      techSpecTableStarted = false;
      cleaned.push(lines[i]);
      continue;
    } else if (/^#{1,4}\s+/.test(line)) {
      inTechSpecs = false;
    }

    if (inTechSpecs && /^-\s+\*\*([^*]+)\*\*\s*:\s*(.+)$/.test(line)) {
      const match = line.match(/^-\s+\*\*([^*]+)\*\*\s*:\s*(.+)$/);
      if (match) {
        if (!techSpecTableStarted) {
          cleaned.push("| Parameter | Specification |");
          cleaned.push("| :--- | :--- |");
          techSpecTableStarted = true;
        }
        cleaned.push(`| **${match[1].trim()}** | ${match[2].trim().replace(/、/g, ", ")} |`);
        continue;
      }
    }

    cleaned.push(lines[i]);
  }

  return cleaned.join("\n").trim() || "*Aucune description enregistrée.*";
}

export function QuickValueEntryTool({
  categoriesOverview,
  pendingValueProposals,
  onSavedProposal,
}: QuickValueEntryToolProps) {
  const [allUnvalued, setAllUnvalued] = useState<Component[]>([]);
  const [loading, setLoading] = useState(true);
  const [onlyEligibleCategories, setOnlyEligibleCategories] = useState(true);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [oneClickChipSaves, setOneClickChipSaves] = useState(true);

  const [activeComponentId, setActiveComponentId] = useState<number | null>(null);
  const [skippedIds, setSkippedIds] = useState<Set<number>>(new Set());
  const [history, setHistory] = useState<HistoryAction[]>([]);
  const [sessionSavedCount, setSessionSavedCount] = useState(0);

  const [inputValue, setInputValue] = useState("");
  const [selectedUnit, setSelectedUnit] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);

  const valueInputRef = useRef<HTMLInputElement>(null);
  const lastCategoryIdRef = useRef<number | null>(null);

  const fetchUnvaluedComponents = useCallback(async () => {
    setLoading(true);
    try {
      const data = await directus.request(
        readItems("components", {
          filter: {
            _or: [{ value: { _null: true } }, { value: { _empty: true } }],
          } as any,
          fields: [
            "id",
            "name",
            "description",
            "main_image",
            "quantity_available",
            "packet_reference",
            "url",
            "value",
            "unit",
            "type.id",
            "type.name",
            "type.subcategory",
            "package.id",
            "package.name",
            "location.id",
            "location.name",
            "location.unique_id",
            "other_images.directus_files_id",
          ] as any,
          sort: ["-id"],
          limit: -1,
        })
      );
      const list = ((Array.isArray(data) ? data : []) as unknown as Component[]).sort((a, b) => {
        const ta = typeof a.type === "object" && a.type ? (a.type as ComponentType) : null;
        const tb = typeof b.type === "object" && b.type ? (b.type as ComponentType) : null;
        const catA = `${ta?.name || ""} ${ta?.subcategory || ""}`;
        const catB = `${tb?.name || ""} ${tb?.subcategory || ""}`;
        return catA.localeCompare(catB) || (a.name || "").localeCompare(b.name || "");
      });
      setAllUnvalued(list);
    } catch (err) {
      console.error("Failed to fetch unvalued components:", err);
      toast.error("Impossible de charger les composants sans valeur");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUnvaluedComponents();
  }, [fetchUnvaluedComponents]);

  // Lookup map for category eligibility & SI unit
  const categorySpecMap = useMemo(() => {
    const map = new Map<
      number,
      {
        eligible: boolean;
        metric: string | null;
        siUnit: SiBaseUnit | null;
        defaultUnit: string | null;
      }
    >();

    if (categoriesOverview) {
      for (const c of categoriesOverview) {
        const inferred = inferCategoryValueSpec(c.name, c.subcategory);
        map.set(c.id, {
          eligible: c.eligible,
          metric: c.targetMetric || inferred.metric,
          siUnit: c.targetSiUnit || inferred.siUnit,
          defaultUnit: inferred.defaultUnit || c.targetSiUnit || null,
        });
      }
    }
    return map;
  }, [categoriesOverview]);

  const getSpecForComponent = useCallback(
    (comp: Component) => {
      const tObj = typeof comp.type === "object" && comp.type ? (comp.type as ComponentType) : null;
      const tid = tObj ? Number(tObj.id) : Number(comp.type);
      if (tid && categorySpecMap.has(tid)) {
        return categorySpecMap.get(tid)!;
      }
      return inferCategoryValueSpec(tObj?.name, tObj?.subcategory);
    },
    [categorySpecMap]
  );

  // Categories present in current unvalued list
  const availableCategories = useMemo(() => {
    const counts = new Map<number, { id: number; label: string; count: number; eligible: boolean }>();
    for (const c of allUnvalued) {
      const tObj = typeof c.type === "object" && c.type ? (c.type as ComponentType) : null;
      if (!tObj) continue;
      const spec = getSpecForComponent(c);
      if (onlyEligibleCategories && !spec.eligible) continue;

      const label = `${tObj.name}${tObj.subcategory ? ` › ${tObj.subcategory}` : ""}`;
      const existing = counts.get(tObj.id);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(tObj.id, { id: tObj.id, label, count: 1, eligible: spec.eligible });
      }
    }
    return Array.from(counts.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [allUnvalued, onlyEligibleCategories, getSpecForComponent]);

  // Filtered queue (unskipped first, skipped at the very end if needed)
  const filteredQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matching = allUnvalued.filter((c) => {
      const spec = getSpecForComponent(c);
      if (onlyEligibleCategories && !spec.eligible) return false;

      if (selectedCategoryFilter !== "all") {
        const tid = typeof c.type === "object" && c.type ? c.type.id : c.type;
        if (Number(tid) !== Number(selectedCategoryFilter)) return false;
      }

      if (q) {
        const tObj = typeof c.type === "object" && c.type ? (c.type as ComponentType) : null;
        const hay = `${c.name || ""} ${c.packet_reference || ""} ${tObj?.name || ""} ${
          tObj?.subcategory || ""
        } ${(c.description || "").slice(0, 300)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const unskipped = matching.filter((c) => !skippedIds.has(c.id));
    const skipped = matching.filter((c) => skippedIds.has(c.id));
    return [...unskipped, ...skipped];
  }, [allUnvalued, onlyEligibleCategories, selectedCategoryFilter, searchQuery, skippedIds, getSpecForComponent]);

  const unskippedRemainingCount = useMemo(
    () => filteredQueue.filter((c) => !skippedIds.has(c.id)).length,
    [filteredQueue, skippedIds]
  );

  // Keep activeComponentId pointing to a valid item in filteredQueue
  useEffect(() => {
    if (filteredQueue.length === 0) {
      setActiveComponentId(null);
      return;
    }
    const stillExists = filteredQueue.some((c) => c.id === activeComponentId);
    if (!stillExists) {
      setActiveComponentId(filteredQueue[0].id);
    }
  }, [filteredQueue, activeComponentId]);

  const activeComponent = useMemo(
    () => filteredQueue.find((c) => c.id === activeComponentId) || filteredQueue[0] || null,
    [filteredQueue, activeComponentId]
  );

  const activeSpec = useMemo(
    () => (activeComponent ? getSpecForComponent(activeComponent) : null),
    [activeComponent, getSpecForComponent]
  );

  const activeProposal = useMemo(() => {
    if (!activeComponent || !pendingValueProposals) return null;
    return (
      pendingValueProposals.find(
        (p) => Number(p.componentId) === Number(activeComponent.id) && p.proposedValue
      ) || null
    );
  }, [activeComponent, pendingValueProposals]);

  const detectedCandidates = useMemo(() => {
    if (!activeComponent) return [];
    const list = extractCandidateValuesFromText(
      activeComponent.name,
      activeComponent.description,
      activeSpec?.siUnit || null
    );

    // Prepend pending AI proposal if not already identical
    if (activeProposal?.proposedValue) {
      const human = toHumanValueAndUnit(activeProposal.proposedValue, activeProposal.proposedUnit);
      if (human.siValue && human.siUnit && human.value && human.unit) {
        const exists = list.some(
          (item) => item.siValue === human.siValue && item.siUnit === human.siUnit
        );
        if (!exists) {
          list.unshift({
            label: human.formatted,
            siValue: human.siValue,
            siUnit: human.siUnit as SiBaseUnit,
            humanValue: human.value,
            humanUnit: human.unit,
          });
        }
      }
    }

    return list.slice(0, 5);
  }, [activeComponent, activeSpec, activeProposal]);

  // Update input & default unit when switching to a new component
  useEffect(() => {
    if (!activeComponent) return;
    const tObj =
      typeof activeComponent.type === "object" && activeComponent.type
        ? (activeComponent.type as ComponentType)
        : null;
    const tid = tObj ? Number(tObj.id) : null;

    setInputValue("");

    if (activeProposal?.proposedValue) {
      const human = toHumanValueAndUnit(activeProposal.proposedValue, activeProposal.proposedUnit);
      setInputValue(human.value || "");
      setSelectedUnit(human.unit || activeSpec?.defaultUnit || activeSpec?.siUnit || "");
    } else if (tid !== lastCategoryIdRef.current) {
      setSelectedUnit(activeSpec?.defaultUnit || activeSpec?.siUnit || "");
    }

    lastCategoryIdRef.current = tid;
    requestAnimationFrame(() => {
      valueInputRef.current?.focus();
      valueInputRef.current?.select();
    });
  }, [activeComponent?.id]);

  // Live SI computation from current inputValue + selectedUnit
  const liveSiPreview = useMemo(() => {
    if (!inputValue.trim()) return null;
    const si = toSiValueAndUnit(
      inputValue.trim(),
      selectedUnit || null,
      activeSpec?.siUnit || null
    );
    if (!si.value) return null;
    const human = toHumanValueAndUnit(si.value, si.unit);
    return {
      siValue: si.value,
      siUnit: si.unit,
      formatted: human.formatted,
    };
  }, [inputValue, selectedUnit, activeSpec]);

  const advanceToNextFrom = useCallback(
    (justHandledId: number, nextList: Component[], nextSkipped: Set<number>) => {
      const currentIdx = filteredQueue.findIndex((c) => c.id === justHandledId);
      const remainingInFilter = nextList.filter((c) => {
        const spec = getSpecForComponent(c);
        if (onlyEligibleCategories && !spec.eligible) return false;
        if (selectedCategoryFilter !== "all") {
          const tid = typeof c.type === "object" && c.type ? c.type.id : c.type;
          if (Number(tid) !== Number(selectedCategoryFilter)) return false;
        }
        return true;
      });

      const unskipped = remainingInFilter.filter((c) => !nextSkipped.has(c.id));
      if (unskipped.length > 0) {
        const afterCurrent = filteredQueue
          .slice(currentIdx + 1)
          .find((c) => !nextSkipped.has(c.id) && nextList.some((n) => n.id === c.id));
        setActiveComponentId(afterCurrent ? afterCurrent.id : unskipped[0].id);
      } else if (remainingInFilter.length > 0) {
        setActiveComponentId(remainingInFilter[0].id);
      } else {
        setActiveComponentId(null);
      }
    },
    [filteredQueue, getSpecForComponent, onlyEligibleCategories, selectedCategoryFilter]
  );

  const saveValueForActive = useCallback(
    async (rawVal: string, rawUnit: string | null) => {
      if (!activeComponent || isSaving) return;
      const si = toSiValueAndUnit(rawVal, rawUnit, activeSpec?.siUnit || null);
      if (!si.value) {
        toast.error("Saisis une valeur numérique valide (ex: 10k, 4.7, 100nF)");
        return;
      }

      const compToSave = activeComponent;
      const human = toHumanValueAndUnit(si.value, si.unit);
      setIsSaving(true);

      try {
        await directus.request(
          updateItem("components", compToSave.id, {
            value: si.value,
            unit: si.unit || null,
          } as any)
        );

        // Also resolve any pending AI proposal for this component
        fetch(`/api/agent/component/${compToSave.id}/resolve`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ value: si.value, unit: si.unit }),
        })
          .then(() => {
            window.dispatchEvent(new Event("agent-proposals-updated"));
            onSavedProposal?.();
          })
          .catch(() => {});

        const wasSkipped = skippedIds.has(compToSave.id);
        setHistory((prev) => [
          {
            componentId: compToSave.id,
            componentName: compToSave.name,
            previousSkipped: wasSkipped,
            savedHumanValue: human.value || rawVal,
            savedHumanUnit: human.unit || rawUnit || "",
            savedSiValue: si.value,
            savedSiUnit: si.unit,
          },
          ...prev.slice(0, 29),
        ]);

        const updatedList = allUnvalued.filter((c) => c.id !== compToSave.id);
        setAllUnvalued(updatedList);
        setSessionSavedCount((n) => n + 1);
        toast.success(
          `${compToSave.name} → ${human.formatted} (SI: ${si.value}${si.unit ? ` ${si.unit}` : ""})`
        );

        advanceToNextFrom(compToSave.id, updatedList, skippedIds);
      } catch (err: any) {
        toast.error(err?.message || "Erreur lors de l'enregistrement Directus");
      } finally {
        setIsSaving(false);
      }
    },
    [activeComponent, isSaving, activeSpec, skippedIds, allUnvalued, advanceToNextFrom, onSavedProposal]
  );

  const handleSkip = useCallback(() => {
    if (!activeComponent || isSaving) return;
    const compId = activeComponent.id;
    const nextSkipped = new Set(skippedIds);
    nextSkipped.add(compId);
    setSkippedIds(nextSkipped);
    setHistory((prev) => [
      {
        componentId: compId,
        componentName: activeComponent.name,
        previousSkipped: skippedIds.has(compId),
      },
      ...prev.slice(0, 29),
    ]);
    advanceToNextFrom(compId, allUnvalued, nextSkipped);
  }, [activeComponent, isSaving, skippedIds, allUnvalued, advanceToNextFrom]);

  const handleUndo = useCallback(async () => {
    if (history.length === 0 || isSaving) return;
    const [last, ...rest] = history;
    setIsSaving(true);
    try {
      if (last.savedSiValue !== undefined) {
        // Clear saved value in Directus and reload item back into active workbench
        await directus.request(
          updateItem("components", last.componentId, {
            value: null,
            unit: null,
          } as any)
        );
        setSessionSavedCount((n) => Math.max(0, n - 1));
        await fetchUnvaluedComponents();
        setActiveComponentId(last.componentId);
        setTimeout(() => {
          setInputValue(last.savedHumanValue || "");
          setSelectedUnit(last.savedHumanUnit || "");
          valueInputRef.current?.focus();
          valueInputRef.current?.select();
        }, 60);
        toast.info(`Annulé pour ${last.componentName} — prêt à corriger`);
      } else {
        // Undo skip
        setSkippedIds((prev) => {
          const copy = new Set(prev);
          if (!last.previousSkipped) copy.delete(last.componentId);
          return copy;
        });
        setActiveComponentId(last.componentId);
      }
      setHistory(rest);
    } catch {
      toast.error("Impossible d'annuler la dernière action");
    } finally {
      setIsSaving(false);
    }
  }, [history, isSaving, fetchUnvaluedComponents]);

  // Global keyboard shortcuts (Alt+1..5 for chips, Ctrl+Z when input empty to undo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (zoomedImageUrl && e.key === "Escape") {
        setZoomedImageUrl(null);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const digit = Number(e.key);
        if (digit >= 1 && digit <= detectedCandidates.length) {
          e.preventDefault();
          const cand = detectedCandidates[digit - 1];
          if (oneClickChipSaves) {
            saveValueForActive(cand.humanValue, cand.humanUnit);
          } else {
            setInputValue(cand.humanValue);
            setSelectedUnit(cand.humanUnit);
            valueInputRef.current?.focus();
          }
        } else if (e.key.toLowerCase() === "s") {
          e.preventDefault();
          handleSkip();
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !inputValue) {
        if (history.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    zoomedImageUrl,
    detectedCandidates,
    oneClickChipSaves,
    saveValueForActive,
    handleSkip,
    handleUndo,
    inputValue,
    history.length,
  ]);

  const quickUnits = useMemo(
    () => getQuickUnitsForBase(activeSpec?.siUnit || null),
    [activeSpec?.siUnit]
  );

  // Collect all images for active component
  const activeImages = useMemo(() => {
    if (!activeComponent) return [];
    const urls: string[] = [];
    if (activeComponent.main_image) {
      const id =
        typeof activeComponent.main_image === "object"
          ? (activeComponent.main_image as any).id
          : activeComponent.main_image;
      if (id) urls.push(getFileUrl(id));
    }
    if (Array.isArray(activeComponent.other_images)) {
      for (const item of activeComponent.other_images) {
        const fid =
          typeof item.directus_files_id === "object"
            ? (item.directus_files_id as any)?.id
            : item.directus_files_id;
        if (fid) {
          const u = getFileUrl(fid);
          if (!urls.includes(u)) urls.push(u);
        }
      }
    }
    return urls;
  }, [activeComponent]);

  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  useEffect(() => {
    setSelectedImageIdx(0);
  }, [activeComponent?.id]);

  const totalSessionTarget = sessionSavedCount + unskippedRemainingCount;
  const progressPct =
    totalSessionTarget > 0 ? Math.round((sessionSavedCount / totalSessionTarget) * 100) : 100;

  return (
    <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pb-10 space-y-5">
      {/* Top Filter & Velocity Bar */}
      <CardSpotlight className="p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center rounded-full border border-slate-200/80 dark:border-white/10 bg-slate-100/80 dark:bg-[#080d1a] p-1">
              <button
                type="button"
                onClick={() => {
                  setOnlyEligibleCategories(true);
                  setSelectedCategoryFilter("all");
                }}
                className={cn(
                  "px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer",
                  onlyEligibleCategories
                    ? "bg-gradient-to-r from-blue-600 to-indigo-800 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                )}
              >
                Catégories à valeur
              </button>
              <button
                type="button"
                onClick={() => setOnlyEligibleCategories(false)}
                className={cn(
                  "px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer",
                  !onlyEligibleCategories
                    ? "bg-gradient-to-r from-blue-600 to-indigo-800 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                )}
              >
                Toutes ({allUnvalued.length})
              </button>
            </div>

            <select
              value={selectedCategoryFilter}
              onChange={(e) => setSelectedCategoryFilter(e.target.value)}
              className="h-9 px-3 rounded-full border border-slate-200/80 dark:border-white/10 bg-white dark:bg-[#080d1a] text-xs font-semibold text-slate-800 dark:text-slate-200 outline-none focus:border-blue-500 max-w-[240px]"
            >
              <option value="all">
                Toutes les sous-catégories ({filteredQueue.length})
              </option>
              {availableCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label} ({cat.count})
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrer MPN / réf..."
                className="h-9 pl-8 pr-7 rounded-full border border-slate-200/80 dark:border-white/10 bg-white dark:bg-[#080d1a] text-xs text-slate-900 dark:text-white outline-none focus:border-blue-500 w-44"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5 text-xs font-mono">
              <span className="text-emerald-500 dark:text-emerald-400 font-bold">
                {sessionSavedCount} saisi{sessionSavedCount > 1 ? "s" : ""}
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-600 dark:text-slate-300 font-bold">
                {unskippedRemainingCount} restant{unskippedRemainingCount > 1 ? "s" : ""}
              </span>
              <div className="w-24 h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {history.length > 0 && (
              <GradientPillButton
                variant="secondary"
                size="xs"
                disabled={isSaving}
                onClick={handleUndo}
                title="Annuler la dernière saisie ou reprise (Ctrl+Z)"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo</span>
              </GradientPillButton>
            )}
          </div>
        </div>
      </CardSpotlight>

      {loading ? (
        <CardSpotlight className="p-16 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-blue-500 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            Chargement des composants sans valeur...
          </p>
        </CardSpotlight>
      ) : !activeComponent ? (
        <CardSpotlight className="p-14 text-center space-y-3">
          <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Aucune valeur manquante dans cette sélection
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Tous les composants des catégories sélectionnées possèdent déjà une valeur enregistrée au format SI dans Directus.
          </p>
          {onlyEligibleCategories && allUnvalued.length > 0 && (
            <div className="pt-2">
              <GradientPillButton
                variant="secondary"
                size="sm"
                onClick={() => setOnlyEligibleCategories(false)}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Afficher toutes les catégories ({allUnvalued.length})</span>
              </GradientPillButton>
            </div>
          )}
        </CardSpotlight>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* MAIN WORKBENCH (9 cols on desktop) */}
          <div className="lg:col-span-8 xl:col-span-9 space-y-4">
            {/* FAST ENTRY ACTION BAR — placed at top so eyes & hands stay anchored */}
            <CardSpotlight className="p-5 sm:p-6 border-cyan-500/30">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveValueForActive(inputValue, selectedUnit || null);
                }}
                className="space-y-4"
              >
                {/* Header: Component Title + Category + Target SI Metric */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {(() => {
                        const tObj =
                          typeof activeComponent.type === "object" && activeComponent.type
                            ? (activeComponent.type as ComponentType)
                            : null;
                        return (
                          tObj && (
                            <TechBadge tone="indigo" size="sm">
                              {tObj.name}
                              {tObj.subcategory ? ` › ${tObj.subcategory}` : ""}
                            </TechBadge>
                          )
                        );
                      })()}
                      {typeof activeComponent.package === "object" && activeComponent.package && (
                        <TechBadge tone="slate" mono size="sm">
                          {(activeComponent.package as ComponentPackage).name}
                        </TechBadge>
                      )}
                      {activeComponent.packet_reference && (
                        <TechBadge tone="slate" mono size="sm">
                          {activeComponent.packet_reference}
                        </TechBadge>
                      )}
                      {typeof activeComponent.location === "object" && activeComponent.location && (
                        <TechBadge tone="slate" mono size="sm">
                          <MapPin className="w-3 h-3 text-indigo-400" />
                          {(activeComponent.location as Box).unique_id ||
                            (activeComponent.location as Box).name}
                        </TechBadge>
                      )}
                      {activeSpec?.metric && (
                        <TechBadge tone="cyan" mono size="sm">
                          Mesure : {activeSpec.metric}
                          {activeSpec.siUnit && !activeSpec.metric.includes("SI:")
                            ? ` (SI: ${activeSpec.siUnit})`
                            : ""}
                        </TechBadge>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight break-words">
                        {activeComponent.name}
                      </h2>
                      <Link
                        to={`/inventory/${activeComponent.id}`}
                        target="_blank"
                        title="Ouvrir la fiche complète dans un nouvel onglet"
                        className="text-slate-400 hover:text-cyan-400 transition-colors shrink-0"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </Link>
                    </div>
                  </div>

                  <span className="font-mono text-xs text-slate-400 shrink-0">
                    #{activeComponent.id}
                  </span>
                </div>

                {/* Detected 1-Click Value Chips (from Title, Description & AI Proposal) */}
                {detectedCandidates.length > 0 && (
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-300 mr-1">
                        <Zap className="w-3.5 h-3.5" />
                        Détecté :
                      </span>
                      {detectedCandidates.map((cand, idx) => {
                        const isFromAi =
                          activeProposal?.proposedValue === cand.siValue &&
                          activeProposal?.proposedUnit === cand.siUnit;
                        return (
                          <button
                            key={`${cand.siValue}-${cand.siUnit}`}
                            type="button"
                            disabled={isSaving}
                            onClick={() => {
                              if (oneClickChipSaves) {
                                saveValueForActive(cand.humanValue, cand.humanUnit);
                              } else {
                                setInputValue(cand.humanValue);
                                setSelectedUnit(cand.humanUnit);
                                valueInputRef.current?.focus();
                              }
                            }}
                            title={`Alt+${idx + 1} • Enregistre en SI: ${cand.siValue} ${cand.siUnit}`}
                            className={cn(
                              "inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-bold transition-all cursor-pointer border",
                              isFromAi
                                ? "border-cyan-400/50 bg-cyan-500/15 text-cyan-700 dark:text-cyan-200 hover:bg-cyan-500/25"
                                : "border-emerald-500/35 bg-white/80 dark:bg-slate-900/90 text-emerald-700 dark:text-emerald-300 hover:border-emerald-400 hover:bg-emerald-500/15"
                            )}
                          >
                            <span className="text-[10px] opacity-65">Alt+{idx + 1}</span>
                            {isFromAi && <Sparkles className="w-3 h-3 text-cyan-400" />}
                            <span>{cand.label}</span>
                            <span className="text-[10px] opacity-65">
                              ({cand.siValue} {cand.siUnit})
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={oneClickChipSaves}
                        onChange={(e) => setOneClickChipSaves(e.target.checked)}
                        className="w-3.5 h-3.5 accent-emerald-500"
                      />
                      <span>1-clic valide</span>
                    </label>
                  </div>
                )}

                {/* Input Row + Unit Quick Pills + Save/Skip */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <div className="relative flex-1 min-w-[180px]">
                    <input
                      ref={valueInputRef}
                      type="text"
                      value={inputValue}
                      disabled={isSaving}
                      onChange={(e) => setInputValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.preventDefault();
                          handleSkip();
                        }
                      }}
                      placeholder={
                        activeSpec?.siUnit === "Ω"
                          ? "Ex: 4k7, 10k, 100R, 470..."
                          : activeSpec?.siUnit === "F"
                          ? "Ex: 100n, 22p, 4.7u, 1000uF..."
                          : activeSpec?.siUnit === "H"
                          ? "Ex: 4.7u, 10uH, 100nH..."
                          : "Valeur (ex: 3.3V, 16MHz, 10k)..."
                      }
                      className="w-full h-11 px-4 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#080d1a] font-mono text-base font-bold text-slate-900 dark:text-white outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/20"
                    />
                  </div>

                  {/* Quick Unit Pills for Active Category */}
                  <div className="flex items-center gap-1 p-1 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-100/80 dark:bg-[#080d1a] overflow-x-auto">
                    {quickUnits.map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => {
                          setSelectedUnit(u);
                          valueInputRef.current?.focus();
                        }}
                        className={cn(
                          "px-2.5 py-1.5 rounded-lg font-mono text-xs font-bold transition-all cursor-pointer shrink-0",
                          selectedUnit === u
                            ? "bg-blue-600 text-white shadow-sm"
                            : "text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-white/[0.06]"
                        )}
                      >
                        {u}
                      </button>
                    ))}

                    <select
                      value={selectedUnit}
                      onChange={(e) => {
                        setSelectedUnit(e.target.value);
                        valueInputRef.current?.focus();
                      }}
                      title="Toutes les unités"
                      className="h-8 px-2 rounded-lg bg-transparent font-mono text-xs text-slate-600 dark:text-slate-300 outline-none cursor-pointer border-l border-slate-300/60 dark:border-white/10 ml-0.5"
                    >
                      <option value="" className="bg-slate-900 text-white">
                        Auto
                      </option>
                      {ELECTRONIC_UNIT_GROUPS.map((grp) => (
                        <optgroup
                          key={grp.label}
                          label={grp.label}
                          className="bg-slate-900 text-slate-300"
                        >
                          {grp.units.map((u) => (
                            <option key={u.value} value={u.value} className="bg-slate-900 text-white">
                              {u.value}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <GradientPillButton
                      type="submit"
                      variant="primary"
                      size="md"
                      disabled={isSaving || !inputValue.trim()}
                      className="h-11 px-5"
                    >
                      {isSaving ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      <span>Enregistrer (Entrée)</span>
                    </GradientPillButton>

                    <GradientPillButton
                      type="button"
                      variant="ghost"
                      size="md"
                      disabled={isSaving}
                      onClick={handleSkip}
                      title="Passer au suivant (Échap ou Alt+S)"
                      className="h-11 border border-slate-200 dark:border-white/10"
                    >
                      <SkipForward className="w-4 h-4" />
                      <span>Passer</span>
                    </GradientPillButton>
                  </div>
                </div>

                {/* Live SI Conversion Confirmation Line */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-0.5">
                  {liveSiPreview ? (
                    <div className="inline-flex items-center gap-2 font-mono">
                      <span className="text-slate-500 dark:text-slate-400">Affichage :</span>
                      <span className="font-bold text-cyan-600 dark:text-cyan-300">
                        {liveSiPreview.formatted}
                      </span>
                      <span className="text-slate-400">→</span>
                      <span className="text-slate-500 dark:text-slate-400">Stocké en SI :</span>
                      <span className="px-2 py-0.5 rounded-md bg-cyan-500/12 border border-cyan-500/25 font-bold text-cyan-700 dark:text-cyan-200">
                        {liveSiPreview.siValue}
                        {liveSiPreview.siUnit ? ` ${liveSiPreview.siUnit}` : ""}
                      </span>
                    </div>
                  ) : (
                    <span className="text-slate-400">
                      Astuce : tape directement <code className="font-mono text-slate-300">4k7</code>,{" "}
                      <code className="font-mono text-slate-300">100n</code>,{" "}
                      <code className="font-mono text-slate-300">22pF</code> ou{" "}
                      <code className="font-mono text-slate-300">3.3V</code> puis{" "}
                      <strong className="text-slate-300">Entrée</strong> (Échap = passer).
                    </span>
                  )}
                </div>
              </form>
            </CardSpotlight>

            {/* VISUAL EVIDENCE: MAIN IMAGE + FULL DESCRIPTION SIDE-BY-SIDE */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              {/* Main Image Panel */}
              <CardSpotlight className="md:col-span-5 p-4 flex flex-col gap-3">
                <div
                  onClick={() => {
                    if (activeImages[selectedImageIdx]) {
                      setZoomedImageUrl(activeImages[selectedImageIdx]);
                    }
                  }}
                  className={cn(
                    "relative w-full aspect-square max-h-[320px] rounded-xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-[#080d1a] flex items-center justify-center overflow-hidden p-3",
                    activeImages.length > 0 && "cursor-zoom-in group"
                  )}
                >
                  {activeImages[selectedImageIdx] ? (
                    <>
                      <img
                        src={activeImages[selectedImageIdx]}
                        alt={activeComponent.name}
                        referrerPolicy="no-referrer"
                        className="max-w-full max-h-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                      <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-950/75 text-white text-[10px] font-mono opacity-0 group-hover:opacity-100 transition-opacity">
                        <ZoomIn className="w-3 h-3" />
                        Zoom
                      </span>
                    </>
                  ) : (
                    <div className="text-center text-slate-400 space-y-2">
                      <ImageIcon className="w-10 h-10 mx-auto opacity-35" />
                      <p className="text-xs">Aucune image principale</p>
                    </div>
                  )}
                </div>

                {activeImages.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {activeImages.map((imgUrl, i) => (
                      <button
                        key={imgUrl}
                        type="button"
                        onClick={() => setSelectedImageIdx(i)}
                        className={cn(
                          "size-14 rounded-lg border bg-white dark:bg-slate-900 p-1 shrink-0 cursor-pointer transition-all",
                          selectedImageIdx === i
                            ? "border-cyan-400 ring-2 ring-cyan-400/25"
                            : "border-slate-200 dark:border-white/10 opacity-65 hover:opacity-100"
                        )}
                      >
                        <img
                          src={imgUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </CardSpotlight>

              {/* Description & Specs Panel */}
              <CardSpotlight className="md:col-span-7 p-5 max-h-[380px] overflow-y-auto">
                <div className="prose dark:prose-invert max-w-none text-slate-600 dark:text-slate-300 text-xs sm:text-sm leading-relaxed space-y-3 [&_code]:font-mono [&_table]:w-full [&_table]:border-collapse [&_th]:bg-slate-100 dark:[&_th]:bg-white/[0.05] [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:text-[11px] [&_th]:uppercase [&_td]:px-3 [&_td]:py-2 [&_td]:font-mono [&_td]:text-xs [&_td]:border-t [&_td]:border-slate-200 dark:[&_td]:border-white/10 [&_tr]:bg-transparent!">
                  <MDEditor.Markdown
                    source={cleanDescriptionMarkdown(
                      activeComponent.description || "",
                      activeComponent.name || ""
                    )}
                    style={{ backgroundColor: "transparent", color: "inherit" }}
                  />
                </div>
              </CardSpotlight>
            </div>
          </div>

          {/* UPCOMING QUEUE RAIL (3 cols on desktop) */}
          <CardSpotlight className="lg:col-span-4 xl:col-span-3 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-white/10">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                File d'attente ({filteredQueue.length})
              </span>
              {skippedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSkippedIds(new Set())}
                  className="text-[11px] font-mono text-blue-400 hover:underline cursor-pointer"
                >
                  Réinclure {skippedIds.size} passé(s)
                </button>
              )}
            </div>

            <div className="max-h-[540px] overflow-y-auto space-y-1.5 pr-1">
              {filteredQueue.slice(0, 80).map((comp) => {
                const isActive = comp.id === activeComponent.id;
                const isSkipped = skippedIds.has(comp.id);
                const tObj =
                  typeof comp.type === "object" && comp.type
                    ? (comp.type as ComponentType)
                    : null;
                const thumbId =
                  typeof comp.main_image === "object"
                    ? (comp.main_image as any)?.id
                    : comp.main_image;

                return (
                  <button
                    key={comp.id}
                    type="button"
                    onClick={() => setActiveComponentId(comp.id)}
                    className={cn(
                      "w-full text-left rounded-xl border p-2 flex items-center gap-2.5 transition-all cursor-pointer",
                      isActive
                        ? "border-cyan-400/60 bg-cyan-500/[0.10]"
                        : isSkipped
                        ? "border-slate-200/50 dark:border-white/5 opacity-55 hover:opacity-90"
                        : "border-slate-200/70 dark:border-white/8 bg-white/50 dark:bg-white/[0.02] hover:border-blue-500/35"
                    )}
                  >
                    <div className="size-10 rounded-lg border border-slate-200/70 dark:border-white/10 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden shrink-0 p-0.5">
                      {thumbId ? (
                        <img
                          src={getFileUrl(thumbId)}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <Cpu className="w-4 h-4 text-slate-400 opacity-50" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {comp.name}
                      </p>
                      <p className="text-[10px] font-mono text-slate-400 truncate">
                        {tObj ? `${tObj.name}${tObj.subcategory ? ` › ${tObj.subcategory}` : ""}` : `#${comp.id}`}
                        {isSkipped ? " • passé" : ""}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </CardSpotlight>
        </div>
      )}

      {/* Lightbox Modal for Main Image Zoom */}
      {zoomedImageUrl && (
        <div
          onClick={() => setZoomedImageUrl(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 cursor-zoom-out"
        >
          <button
            type="button"
            onClick={() => setZoomedImageUrl(null)}
            className="absolute top-5 right-5 size-10 rounded-full bg-white/10 border border-white/20 text-white flex items-center justify-center hover:bg-white/20 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={zoomedImageUrl}
            alt={activeComponent?.name || "Zoom"}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-w-[92vw] max-h-[88vh] object-contain rounded-2xl bg-white p-4 shadow-2xl cursor-default"
          />
        </div>
      )}
    </div>
  );
}
