import React, { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Wrench,
  Bot,
  MessageSquare,
  Barcode,
  Coins,
  Check,
  X,
  Loader2,
  Terminal,
  GitMerge,
  Cpu,
  Send,
  Square,
  RefreshCw,
  Sparkles,
  ChevronDown,
  Power,
  Zap,
  MoreHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import { directus, Component } from "../lib/directus";
import { readItems } from "@directus/sdk";
import {
  ELECTRONIC_UNIT_GROUPS,
  SiBaseUnit,
  toHumanValueAndUnit,
  toSiValueAndUnit,
} from "../lib/units";
import { AnimatedPillTabs } from "../components/ui/tabs";
import { CardSpotlight } from "../components/ui/card-spotlight";
import { GradientPillButton } from "../components/ui/gradient-pill-button";
import { TechBadge } from "../components/ui/tech-badge";
import { BatchBarcodes } from "./BatchBarcodes";
import { BatchAutoPricingModal } from "../components/BatchAutoPricingModal";
import { QuickValueEntryTool } from "../components/QuickValueEntryTool";
import { cn } from "../lib/utils";

type ToolsTab = "agent" | "values" | "chat" | "labels" | "pricing";

interface AgentProposal {
  id: string;
  type: "value_unit" | "category_merge";
  status: "pending" | "approved" | "dismissed";
  createdAt: string;
  confidence: number;
  reason: string;
  componentId?: number;
  componentName?: string;
  proposedValue?: string | null;
  proposedUnit?: string | null;
  sourceCategoryId?: number;
  sourceCategoryName?: string;
  sourceSubcategory?: string;
  targetCategoryId?: number;
  targetCategoryName?: string;
  targetSubcategory?: string;
  affectedCount?: number;
  targetCount?: number;
  sourceSamples?: string[];
  targetSamples?: string[];
}

interface AgentDebugLog {
  id: string;
  timestamp: string;
  task: string;
  model: string;
  durationMs: number;
  prompt: string;
  rawResponse: string;
  error?: string;
}

interface CategoryOverviewItem {
  id: number;
  name: string;
  subcategory: string;
  eligible: boolean;
  targetMetric?: string | null;
  targetSiUnit?: SiBaseUnit | null;
  classified: boolean;
  componentCount: number;
  missingValueCount?: number;
}

interface LiveDebugStream {
  task: string;
  model: string;
  startedAt: number;
  prompt: string;
  partialResponse: string;
}

interface AgentStateResponse {
  ollama: { available: boolean; model: string; models?: string[]; error?: string };
  autoLoopEnabled: boolean;
  isBusy: boolean;
  currentTask: string | null;
  liveDebugStream?: LiveDebugStream | null;
  lastWeeklyAuditAt: string | null;
  lastValueCategoryAuditAt?: string | null;
  lastValueCategoryReason?: string | null;
  eligibleValueCategoryCount?: number;
  categoriesOverview?: CategoryOverviewItem[];
  stats: { pending: number; approved: number; dismissed: number; total: number };
  proposals: AgentProposal[];
  debugLogs: AgentDebugLog[];
}

export function Tools() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTabParam = searchParams.get("tab") as ToolsTab | null;
  const [activeTab, setActiveTabState] = useState<ToolsTab>(
    initialTabParam && ["agent", "values", "chat", "labels", "pricing"].includes(initialTabParam)
      ? initialTabParam
      : "agent"
  );

  const setActiveTab = (next: ToolsTab) => {
    setActiveTabState(next);
    setSearchParams(
      (prev) => {
        if (next === "agent") prev.delete("tab");
        else prev.set("tab", next);
        return prev;
      },
      { replace: true }
    );
  };

  // Agent State
  const [agentState, setAgentState] = useState<AgentStateResponse | null>(null);
  const [loadingAgent, setLoadingAgent] = useState(true);
  const [proposalFilter, setProposalFilter] = useState<"pending" | "approved" | "all">("pending");
  const [showDebugLogs, setShowDebugLogs] = useState(false);
  const [isRunningAudit, setIsRunningAudit] = useState(false);
  const [isReclassifying, setIsReclassifying] = useState(false);
  const [isMigratingSi, setIsMigratingSi] = useState(false);
  const [showAgentMenu, setShowAgentMenu] = useState(false);
  const agentMenuRef = useRef<HTMLDivElement>(null);
  const [edits, setEdits] = useState<Record<string, { value: string; unit: string }>>({});
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  // Qwen Chat State
  const [chatMessages, setChatMessages] = useState<
    { role: "user" | "assistant"; content: string; durationMs?: number; tokensPerSec?: number; evalCount?: number }[]
  >([]);
  const [chatInput, setChatInput] = useState("");
  const [includeContext, setIncludeContext] = useState(true);
  const [selectedChatModel, setSelectedChatModel] = useState<string>("");
  const [isChatting, setIsChatting] = useState(false);
  const [chatElapsedSec, setChatElapsedSec] = useState(0);
  const [liveTokPerSec, setLiveTokPerSec] = useState<number>(0);
  const [preemptedNotice, setPreemptedNotice] = useState<string | null>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef<boolean>(true);
  const chatAbortRef = useRef<AbortController | null>(null);

  // Auto-Price State
  const [isPricingOpen, setIsPricingOpen] = useState(false);
  const [pricingComponents, setPricingComponents] = useState<Component[]>([]);
  const [loadingPricing, setLoadingPricing] = useState(false);

  const fetchAgentState = async () => {
    try {
      const res = await fetch("/api/agent/state");
      if (res.ok) {
        const data = (await res.json()) as AgentStateResponse;
        setAgentState(data);
      }
    } catch {
      // Ignore transient poll errors
    } finally {
      setLoadingAgent(false);
    }
  };

  useEffect(() => {
    if (activeTab !== "agent" && activeTab !== "chat" && activeTab !== "values") return;
    fetchAgentState();
    const intervalMs = activeTab === "agent" && showDebugLogs ? 1500 : 4000;
    const timer = setInterval(fetchAgentState, intervalMs);
    return () => clearInterval(timer);
  }, [activeTab, showDebugLogs]);

  // Default chat model & pre-warm in RAM when opening Chat tab
  useEffect(() => {
    const models = agentState?.ollama?.models || [];
    if (!selectedChatModel && models.length > 0) {
      const fastModel = models.find((m) => m.includes("0.5b")) || agentState?.ollama?.model || models[0];
      setSelectedChatModel(fastModel);
    }
  }, [agentState?.ollama?.models, agentState?.ollama?.model, selectedChatModel]);

  useEffect(() => {
    if (activeTab !== "chat" || !selectedChatModel) return;
    fetch("/api/ollama/warmup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: selectedChatModel }),
    }).catch(() => {});
  }, [activeTab, selectedChatModel]);

  useEffect(() => {
    if (activeTab !== "chat" || !shouldAutoScrollRef.current) return;
    const el = chatContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [chatMessages, activeTab]);

  useEffect(() => {
    if (!isChatting) {
      setChatElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setChatElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isChatting]);

  const handleToggleAutoLoop = async () => {
    if (!agentState) return;
    try {
      const res = await fetch("/api/agent/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !agentState.autoLoopEnabled }),
      });
      if (res.ok) {
        const d = await res.json();
        setAgentState((prev) => (prev ? { ...prev, autoLoopEnabled: d.autoLoopEnabled } : prev));
        toast.success(
          d.autoLoopEnabled ? "Background AI agent enabled" : "Background AI agent paused"
        );
      }
    } catch {
      toast.error("Failed to toggle background agent");
    }
  };

  const handleRunFullCycle = async () => {
    try {
      const res = await fetch("/api/agent/run-cycle", { method: "POST" });
      if (!res.ok) throw new Error("Failed to start full cycle");
      const data = await res.json();
      setAgentState(data);
      toast.success("Full weekly AI cycle started");
    } catch (err: any) {
      toast.error(err.message || "Failed to start full cycle");
    }
  };

  const handleRunWeeklyAudit = async () => {
    setIsRunningAudit(true);
    try {
      const res = await fetch("/api/agent/run-audit", { method: "POST" });
      if (!res.ok) throw new Error("Audit failed");
      const data = await res.json();
      setAgentState(data);
      toast.success("Category audit completed by Qwen");
    } catch (err: any) {
      toast.error(err.message || "Category audit failed");
    } finally {
      setIsRunningAudit(false);
    }
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (agentMenuRef.current && !agentMenuRef.current.contains(e.target as Node)) {
        setShowAgentMenu(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const handleMigrateSi = async () => {
    setIsMigratingSi(true);
    setShowAgentMenu(false);
    try {
      const res = await fetch("/api/agent/migrate-si", { method: "POST" });
      if (!res.ok) throw new Error("SI migration failed");
      const data = await res.json();
      toast.success(
        data.migrated > 0
          ? `${data.migrated} composant(s) converti(s) au format SI`
          : `Vérifié (${data.scanned} composants) : déjà tous au format SI`
      );
      await fetchAgentState();
    } catch (err: any) {
      toast.error(err.message || "Erreur de normalisation SI");
    } finally {
      setIsMigratingSi(false);
    }
  };

  const handleReclassifyCategories = async () => {
    setIsReclassifying(true);
    try {
      const res = await fetch("/api/agent/reclassify-categories", { method: "POST" });
      if (!res.ok) throw new Error("Reclassification failed");
      const data = await res.json();
      setAgentState(data);
      toast.success("Qwen Stage-1 category filter updated");
    } catch (err: any) {
      toast.error(err.message || "Category classification failed");
    } finally {
      setIsReclassifying(false);
    }
  };

  const handleApprove = async (p: AgentProposal) => {
    setResolvingId(p.id);
    try {
      const override = edits[p.id];
      const res = await fetch(`/api/agent/proposals/${p.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          p.type === "value_unit"
            ? {
                value: override ? override.value : p.proposedValue,
                unit: override ? override.unit : p.proposedUnit,
              }
            : {}
        ),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Approval failed");
      }
      const srcLabel = p.sourceSubcategory
        ? `${p.sourceCategoryName} › ${p.sourceSubcategory}`
        : p.sourceCategoryName;
      const tgtLabel = p.targetSubcategory
        ? `${p.targetCategoryName} › ${p.targetSubcategory}`
        : p.targetCategoryName;
      toast.success(
        p.type === "category_merge"
          ? `Merged "${srcLabel}" (#${p.sourceCategoryId}) into "${tgtLabel}" (#${p.targetCategoryId})`
          : `Saved value for ${p.componentName}`
      );
      await fetchAgentState();
      window.dispatchEvent(new Event("agent-proposals-updated"));
    } catch (err: any) {
      toast.error(err.message || "Failed to apply proposal");
    } finally {
      setResolvingId(null);
    }
  };

  const handleDismiss = async (id: string) => {
    setResolvingId(id);
    try {
      await fetch(`/api/agent/proposals/${id}/dismiss`, { method: "POST" });
      await fetchAgentState();
      window.dispatchEvent(new Event("agent-proposals-updated"));
    } catch {
      toast.error("Failed to dismiss proposal");
    } finally {
      setResolvingId(null);
    }
  };

  const handleSendChat = async (promptText?: string) => {
    const text = (promptText ?? chatInput).trim();
    if (!text || isChatting) return;

    const historyPayload = [
      ...chatMessages.map((m) => ({ role: m.role, content: m.content })),
      { role: "user" as const, content: text },
    ];

    shouldAutoScrollRef.current = true;
    setChatMessages((prev) => [
      ...prev,
      { role: "user", content: text },
      { role: "assistant", content: "" },
    ]);
    if (!promptText) setChatInput("");
    setIsChatting(true);
    setLiveTokPerSec(0);
    setPreemptedNotice(null);

    const abortController = new AbortController();
    chatAbortRef.current = abortController;

    let streamedTokenCount = 0;
    let firstTokenAt: number | null = null;

    try {
      const res = await fetch("/api/ollama/chat-stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abortController.signal,
        body: JSON.stringify({
          messages: historyPayload,
          includeInventoryContext: includeContext,
          model: selectedChatModel || undefined,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";

        for (const ev of events) {
          const line = ev.trim();
          if (!line.startsWith("data:")) continue;
          try {
            const payload = JSON.parse(line.slice(5).trim());
            if (payload.error) throw new Error(payload.error);
            if (payload.status?.type === "preempted") {
              setPreemptedNotice(
                `Paused background task (${payload.status.interruptedTask || "AI scan"}) to prioritize chat — will auto-resume.`
              );
            }
            if (payload.token) {
              if (firstTokenAt === null) firstTokenAt = Date.now();
              streamedTokenCount += 1;
              const elapsedSec = Math.max(0.25, (Date.now() - firstTokenAt) / 1000);
              setLiveTokPerSec(Number((streamedTokenCount / elapsedSec).toFixed(1)));
              setChatMessages((prev) => {
                const updated = [...prev];
                const lastIdx = updated.length - 1;
                if (lastIdx >= 0 && updated[lastIdx].role === "assistant") {
                  updated[lastIdx] = {
                    ...updated[lastIdx],
                    content: updated[lastIdx].content + payload.token,
                  };
                }
                return updated;
              });
            }
            if (payload.done && payload.durationMs !== undefined) {
              setChatMessages((prev) => {
                const updated = [...prev];
                const lastIdx = updated.length - 1;
                if (lastIdx >= 0 && updated[lastIdx].role === "assistant") {
                  updated[lastIdx] = {
                    ...updated[lastIdx],
                    durationMs: payload.durationMs,
                    tokensPerSec: payload.tokensPerSec,
                    evalCount: payload.evalCount,
                  };
                }
                return updated;
              });
            }
          } catch (e: any) {
            if (e.message && !e.message.includes("JSON")) throw e;
          }
        }
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || abortController.signal.aborted) {
        toast.info("Generation stopped");
      } else {
        toast.error(err.message || "Failed to reach Qwen");
        setChatMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last?.role === "assistant" && !last.content) {
            return prev.slice(0, -1);
          }
          return prev;
        });
      }
    } finally {
      if (chatAbortRef.current === abortController) chatAbortRef.current = null;
      setIsChatting(false);
      setLiveTokPerSec(0);
      setPreemptedNotice(null);
    }
  };

  const handleStopChat = () => {
    chatAbortRef.current?.abort();
  };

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

  const visibleProposals = (agentState?.proposals || []).filter((p) => {
    if (proposalFilter === "all") return true;
    return p.status === proposalFilter;
  });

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
                Lab Tools & Local AI
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Weekly SI extraction, fast manual value entry, local Qwen chat, batch labels, and valuation.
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
                value: "agent",
                label: (
                  <span className="flex items-center gap-1.5">
                    <span>AI Agent</span>
                    {agentState && agentState.stats.pending > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-white/20 font-mono text-[10px]">
                        {agentState.stats.pending}
                      </span>
                    )}
                  </span>
                ),
                icon: <Bot className="w-3.5 h-3.5" />,
              },
              {
                value: "values",
                label: (
                  <span className="flex items-center gap-1.5">
                    <span>Saisie Valeurs</span>
                    {agentState?.categoriesOverview && (() => {
                      const missing = agentState.categoriesOverview
                        .filter((c) => c.eligible)
                        .reduce((acc, c) => acc + (c.missingValueCount || 0), 0);
                      return missing > 0 ? (
                        <span className="px-1.5 py-0.2 rounded-full bg-cyan-500/25 font-mono text-[10px]">
                          {missing}
                        </span>
                      ) : null;
                    })()}
                  </span>
                ),
                icon: <Zap className="w-3.5 h-3.5" />,
              },
              {
                value: "chat",
                label: "Chat Qwen",
                icon: <MessageSquare className="w-3.5 h-3.5" />,
              },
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

      {/* TAB 1: AUTONOMOUS AI AGENT & VALIDATION INBOX */}
      {activeTab === "agent" && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pb-10 space-y-6">
          {/* Status & Controls Card */}
          <CardSpotlight className="p-5 sm:p-6 overflow-visible z-20">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    Background Ollama Agent
                  </span>
                  {loadingAgent ? (
                    <TechBadge tone="slate">Connecting...</TechBadge>
                  ) : agentState?.ollama.available ? (
                    <TechBadge tone="cyan" mono dot pulseDot={agentState.isBusy}>
                      {agentState.ollama.model} •{" "}
                      {!agentState.autoLoopEnabled
                        ? "Paused"
                        : agentState.isBusy
                        ? "Running Cycle"
                        : "Cycle Complete (Weekly Sleep)"}
                    </TechBadge>
                  ) : (
                    <TechBadge tone="red" dot>
                      Ollama Offline
                    </TechBadge>
                  )}
                  {agentState?.isBusy && agentState.currentTask && (
                    <TechBadge tone="indigo" mono className="max-w-full truncate">
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                      <span className="truncate">{agentState.currentTask}</span>
                    </TechBadge>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <GradientPillButton
                    variant="primary"
                    size="sm"
                    disabled={agentState?.isBusy || !agentState?.ollama.available}
                    onClick={handleRunFullCycle}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Run Cycle Now</span>
                  </GradientPillButton>

                  <GradientPillButton
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowDebugLogs((v) => !v)}
                    className="border border-slate-200/80 dark:border-white/10"
                  >
                    <Terminal className="w-3.5 h-3.5 text-blue-400" />
                    <span>Qwen Debug ({agentState?.debugLogs.length || 0})</span>
                    <ChevronDown
                      className={cn(
                        "w-3.5 h-3.5 transition-transform",
                        showDebugLogs && "rotate-180"
                      )}
                    />
                  </GradientPillButton>

                  {/* Actions Dropdown Menu */}
                  <div ref={agentMenuRef} className="relative">
                    <GradientPillButton
                      variant="secondary"
                      size="sm"
                      onClick={() => setShowAgentMenu((v) => !v)}
                    >
                      <MoreHorizontal className="w-4 h-4" />
                      <span>Actions</span>
                      <ChevronDown
                        className={cn(
                          "w-3.5 h-3.5 transition-transform",
                          showAgentMenu && "rotate-180"
                        )}
                      />
                    </GradientPillButton>

                    {showAgentMenu && (
                      <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-200 dark:border-white/12 bg-white dark:bg-[#0b1120] p-1.5 shadow-[0_18px_45px_-10px_rgba(0,0,0,0.75)] z-50 space-y-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setShowAgentMenu(false);
                            handleToggleAutoLoop();
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer text-left"
                        >
                          <Power className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>
                            {agentState?.autoLoopEnabled
                              ? "Mettre en pause la boucle auto"
                              : "Reprendre la boucle auto"}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={isRunningAudit || !agentState?.ollama.available}
                          onClick={() => {
                            setShowAgentMenu(false);
                            handleRunWeeklyAudit();
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-45 transition-colors cursor-pointer text-left"
                        >
                          <GitMerge className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                          <span>Audit fusion sous-catégories</span>
                        </button>

                        <button
                          type="button"
                          disabled={isReclassifying || !agentState?.ollama.available}
                          onClick={() => {
                            setShowAgentMenu(false);
                            handleReclassifyCategories();
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-45 transition-colors cursor-pointer text-left"
                        >
                          <RefreshCw className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                          <span>Re-scanner les catégories (Stage 1)</span>
                        </button>

                        <button
                          type="button"
                          disabled={isMigratingSi}
                          onClick={handleMigrateSi}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-45 transition-colors cursor-pointer text-left"
                        >
                          <Cpu className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>Normaliser l'existant en SI</span>
                        </button>

                        <div className="my-1 border-t border-slate-200/70 dark:border-white/8" />

                        <button
                          type="button"
                          onClick={() => {
                            setShowAgentMenu(false);
                            setActiveTab("values");
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-cyan-600 dark:text-cyan-300 hover:bg-cyan-500/10 transition-colors cursor-pointer text-left"
                        >
                          <Zap className="w-3.5 h-3.5 shrink-0" />
                          <span>Ouvrir Saisie Valeurs manuelle</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200/60 dark:border-white/8 pt-2.5">
                Weekly pipeline: normalizes existing values to SI, classifies categories & target SI units, checks subcategory merges pair-by-pair, and extracts missing component values in SI format.
              </p>
            </div>
          </CardSpotlight>

          {/* Qwen Live Debug Inspector */}
          {showDebugLogs && (
            <CardSpotlight className="p-5 sm:p-6 border-blue-500/30">
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Terminal className="w-4 h-4 text-blue-400" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Qwen Live Inspector & Category Matrix
                    </h3>
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-mono text-emerald-400">
                      <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      LIVE 1.5s
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">
                    {agentState?.debugLogs.length || 0} traces recorded
                  </span>
                </div>

                {/* Live Active Stream Box */}
                {(agentState?.liveDebugStream || agentState?.isBusy) && (
                  <div className="rounded-xl border border-blue-500/35 bg-blue-500/[0.07] p-3.5 space-y-2 font-mono text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-bold text-blue-300">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                        {agentState?.liveDebugStream?.task || agentState?.currentTask}
                      </span>
                      {agentState?.liveDebugStream && (
                        <span className="text-[10px] text-blue-300/80">
                          {agentState.liveDebugStream.model} •{" "}
                          {Math.max(
                            0,
                            Math.round((Date.now() - agentState.liveDebugStream.startedAt) / 1000)
                          )}
                          s elapsed
                        </span>
                      )}
                    </div>
                    {agentState?.liveDebugStream?.prompt && (
                      <div className="text-[11px] text-slate-300 whitespace-pre-wrap break-words max-h-28 overflow-y-auto bg-black/25 rounded-lg p-2">
                        <strong className="text-slate-400">Prompt:</strong>{" "}
                        {agentState.liveDebugStream.prompt}
                      </div>
                    )}
                    {agentState?.liveDebugStream?.partialResponse && (
                      <div className="text-[11px] text-emerald-300 whitespace-pre-wrap break-words bg-black/30 rounded-lg p-2 border border-emerald-500/20">
                        <strong className="text-emerald-400">Live Output:</strong>{" "}
                        {agentState.liveDebugStream.partialResponse}
                      </div>
                    )}
                  </div>
                )}

                {/* Directus Categories Live Matrix */}
                <div className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Directus Categories • Qwen Stage-1 Value Filter
                      </h4>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {agentState?.categoriesOverview
                          ? `${agentState.categoriesOverview.filter((c) => c.eligible).length} selected for value scan / ${agentState.categoriesOverview.length} total`
                          : "Loading categories..."}
                        {agentState?.lastValueCategoryReason
                          ? ` — Qwen: "${agentState.lastValueCategoryReason}"`
                          : ""}
                      </p>
                    </div>
                    <GradientPillButton
                      variant="secondary"
                      size="xs"
                      disabled={isReclassifying || !agentState?.ollama.available}
                      onClick={handleReclassifyCategories}
                    >
                      {isReclassifying ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      <span>Re-scan Categories</span>
                    </GradientPillButton>
                  </div>

                  {agentState?.categoriesOverview && agentState.categoriesOverview.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                      {agentState.categoriesOverview.map((cat) => (
                        <div
                          key={cat.id}
                          className={cn(
                            "rounded-lg border px-2.5 py-2 text-[11px] flex items-center justify-between gap-2",
                            cat.eligible
                              ? "border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-100"
                              : "border-slate-200/70 dark:border-white/8 bg-white/50 dark:bg-white/[0.02] text-slate-400"
                          )}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate text-slate-900 dark:text-white">
                              {cat.name}
                              {cat.subcategory ? ` › ${cat.subcategory}` : ""}
                            </div>
                            <div className="font-mono text-[10px] text-slate-400 truncate">
                              ID #{cat.id} • {cat.componentCount} parts
                              {cat.missingValueCount ? ` (${cat.missingValueCount} sans val.)` : ""}
                              {cat.targetMetric ? ` • ${cat.targetMetric}` : ""}
                            </div>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 px-2 py-0.5 rounded-full font-mono text-[10px] font-bold",
                              cat.eligible
                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                : cat.classified
                                ? "bg-slate-500/15 text-slate-400"
                                : "bg-amber-500/15 text-amber-300"
                            )}
                          >
                            {cat.eligible ? "Value ✓" : cat.classified ? "Excluded" : "Pending"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Past Inference Logs */}
                <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
                  {(!agentState?.debugLogs || agentState.debugLogs.length === 0) ? (
                    <p className="text-xs text-slate-500 py-4 text-center">
                      No Ollama inference traces recorded yet.
                    </p>
                  ) : (
                    agentState.debugLogs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50 dark:bg-[#060913] p-3 text-xs space-y-1.5 font-mono"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-blue-500 dark:text-blue-300">
                            {log.task}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {log.model} • {log.durationMs}ms •{" "}
                            {new Date(log.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-pre-wrap break-words">
                          <strong className="text-slate-700 dark:text-slate-300">Prompt:</strong>{" "}
                          {log.prompt}
                        </div>
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-300 whitespace-pre-wrap break-words">
                          <strong>Response:</strong>{" "}
                          {log.error ? `ERROR: ${log.error}` : log.rawResponse}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </CardSpotlight>
          )}

          {/* Proposals Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Agent Proposals for Validation
            </h2>
            <div className="flex items-center gap-1.5 rounded-full border border-slate-200/80 dark:border-white/10 bg-white/80 dark:bg-[#0c1222]/80 p-1">
              {(["pending", "approved", "all"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setProposalFilter(f)}
                  className={cn(
                    "px-3 py-1 rounded-full text-xs font-semibold capitalize transition-all cursor-pointer",
                    proposalFilter === f
                      ? "bg-gradient-to-r from-blue-600 to-indigo-800 text-white"
                      : "text-slate-500 dark:text-slate-400 hover:text-white"
                  )}
                >
                  {f} (
                  {f === "pending"
                    ? agentState?.stats.pending || 0
                    : f === "approved"
                    ? agentState?.stats.approved || 0
                    : agentState?.stats.total || 0}
                  )
                </button>
              ))}
            </div>
          </div>

          {/* Proposals Feed */}
          <div className="space-y-3">
            {visibleProposals.length === 0 ? (
              <CardSpotlight className="p-12 text-center">
                <Bot className="w-10 h-10 text-blue-500/40 mx-auto mb-3" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  No {proposalFilter === "all" ? "" : proposalFilter} proposals right now
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Qwen continues scanning quietly in the background and will surface new suggestions here.
                </p>
              </CardSpotlight>
            ) : (
              visibleProposals.map((p) => {
                const human =
                  p.type === "value_unit"
                    ? toHumanValueAndUnit(p.proposedValue, p.proposedUnit)
                    : { value: null, unit: null, siValue: null, siUnit: null };
                const editVal = edits[p.id]?.value ?? (human.value || "");
                const editUnit = edits[p.id]?.unit ?? (human.unit || "");
                const liveSi =
                  p.type === "value_unit" && editVal
                    ? toSiValueAndUnit(editVal, editUnit)
                    : { value: human.siValue, unit: human.siUnit };
                const isPending = p.status === "pending";
                const isBusy = resolvingId === p.id;

                return (
                  <CardSpotlight key={p.id} className="p-4 sm:p-5">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        <div className="size-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-500 dark:text-blue-300 shrink-0">
                          {p.type === "category_merge" ? (
                            <GitMerge className="w-5 h-5" />
                          ) : (
                            <Cpu className="w-5 h-5" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <TechBadge tone={p.type === "category_merge" ? "amber" : "cyan"}>
                              {p.type === "category_merge" ? "Category Merge" : "Value & Unit"}
                            </TechBadge>
                            <TechBadge tone="slate" mono>
                              {p.confidence}% conf
                            </TechBadge>
                            {p.status !== "pending" && (
                              <TechBadge tone={p.status === "approved" ? "emerald" : "slate"}>
                                {p.status}
                              </TechBadge>
                            )}
                          </div>

                          {p.type === "category_merge" ? (
                            <div className="space-y-2.5">
                              <p className="text-sm font-bold text-slate-900 dark:text-white">
                                Merge duplicate{" "}
                                {p.sourceSubcategory || p.targetSubcategory
                                  ? "subcategories"
                                  : "categories"}
                              </p>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                                {/* Source Category Card */}
                                <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.06] p-3 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-rose-400">
                                      Source (Will be deleted)
                                    </span>
                                    <span className="font-mono text-[11px] text-slate-400">
                                      ID #{p.sourceCategoryId} • {p.affectedCount ?? 0} parts
                                    </span>
                                  </div>
                                  <div className="space-y-0.5">
                                    <p className="text-[11px] text-slate-400">
                                      Category:{" "}
                                      <span className="font-bold text-slate-900 dark:text-white">
                                        {p.sourceCategoryName}
                                      </span>
                                    </p>
                                    <p className="text-[11px] text-slate-400">
                                      Subcategory:{" "}
                                      <span className="font-bold text-slate-900 dark:text-white">
                                        {p.sourceSubcategory || "(none)"}
                                      </span>
                                    </p>
                                  </div>
                                  <p className="text-[11px] font-mono text-slate-400 truncate pt-0.5">
                                    {p.sourceSamples && p.sourceSamples.length > 0
                                      ? `Examples: ${p.sourceSamples.join(", ")}`
                                      : "No sample components"}
                                  </p>
                                </div>

                                {/* Target Category Card */}
                                <div className="rounded-xl border border-blue-500/25 bg-blue-500/[0.06] p-3 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-blue-400">
                                      Target (Will be kept)
                                    </span>
                                    <span className="font-mono text-[11px] text-slate-400">
                                      ID #{p.targetCategoryId} • {p.targetCount ?? 0} →{" "}
                                      {(p.targetCount ?? 0) + (p.affectedCount ?? 0)} parts
                                    </span>
                                  </div>
                                  <div className="space-y-0.5">
                                    <p className="text-[11px] text-slate-400">
                                      Category:{" "}
                                      <span className="font-bold text-slate-900 dark:text-white">
                                        {p.targetCategoryName}
                                      </span>
                                    </p>
                                    <p className="text-[11px] text-slate-400">
                                      Subcategory:{" "}
                                      <span className="font-bold text-slate-900 dark:text-white">
                                        {p.targetSubcategory || "(none)"}
                                      </span>
                                    </p>
                                  </div>
                                  <p className="text-[11px] font-mono text-slate-400 truncate pt-0.5">
                                    {p.targetSamples && p.targetSamples.length > 0
                                      ? `Examples: ${p.targetSamples.join(", ")}`
                                      : "No sample components"}
                                  </p>
                                </div>
                              </div>

                              {/* Explicit Merge Result Banner */}
                              <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] flex flex-wrap items-center gap-x-4 gap-y-1">
                                <span className="font-mono font-bold uppercase tracking-wider text-slate-400">
                                  Result after merge:
                                </span>
                                <span className="text-slate-300">
                                  Category:{" "}
                                  <strong className="text-white">{p.targetCategoryName}</strong>
                                </span>
                                <span className="text-slate-300">
                                  Subcategory:{" "}
                                  <strong className="text-white">
                                    {p.targetSubcategory || "(none)"}
                                  </strong>
                                </span>
                                <span className="font-mono text-blue-400">
                                  {p.affectedCount ?? 0} part(s) moved to ID #{p.targetCategoryId}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <p className="text-sm font-bold text-slate-900 dark:text-white">
                              {p.componentName}{" "}
                              <span className="font-mono text-xs text-slate-400">
                                #{p.componentId}
                              </span>
                            </p>
                          )}

                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {p.reason}
                          </p>
                        </div>
                      </div>

                      {/* Controls */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {p.type === "value_unit" && (
                          <>
                            {liveSi.value && (
                              <TechBadge
                                tone="cyan"
                                mono
                                size="sm"
                                title="Valeur exacte stockée en base SI dans Directus"
                              >
                                SI: {liveSi.value}
                                {liveSi.unit ? ` ${liveSi.unit}` : ""}
                              </TechBadge>
                            )}
                            <input
                              type="text"
                              disabled={!isPending || isBusy}
                              value={editVal}
                              onChange={(e) =>
                                setEdits((prev) => ({
                                  ...prev,
                                  [p.id]: { value: e.target.value, unit: editUnit },
                                }))
                              }
                              className="w-24 h-9 px-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
                            />
                            <select
                              disabled={!isPending || isBusy}
                              value={editUnit}
                              onChange={(e) =>
                                setEdits((prev) => ({
                                  ...prev,
                                  [p.id]: { value: editVal, unit: e.target.value },
                                }))
                              }
                              className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-blue-500"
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
                          </>
                        )}

                        {isPending && (
                          <>
                            <GradientPillButton
                              variant="primary"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => handleApprove(p)}
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )}
                              <span>Approve</span>
                            </GradientPillButton>
                            <GradientPillButton
                              variant="ghost"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => handleDismiss(p.id)}
                              className="border border-slate-200 dark:border-white/10"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Dismiss</span>
                            </GradientPillButton>
                          </>
                        )}
                      </div>
                    </div>
                  </CardSpotlight>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 1B: FAST MANUAL MISSING-VALUE ENTRY WORKBENCH */}
      {activeTab === "values" && (
        <QuickValueEntryTool
          categoriesOverview={agentState?.categoriesOverview}
          pendingValueProposals={(agentState?.proposals || []).filter(
            (p) => p.type === "value_unit" && p.status === "pending"
          )}
          onSavedProposal={() => fetchAgentState()}
        />
      )}

      {/* TAB 2: LOCAL CHAT WITH QWEN */}
      {activeTab === "chat" && (
        <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-8 pb-6 flex-1 flex flex-col min-h-0">
          <CardSpotlight className="flex-1 flex flex-col overflow-hidden">
            <div className="flex flex-col h-[calc(100vh-205px)] min-h-[520px]">
              <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Bot className="w-4 h-4 text-blue-500" />
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    Chat with Local Qwen
                  </span>
                  {agentState?.ollama?.models && agentState.ollama.models.length > 0 && (
                    <select
                      value={selectedChatModel || agentState.ollama.model}
                      onChange={(e) => setSelectedChatModel(e.target.value)}
                      disabled={isChatting}
                      className="h-7 px-2.5 rounded-full border border-slate-200 dark:border-white/15 bg-slate-100 dark:bg-white/[0.06] text-xs font-mono text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 cursor-pointer"
                    >
                      {agentState.ollama.models.map((m) => (
                        <option key={m} value={m} className="bg-slate-900 text-white">
                          {m}{m.includes("0.5b") ? " (Ultra-Fast)" : m.includes("1.5b") ? " (Balanced)" : ""}
                        </option>
                      ))}
                    </select>
                  )}
                  {agentState?.isBusy && !isChatting && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/25 text-[11px] font-mono text-amber-400">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span className="truncate max-w-[260px]">
                        BG active: {agentState.currentTask || "Analyzing"} (auto-pauses on send)
                      </span>
                    </span>
                  )}
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeContext}
                    onChange={(e) => setIncludeContext(e.target.checked)}
                    className="w-3.5 h-3.5 accent-blue-600"
                  />
                  <span>Smart RAG inventory context</span>
                </label>
              </div>

              <div
                ref={chatContainerRef}
                onScroll={() => {
                  const el = chatContainerRef.current;
                  if (!el) return;
                  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                  shouldAutoScrollRef.current = distanceFromBottom < 80;
                }}
                className="flex-1 overflow-y-auto p-5 space-y-4 min-h-0"
              >
              {chatMessages.length === 0 ? (
                <div className="py-12 text-center space-y-4">
                  <Sparkles className="w-9 h-9 text-blue-500/40 mx-auto" />
                  <div>
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                      Ask Qwen about your components or electronics specs
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      Runs 100% locally on your Raspberry Pi 4.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2 pt-2">
                    {[
                      "Quels composants ont un stock faible ?",
                      "Quelle résistance pour une LED 3.3V ?",
                      "Résume mes catégories principales",
                    ].map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => handleSendChat(q)}
                        className="px-3 py-1.5 rounded-full border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] text-xs text-slate-600 dark:text-slate-300 hover:border-blue-500/40 transition-colors cursor-pointer"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                chatMessages.map((msg, i) => (
                  <div
                    key={i}
                    className={cn(
                      "flex flex-col max-w-[85%]",
                      msg.role === "user" ? "ml-auto items-end" : "mr-auto items-start"
                    )}
                  >
                    <div
                      className={cn(
                        "rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap leading-relaxed",
                        msg.role === "user"
                          ? "bg-gradient-to-r from-blue-600 to-indigo-800 text-white"
                          : "bg-slate-100 dark:bg-white/[0.06] border border-slate-200/70 dark:border-white/10 text-slate-800 dark:text-slate-100"
                      )}
                    >
                      {msg.content}
                    </div>
                    {msg.durationMs !== undefined && (
                      <span className="text-[10px] font-mono text-slate-400 mt-1 px-1">
                        Qwen • {(msg.durationMs / 1000).toFixed(1)}s
                        {msg.tokensPerSec ? ` • ${msg.tokensPerSec} tok/s` : ""}
                        {msg.evalCount ? ` (${msg.evalCount} tok)` : ""}
                      </span>
                    )}
                  </div>
                ))
              )}
              {isChatting && (
                <div className="space-y-1">
                  {preemptedNotice && (
                    <div className="text-[11px] font-mono text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1 inline-block">
                      {preemptedNotice}
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-xs font-mono text-blue-400">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>
                      Qwen streaming live... {chatElapsedSec}s
                      {liveTokPerSec > 0 ? ` • ${liveTokPerSec} tok/s` : ""}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendChat();
              }}
              className="p-3 border-t border-slate-200/80 dark:border-white/10 flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask Qwen anything about your stock or electronics..."
                className="flex-1 h-10 px-4 rounded-full border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#080d1a] text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
              {isChatting ? (
                <GradientPillButton
                  type="button"
                  variant="danger"
                  size="md"
                  onClick={handleStopChat}
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop</span>
                </GradientPillButton>
              ) : (
                <GradientPillButton
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={!chatInput.trim()}
                >
                  <Send className="w-4 h-4" />
                  <span>Send</span>
                </GradientPillButton>
              )}
            </form>
            </div>
          </CardSpotlight>
        </div>
      )}

      {/* TAB 3: BATCH LABELS */}
      {activeTab === "labels" && <BatchBarcodes />}

      {/* TAB 4: STOCK VALUATION / AUTO-PRICE */}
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
