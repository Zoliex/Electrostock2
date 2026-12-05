import fs from "fs";
import path from "path";
import os from "os";
import { getOllamaStatus, extractComponentValueWithOllama } from "../src/lib/ollama.ts";
import { normalizeElectronicUnit, splitValueAndUnit } from "../src/lib/units.ts";

const DIRECTUS_TOKEN = "MprhfY1x9EXUx-JIcxMnUzF6jY3lyC-Y";
const DEFAULT_OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const DEFAULT_OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5:1.5b";
const STATE_FILE = path.join(process.cwd(), "ai-agent-state.json");
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const CURRENT_PROMPT_VERSION = 3;

export type ProposalType = "value_unit" | "category_merge";
export type ProposalStatus = "pending" | "approved" | "dismissed";

export interface AgentProposal {
  id: string;
  type: ProposalType;
  status: ProposalStatus;
  createdAt: string;
  resolvedAt?: string;
  confidence: number;
  reason: string;
  // For value_unit proposals:
  componentId?: number;
  componentName?: string;
  proposedValue?: string | null;
  proposedUnit?: string | null;
  // For category_merge proposals:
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

export interface AgentDebugLog {
  id: string;
  timestamp: string;
  task: string;
  model: string;
  durationMs: number;
  prompt: string;
  rawResponse: string;
  error?: string;
}

interface PersistedAgentState {
  promptVersion?: number;
  autoLoopEnabled: boolean;
  lastWeeklyAuditAt: string | null;
  lastValueCategoryAuditAt: string | null;
  lastValueCategoryReason: string | null;
  eligibleValueCategoryIds: number[];
  categoryTargetMetrics: Record<number, string>;
  classifiedCategoryIds: number[];
  proposals: AgentProposal[];
  debugLogs: AgentDebugLog[];
}

export interface LiveDebugStream {
  task: string;
  model: string;
  startedAt: number;
  prompt: string;
  partialResponse: string;
}

class LocalAiAgent {
  private state: PersistedAgentState;
  private localPort = 3000;
  private isBusy = false;
  private currentTask: string | null = null;
  private loopTimer: NodeJS.Timeout | null = null;
  private activeBgAbort: AbortController | null = null;
  private chatActive = false;
  private preemptedByChat = false;
  private ragCache: { fetchedAt: number; comps: any[]; types: any[] } | null = null;
  private ragInFlight: Promise<{ comps: any[]; types: any[] }> | null = null;
  private liveDebugStream: LiveDebugStream | null = null;

  constructor() {
    this.state = this.loadState();
  }

  private loadState(): PersistedAgentState {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = JSON.parse(fs.readFileSync(STATE_FILE, "utf-8"));
        const rawProposals: AgentProposal[] = Array.isArray(raw.proposals) ? raw.proposals : [];
        const sanitizedProposals = rawProposals
          .filter((p) => {
            if (p.type === "category_merge" && p.status === "pending") {
              return !this.hasConflictingSubtypeKeywords(
                `${p.sourceCategoryName || ""} ${p.sourceSubcategory || ""}`,
                `${p.targetCategoryName || ""} ${p.targetSubcategory || ""}`
              );
            }
            return true;
          })
          .map((p) => {
            if (p.type === "value_unit" && p.proposedValue) {
              const split = splitValueAndUnit(p.proposedValue, p.proposedUnit);
              return { ...p, proposedValue: split.value, proposedUnit: split.unit };
            }
            return p;
          });
        const isCurrentVersion = Number(raw.promptVersion) === CURRENT_PROMPT_VERSION;
        const filteredProposals = isCurrentVersion
          ? sanitizedProposals
          : sanitizedProposals.filter(
              (p) => !(p.type === "value_unit" && p.status === "dismissed" && p.proposedValue === null)
            );
        return {
          promptVersion: CURRENT_PROMPT_VERSION,
          autoLoopEnabled: raw.autoLoopEnabled !== false,
          lastWeeklyAuditAt: isCurrentVersion ? raw.lastWeeklyAuditAt || null : null,
          lastValueCategoryAuditAt: isCurrentVersion ? raw.lastValueCategoryAuditAt || null : null,
          lastValueCategoryReason: isCurrentVersion ? raw.lastValueCategoryReason || null : null,
          eligibleValueCategoryIds:
            isCurrentVersion && Array.isArray(raw.eligibleValueCategoryIds)
              ? raw.eligibleValueCategoryIds.map(Number)
              : [],
          categoryTargetMetrics:
            isCurrentVersion &&
            raw.categoryTargetMetrics &&
            typeof raw.categoryTargetMetrics === "object"
              ? raw.categoryTargetMetrics
              : {},
          classifiedCategoryIds:
            isCurrentVersion && Array.isArray(raw.classifiedCategoryIds)
              ? raw.classifiedCategoryIds.map(Number)
              : [],
          proposals: filteredProposals,
          debugLogs: Array.isArray(raw.debugLogs) ? raw.debugLogs.slice(0, 40) : [],
        };
      }
    } catch (err) {
      console.warn("[AI Agent] Failed to load state file, starting fresh:", err);
    }
    return {
      promptVersion: CURRENT_PROMPT_VERSION,
      autoLoopEnabled: true,
      lastWeeklyAuditAt: null,
      lastValueCategoryAuditAt: null,
      lastValueCategoryReason: null,
      eligibleValueCategoryIds: [],
      categoryTargetMetrics: {},
      classifiedCategoryIds: [],
      proposals: [],
      debugLogs: [],
    };
  }

  private saveState() {
    try {
      fs.writeFileSync(STATE_FILE, JSON.stringify(this.state, null, 2), "utf-8");
    } catch (err) {
      console.warn("[AI Agent] Failed to persist state:", err);
    }
  }

  private pushDebugLog(log: AgentDebugLog) {
    this.state.debugLogs = [log, ...this.state.debugLogs].slice(0, 40);
    this.saveState();
  }

  private async directusFetch(relPath: string, init?: RequestInit) {
    const url = `http://127.0.0.1:${this.localPort}/directus${relPath}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${DIRECTUS_TOKEN}`,
      "Content-Type": "application/json",
      ...(init?.headers as Record<string, string> | undefined),
    };
    const res = await fetch(url, { ...init, headers });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Directus ${res.status}: ${txt}`);
    }
    if (res.status === 204) return null;
    return res.json();
  }

  start(port: number) {
    this.localPort = port;
    if (this.loopTimer) clearInterval(this.loopTimer);

    // Start immediately after boot (5s settle delay) and chain all tasks back-to-back
    setTimeout(() => {
      this.runTick().catch((e) => console.warn("[AI Agent] Initial cycle error:", e));
    }, 5000);

    // Hourly check to wake up for the next weekly cycle (7 days)
    this.loopTimer = setInterval(() => {
      this.runTick().catch((e) => console.warn("[AI Agent] Hourly cycle check error:", e));
    }, 60 * 60 * 1000);

    console.log("[AI Agent] Boot-chained Ollama agent scheduled (5s boot start, weekly cycle)");
  }

  async getPublicState() {
    const ollama = await getOllamaStatus();
    const pendingCount = this.state.proposals.filter((p) => p.status === "pending").length;
    const approvedCount = this.state.proposals.filter((p) => p.status === "approved").length;
    const dismissedCount = this.state.proposals.filter((p) => p.status === "dismissed").length;

    let categoriesOverview: {
      id: number;
      name: string;
      subcategory: string;
      eligible: boolean;
      classified: boolean;
      componentCount: number;
    }[] = [];

    try {
      const { comps, types } = await this.getCachedInventoryForRag();
      const eligibleSet = new Set(this.state.eligibleValueCategoryIds);
      const classifiedSet = new Set(this.state.classifiedCategoryIds);
      const counts = new Map<number, number>();
      for (const c of comps) {
        const tid = typeof c.type === "object" && c.type ? c.type.id : c.type;
        if (tid) counts.set(Number(tid), (counts.get(Number(tid)) || 0) + 1);
      }
      categoriesOverview = types
        .map((t) => ({
          id: Number(t.id),
          name: String(t.name || ""),
          subcategory: String(t.subcategory || ""),
          eligible: eligibleSet.has(Number(t.id)),
          targetMetric: this.state.categoryTargetMetrics[Number(t.id)] || null,
          classified: classifiedSet.has(Number(t.id)),
          componentCount: counts.get(Number(t.id)) || 0,
        }))
        .sort((a, b) => a.name.localeCompare(b.name) || a.subcategory.localeCompare(b.subcategory));
    } catch {
      // Ignore if Directus temporarily unreachable
    }

    return {
      ollama,
      autoLoopEnabled: this.state.autoLoopEnabled,
      isBusy: this.isBusy,
      currentTask: this.currentTask,
      liveDebugStream: this.liveDebugStream,
      lastWeeklyAuditAt: this.state.lastWeeklyAuditAt,
      lastValueCategoryAuditAt: this.state.lastValueCategoryAuditAt,
      lastValueCategoryReason: this.state.lastValueCategoryReason,
      eligibleValueCategoryCount: this.state.eligibleValueCategoryIds.length,
      categoriesOverview,
      stats: {
        pending: pendingCount,
        approved: approvedCount,
        dismissed: dismissedCount,
        total: this.state.proposals.length,
      },
      proposals: this.state.proposals,
      debugLogs: this.state.debugLogs,
    };
  }

  getPendingCount(): number {
    return this.state.proposals.filter((p) => p.status === "pending").length;
  }

  getPendingProposalForComponent(componentId: number): AgentProposal | null {
    return (
      this.state.proposals.find(
        (p) =>
          p.type === "value_unit" &&
          p.status === "pending" &&
          Number(p.componentId) === Number(componentId)
      ) || null
    );
  }

  setAutoLoop(enabled: boolean) {
    this.state.autoLoopEnabled = enabled;
    this.saveState();
    if (enabled && !this.isBusy && !this.chatActive) {
      setTimeout(() => {
        this.runTick().catch(() => {});
      }, 250);
    }
    return this.state.autoLoopEnabled;
  }

  async runFullCycle() {
    this.state.lastWeeklyAuditAt = null;
    this.state.lastValueCategoryAuditAt = null;
    this.state.classifiedCategoryIds = [];
    this.state.eligibleValueCategoryIds = [];
    this.state.categoryTargetMetrics = {};
    this.state.proposals = this.state.proposals.filter(
      (p) => !(p.type === "value_unit" && p.status === "dismissed" && p.proposedValue === null)
    );
    this.ragCache = null;
    this.saveState();
    this.runTick().catch((e) => console.warn("[AI Agent] Manual full cycle error:", e));
  }

  private async unloadOllamaModels() {
    try {
      const psRes = await fetch(`${DEFAULT_OLLAMA_URL}/api/ps`);
      if (!psRes.ok) return;
      const data = await psRes.json();
      const models = Array.isArray(data?.models) ? data.models : [];
      for (const m of models) {
        const name = m?.name || m?.model;
        if (!name) continue;
        await fetch(`${DEFAULT_OLLAMA_URL}/api/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: name, keep_alive: 0 }),
        }).catch(() => {});
      }
    } catch {
      // Ignore if Ollama unreachable
    }
  }

  async runTick() {
    if (!this.state.autoLoopEnabled || this.isBusy || this.chatActive) return;

    // RAM safeguard on low-memory hosts (<= 5 GB total, e.g. RPi4)
    const isLowRamHost = os.totalmem() <= 5 * 1024 ** 3;
    if (isLowRamHost && os.freemem() < 180 * 1024 * 1024) {
      await this.unloadOllamaModels();
      if (os.freemem() < 140 * 1024 * 1024) {
        console.warn("[AI Agent] Skipping background tick: free RAM critically low");
        return;
      }
    }

    const ollama = await getOllamaStatus();
    if (!ollama.available || this.chatActive) return;

    // 1. Check if weekly cycle is due (every 7 days): reload categories + unguessed components + merge audit
    const lastAuditMs = this.state.lastWeeklyAuditAt
      ? new Date(this.state.lastWeeklyAuditAt).getTime()
      : 0;
    if (!lastAuditMs || Date.now() - lastAuditMs > SEVEN_DAYS_MS) {
      if (lastAuditMs > 0) {
        // Weekly refresh: re-evaluate categories & previously unguessable components
        this.state.lastValueCategoryAuditAt = null;
        this.state.classifiedCategoryIds = [];
        this.state.eligibleValueCategoryIds = [];
        this.state.categoryTargetMetrics = {};
        this.state.proposals = this.state.proposals.filter(
          (p) => !(p.type === "value_unit" && p.status === "dismissed" && p.proposedValue === null)
        );
        this.ragCache = null;
        this.saveState();
      }
      await this.runCategoryMergeAudit(ollama.model);
    }

    // 2. Chain Stage 1 + Stage 2 back-to-back until all eligible unvalued components are processed, then pause
    while (this.state.autoLoopEnabled && !this.chatActive && !this.isBusy) {
      const processedOne = await this.analyzeNextUnvaluedComponent(ollama.model);
      if (!processedOne) break;
      await new Promise((r) => setTimeout(r, 250));
    }

    // Cycle finished & going to weekly sleep: free Ollama model RAM on low-RAM hosts
    if (!this.chatActive && isLowRamHost) {
      await this.unloadOllamaModels();
    }
  }

  /**
   * Stage 1: Ask Qwen which Directus categories actually use a single scalar electrical value+unit
   * (e.g. Resistors, Zener Diodes, Capacitors, Inductors, Crystals, Fuses),
   * and exclude part-number-only categories (e.g. Transistors, MCUs, ICs, Connectors, Sensors).
   */
  private async ensureEligibleValueCategories(
    model: string,
    signal: AbortSignal
  ): Promise<number[]> {
    const typesResp = await this.directusFetch(
      "/items/components_types?fields=id,name,subcategory&limit=-1"
    );
    const types: any[] = typesResp?.data || [];
    if (types.length === 0) return [];

    const allIds = types.map((t) => Number(t.id));
    const classifiedSet = new Set(this.state.classifiedCategoryIds);
    const hasNewCategory = allIds.some((id) => !classifiedSet.has(id));
    const lastAuditMs = this.state.lastValueCategoryAuditAt
      ? new Date(this.state.lastValueCategoryAuditAt).getTime()
      : 0;
    const isFresh = lastAuditMs > 0 && Date.now() - lastAuditMs < SEVEN_DAYS_MS;

    if (isFresh && !hasNewCategory && this.state.classifiedCategoryIds.length > 0) {
      return this.state.eligibleValueCategoryIds;
    }

    this.currentTask = "Stage 1: Classifying Directus categories one by one...";
    const nextMetrics: Record<number, string> = { ...this.state.categoryTargetMetrics };
    const inferMetricForType = (t: any): string => {
      const txt = `${t?.name || ""} ${t?.subcategory || ""}`.toLowerCase();
      if (/resistor|potentiometer|trimmer|résist/.test(txt)) return "resistance (Ω/kΩ/MΩ)";
      if (/capacitor|condensat|mlcc/.test(txt)) return "capacitance (pF/nF/µF)";
      if (/inductor|choke|coil|bobine|inductance/.test(txt)) return "inductance (nH/µH/mH)";
      if (/crystal|resonator|oscillator|quartz/.test(txt)) return "frequency (Hz/kHz/MHz)";
      if (/zener/.test(txt)) return "zener voltage (V)";
      if (/regulator|ldo|buck|boost/.test(txt)) return "output voltage (V)";
      if (/led/.test(txt)) return "forward voltage (V)";
      return "nominal value";
    };

    // Only classify categories not yet classified (or all if >7 days old)
    const pendingTypes = isFresh
      ? types.filter((t) => !classifiedSet.has(Number(t.id)))
      : types;

    if (!isFresh) {
      // Fresh weekly pass: clear old map
      for (const k of Object.keys(nextMetrics)) delete nextMetrics[Number(k)];
      classifiedSet.clear();
    }

    try {
      for (let i = 0; i < pendingTypes.length; i++) {
        const t = pendingTypes[i];
        const tid = Number(t.id);
        const catLabel = `${t.name}${t.subcategory ? ` > ${t.subcategory}` : ""}`;

        const systemRule = `Classify one electronics category. Return ONLY JSON: {"eligible": boolean, "metric": string or null}.
eligible=true ONLY for: Resistors/Potentiometers (Ω), Capacitors (F), Inductors (H), Crystals/Resonators (Hz), Zener Diodes (V), Voltage Regulators/LDOs (Linear, Buck, Boost -> V), LEDs (Vf).
eligible=false for: Microcontrollers/MCUs, Logic/Op-Amp/Driver/Other ICs, Transistors, MOSFETs, Standard/Schottky/Rectifier Diodes, Modules, Sensors, Connectors, Switches, Motors, Displays, Mechanical parts.`;

        const userMsg = `Category: "${catLabel}"`;
        const fullPromptForLog = `${systemRule}\n\n${userMsg}`;

        const started = Date.now();
        this.liveDebugStream = {
          task: `Stage 1 (${i + 1}/${pendingTypes.length}): "${catLabel}"`,
          model,
          startedAt: started,
          prompt: fullPromptForLog,
          partialResponse: "",
        };

        try {
          const res = await fetch(`${DEFAULT_OLLAMA_URL}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal,
            body: JSON.stringify({
              model,
              stream: true,
              format: "json",
              keep_alive: "30m",
              options: { temperature: 0.05, num_ctx: 512, num_thread: 4, num_batch: 256, num_predict: 50 },
              messages: [
                { role: "system", content: systemRule },
                { role: "user", content: userMsg },
              ],
            }),
          });

          if (!res.ok || !res.body) {
            throw new Error(`Ollama Stage 1 error ${res.status}`);
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buf = "";
          let raw = "";
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split("\n");
            buf = lines.pop() || "";
            for (const line of lines) {
              const tr = line.trim();
              if (!tr) continue;
              try {
                const p = JSON.parse(tr);
                if (p?.message?.content) {
                  raw += p.message.content;
                  if (this.liveDebugStream) {
                    this.liveDebugStream.partialResponse = raw;
                  }
                }
              } catch {
                // ignore partial line
              }
            }
          }

          let isEligible = false;
          let metric: string | null = null;
          try {
            const parsed = JSON.parse(raw || "{}");
            isEligible = parsed.eligible === true || String(parsed.eligible).toLowerCase() === "true";
            if (typeof parsed.metric === "string" && parsed.metric.trim() && parsed.metric.trim().toLowerCase() !== "null") {
              metric = parsed.metric.trim().slice(0, 48);
            }
          } catch {
            isEligible = /"eligible"\s*:\s*true/i.test(raw);
          }

          if (isEligible) {
            nextMetrics[tid] = metric || inferMetricForType(t);
          } else {
            delete nextMetrics[tid];
          }

          classifiedSet.add(tid);
          const eligibleIdsNow = Object.keys(nextMetrics).map(Number);
          this.state.categoryTargetMetrics = nextMetrics;
          this.state.eligibleValueCategoryIds = eligibleIdsNow;
          this.state.classifiedCategoryIds = Array.from(classifiedSet);
          if (classifiedSet.size >= allIds.length) {
            this.state.lastValueCategoryAuditAt = new Date().toISOString();
          }
          this.state.lastValueCategoryReason = `${eligibleIdsNow.length}/${classifiedSet.size} categories selected`;

          this.pushDebugLog({
            id: `dbg-${Date.now()}-${tid}`,
            timestamp: new Date().toISOString(),
            task: `Stage 1: "${catLabel}" -> ${isEligible ? "ELIGIBLE" : "EXCLUDED"}`,
            model,
            durationMs: Date.now() - started,
            prompt: fullPromptForLog,
            rawResponse: raw,
          });
        } catch (catErr: any) {
          if (catErr?.name === "AbortError" || signal.aborted) {
            throw catErr;
          }
          classifiedSet.add(tid);
          this.state.classifiedCategoryIds = Array.from(classifiedSet);
          this.pushDebugLog({
            id: `dbg-${Date.now()}-${tid}`,
            timestamp: new Date().toISOString(),
            task: `Stage 1: "${catLabel}"`,
            model,
            durationMs: Date.now() - started,
            prompt: fullPromptForLog,
            rawResponse: "",
            error: catErr?.message || "Classification failed",
          });
        }
      }

      const eligibleIds = Object.keys(nextMetrics).map(Number);
      this.state.lastValueCategoryAuditAt = new Date().toISOString();
      this.state.lastValueCategoryReason = `${eligibleIds.length}/${allIds.length} categories selected`;
      this.saveState();

      return eligibleIds;
    } finally {
      this.liveDebugStream = null;
    }
  }

  async forceReclassifyCategories() {
    this.state.lastValueCategoryAuditAt = null;
    this.state.classifiedCategoryIds = [];
    this.state.eligibleValueCategoryIds = [];
    this.state.categoryTargetMetrics = {};
    this.ragCache = null;
    this.saveState();
    const ollama = await getOllamaStatus();
    if (!ollama.available) throw new Error("Ollama unavailable");
    await this.analyzeNextUnvaluedComponent(ollama.model || DEFAULT_OLLAMA_MODEL);
  }

  async analyzeNextUnvaluedComponent(model: string): Promise<boolean> {
    if (this.isBusy || this.chatActive) return false;
    this.isBusy = true;
    this.currentTask = "Scanning for components missing value/unit...";
    const bgController = new AbortController();
    this.activeBgAbort = bgController;

    try {
      // Stage 1: Determine eligible categories dynamically via Qwen
      const eligibleCategoryIds = await this.ensureEligibleValueCategories(
        model,
        bgController.signal
      );
      const eligibleSet = new Set(eligibleCategoryIds);

      const resp = await this.directusFetch(
        "/items/components?fields=id,name,description,value,unit,type.id,type.name,type.subcategory,package.name&limit=-1"
      );
      const components: any[] = resp?.data || [];

      // Auto-dismiss any stale pending value_unit proposals for excluded categories
      const compTypeMap = new Map<number, number>();
      for (const c of components) {
        const tid = typeof c.type === "object" && c.type ? c.type.id : c.type;
        if (tid) compTypeMap.set(Number(c.id), Number(tid));
      }
      let cleanedAny = false;
      for (const p of this.state.proposals) {
        if (p.type === "value_unit" && p.status === "pending" && p.componentId) {
          const tid = compTypeMap.get(Number(p.componentId));
          if (!tid || !eligibleSet.has(tid)) {
            p.status = "dismissed";
            p.resolvedAt = new Date().toISOString();
            p.reason = "Category excluded by Qwen Stage-1 filter";
            cleanedAny = true;
          }
        }
      }
      if (cleanedAny) this.saveState();

      if (eligibleSet.size === 0) {
        this.currentTask = null;
        return false;
      }

      const handledCompIds = new Set(
        this.state.proposals
          .filter((p) => p.type === "value_unit" && p.componentId)
          .map((p) => p.componentId!)
      );

      // Stage 2: Pick next unvalued component strictly within Qwen-approved categories
      const candidate = components.find((c) => {
        const tid = typeof c.type === "object" && c.type ? c.type.id : c.type;
        return (
          tid &&
          eligibleSet.has(Number(tid)) &&
          (!c.value || String(c.value).trim() === "") &&
          !handledCompIds.has(Number(c.id))
        );
      });

      if (!candidate) {
        this.currentTask = null;
        return false;
      }

      const candidateTid =
        typeof candidate.type === "object" && candidate.type
          ? Number(candidate.type.id)
          : Number(candidate.type);
      const targetMetric = this.state.categoryTargetMetrics[candidateTid] || null;

      this.currentTask = `Analyzing #${candidate.id} (${candidate.name}) with ${model}`;
      const started = Date.now();
      const promptSummary = `Target: ${targetMetric || "auto"}\nTitle: ${candidate.name}\nCategory: ${candidate.type?.name || ""}\nPackage: ${candidate.package?.name || ""}\nDescription: ${String(candidate.description || "").slice(0, 300)}`;
      this.liveDebugStream = {
        task: `Stage 2: Extracting ${targetMetric || "value"} for #${candidate.id} (${candidate.name})`,
        model,
        startedAt: started,
        prompt: promptSummary,
        partialResponse: "Waiting for Qwen JSON response...",
      };

      try {
        const result = await extractComponentValueWithOllama(
          {
            name: candidate.name,
            description: candidate.description,
            category: candidate.type?.name || "",
            packageName: candidate.package?.name || "",
            targetMetric,
          },
          model,
          bgController.signal
        );
        this.liveDebugStream = null;

        const cleanSplit = splitValueAndUnit(result.value, result.unit);
        result.value = cleanSplit.value;
        result.unit = cleanSplit.unit;

        this.pushDebugLog({
          id: `dbg-${Date.now()}`,
          timestamp: new Date().toISOString(),
          task: `Value extraction #${candidate.id} (${candidate.name})`,
          model: result.model,
          durationMs: Date.now() - started,
          prompt: promptSummary,
          rawResponse: JSON.stringify(result),
        });

        // Only add pending proposal if Qwen actually found a value, or mark dismissed if none needed
        if (result.value) {
          this.state.proposals.unshift({
            id: `val-${candidate.id}-${Date.now()}`,
            type: "value_unit",
            status: "pending",
            createdAt: new Date().toISOString(),
            confidence: result.confidence,
            reason: result.reason,
            componentId: Number(candidate.id),
            componentName: candidate.name,
            proposedValue: result.value,
            proposedUnit: result.unit,
          });
        } else {
          // Record as auto-dismissed (no scalar value needed) so we don't re-scan endlessly
          this.state.proposals.unshift({
            id: `val-${candidate.id}-${Date.now()}`,
            type: "value_unit",
            status: "dismissed",
            createdAt: new Date().toISOString(),
            resolvedAt: new Date().toISOString(),
            confidence: result.confidence,
            reason: result.reason || "No scalar value needed",
            componentId: Number(candidate.id),
            componentName: candidate.name,
            proposedValue: null,
            proposedUnit: null,
          });
        }
        this.saveState();
        return true;
      } catch (err: any) {
        if (err?.name === "AbortError" || bgController.signal.aborted) {
          // Preempted by chat — do not record as error or dismissed so it retries later
          return false;
        }
        this.pushDebugLog({
          id: `dbg-${Date.now()}`,
          timestamp: new Date().toISOString(),
          task: `Value extraction #${candidate.id} (${candidate.name})`,
          model,
          durationMs: Date.now() - started,
          prompt: promptSummary,
          rawResponse: "",
          error: err.message,
        });
        return true;
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || bgController.signal.aborted) {
        return false;
      }
      console.warn("[AI Agent] analyzeNextUnvaluedComponent error:", err?.message || err);
      return false;
    } finally {
      this.liveDebugStream = null;
      if (this.activeBgAbort === bgController) this.activeBgAbort = null;
      this.isBusy = false;
      this.currentTask = null;
    }
  }

  private hasConflictingSubtypeKeywords(textA: string, textB: string): boolean {
    const a = textA.toLowerCase();
    const b = textB.toLowerCase();
    const exclusiveGroups = [
      ["schottky", "zener", "tvs", "esd", "rectifier", "bridge", "switching", "photodiode", "varactor", "laser", "triac", "scr", "thyristor"],
      ["npn", "pnp", "nmos", "pmos", "mosfet", "jfet", "igbt", "darlington"],
      ["ceramic", "mlcc", "electrolytic", "tantalum", "film", "polypropylene", "polyester", "supercapacitor", "mica"],
      ["0201", "0402", "0603", "0805", "1206", "1210", "2512", "sot-23", "sot23", "to-220", "to-92", "qfn", "lqfp", "soic", "dip", "tssop"],
      ["buck", "boost", "ldo", "linear"],
      ["red", "green", "blue", "white", "yellow", "amber", "rgb", "ir", "uv"],
    ];

    for (const group of exclusiveGroups) {
      const hitsA = group.filter((kw) => new RegExp(`\\b${kw}\\b`, "i").test(a));
      const hitsB = group.filter((kw) => new RegExp(`\\b${kw}\\b`, "i").test(b));
      if (hitsA.length > 0 && hitsB.length > 0) {
        const same = hitsA.some((kw) => hitsB.includes(kw));
        if (!same) return true;
      }
    }
    return false;
  }

  async runCategoryMergeAudit(forcedModel?: string) {
    if (this.isBusy || this.chatActive) return;
    const ollama = await getOllamaStatus();
    if (!ollama.available) throw new Error("Ollama unavailable");
    const model = forcedModel || ollama.model || DEFAULT_OLLAMA_MODEL;

    this.isBusy = true;
    this.currentTask = "Running weekly subcategory merge audit by parent category...";
    const bgController = new AbortController();
    this.activeBgAbort = bgController;
    let wasAborted = false;

    try {
      const [typesResp, compsResp] = await Promise.all([
        this.directusFetch("/items/components_types?limit=-1"),
        this.directusFetch("/items/components?fields=id,name,type,package.name&limit=-1"),
      ]);

      const types: any[] = typesResp?.data || [];
      const comps: any[] = compsResp?.data || [];

      const countByType = new Map<number, number>();
      const samplesByType = new Map<number, string[]>();
      comps.forEach((c) => {
        const tid = typeof c.type === "object" && c.type ? c.type.id : c.type;
        if (tid) {
          const numTid = Number(tid);
          countByType.set(numTid, (countByType.get(numTid) || 0) + 1);
          const arr = samplesByType.get(numTid) || [];
          if (arr.length < 3 && c.name) {
            const pkg = c.package?.name ? ` [${c.package.name}]` : "";
            arr.push(`${String(c.name)}${pkg}`);
            samplesByType.set(numTid, arr);
          }
        }
      });

      // Group all records by normalized Parent Category (e.g. "Resistor" / "Resistors")
      const groupsByParent = new Map<string, { title: string; items: any[] }>();
      for (const t of types) {
        const rawName = String(t.name || "").trim();
        if (!rawName) continue;
        const normKey = rawName.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/s$/, "");
        const existing = groupsByParent.get(normKey);
        if (existing) {
          existing.items.push(t);
        } else {
          groupsByParent.set(normKey, { title: rawName, items: [t] });
        }
      }

      const existingMergeKeys = new Set(
        this.state.proposals
          .filter((p) => p.type === "category_merge")
          .map((p) => [p.sourceCategoryId, p.targetCategoryId].sort().join("-"))
      );

      for (const group of groupsByParent.values()) {
        if (group.items.length < 2) continue;
        if (bgController.signal.aborted) {
          wasAborted = true;
          break;
        }

        const itemById = new Map<number, any>(group.items.map((t) => [Number(t.id), t]));
        const subLines = group.items
          .map((t) => {
            const tid = Number(t.id);
            const cnt = countByType.get(tid) || 0;
            const samples = samplesByType.get(tid) || [];
            const subLabel = t.subcategory ? `"${t.subcategory}"` : "(NO SUBCATEGORY)";
            return `- ID ${tid}: ${t.name} > ${subLabel} (${cnt} parts${samples.length ? `: ${samples.join(", ")}` : ""})`;
          })
          .join("\n");

        const prompt = `Task: Group subcategories under "${group.title}" that should be merged together for clean electronics storage.

MERGE RULES:
- Merge subcategories that belong to the same mounting/packaging family or redundant naming:
  * e.g. SMD/CMS resistors ("Chip Resistor Surface Mount", "Thick Film", "Current Sense" with SMD parts) -> merge together into the main Surface Mount / Chip Resistor ID.
  * e.g. Through-hole/leaded variants ("Through-Hole", "Metal Oxide Film", "Carbon Film") -> merge if appropriate.
  * Also merge duplicate/plural entries that both have (NO SUBCATEGORY).
- DO NOT merge a (NO SUBCATEGORY) parent with a specific subcategory.
- DO NOT merge fundamentally different active device types (e.g. "Zener" vs "Schottky" diodes, "NPN" vs "PNP" transistors, "Ceramic" vs "Electrolytic" capacitors).
- Pick the largest/clearest subcategory ID as targetId, and list the redundant IDs to merge into it in sourceIds.

Subcategories under "${group.title}":
${subLines}

Output ONLY valid JSON, no text:
{"merges": [{"sourceIds": [], "targetId": 0, "confidence": 90, "reason": "short reason"}]}`;

        const started = Date.now();
        this.liveDebugStream = {
          task: `Category Merge Audit: "${group.title}" (${group.items.length} subcategories)`,
          model,
          startedAt: started,
          prompt,
          partialResponse: "",
        };

        try {
          const res = await fetch(`${DEFAULT_OLLAMA_URL}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: bgController.signal,
            body: JSON.stringify({
              model,
              stream: true,
              format: "json",
              keep_alive: "30m",
              options: { temperature: 0.1, num_ctx: 1536, num_thread: 4, num_predict: 320 },
              messages: [{ role: "user", content: prompt }],
            }),
          });

          if (!res.ok || !res.body) {
            throw new Error(`Ollama merge audit error ${res.status}`);
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buf = "";
          let raw = "";
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split("\n");
            buf = lines.pop() || "";
            for (const line of lines) {
              const tr = line.trim();
              if (!tr) continue;
              try {
                const p = JSON.parse(tr);
                if (p?.message?.content) {
                  raw += p.message.content;
                  if (this.liveDebugStream) {
                    this.liveDebugStream.partialResponse = raw;
                  }
                }
              } catch {
                // ignore partial line
              }
            }
          }

          let parsed: any = {};
          try {
            parsed = JSON.parse(raw || "{}");
          } catch {
            parsed = { merges: [] };
          }

          this.pushDebugLog({
            id: `dbg-${Date.now()}`,
            timestamp: new Date().toISOString(),
            task: `Category merge group: "${group.title}"`,
            model,
            durationMs: Date.now() - started,
            prompt,
            rawResponse: raw,
          });

          const merges = Array.isArray(parsed.merges) ? parsed.merges : [];
          for (const m of merges) {
            const targetId = Number(m?.targetId);
            const target = itemById.get(targetId);
            if (!target) continue;

            const srcIds: number[] = Array.isArray(m?.sourceIds) ? m.sourceIds.map(Number) : [];
            const confidence = Math.max(0, Math.min(100, Math.round(Number(m?.confidence) || 85)));
            const reason = String(m?.reason || "Similar subcategories in same family");

            for (const srcId of srcIds) {
              if (!srcId || srcId === targetId) continue;
              const source = itemById.get(srcId);
              if (!source) continue;

              const subA = (source.subcategory || "").trim();
              const subB = (target.subcategory || "").trim();
              if ((subA && !subB) || (!subA && subB)) continue;
              if (this.hasConflictingSubtypeKeywords(`${source.name || ""} ${subA}`, `${target.name || ""} ${subB}`)) {
                continue;
              }

              const pairKey = [srcId, targetId].sort().join("-");
              if (existingMergeKeys.has(pairKey)) continue;
              existingMergeKeys.add(pairKey);

              this.state.proposals.unshift({
                id: `merge-${srcId}-${targetId}-${Date.now()}`,
                type: "category_merge",
                status: "pending",
                createdAt: new Date().toISOString(),
                confidence,
                reason,
                sourceCategoryId: srcId,
                sourceCategoryName: source.name,
                sourceSubcategory: subA,
                targetCategoryId: targetId,
                targetCategoryName: target.name,
                targetSubcategory: subB,
                affectedCount: countByType.get(srcId) || 0,
                targetCount: countByType.get(targetId) || 0,
                sourceSamples: samplesByType.get(srcId) || [],
                targetSamples: samplesByType.get(targetId) || [],
              });
            }
          }
        } catch (err: any) {
          if (err?.name === "AbortError" || bgController.signal.aborted) {
            wasAborted = true;
            break;
          }
          this.pushDebugLog({
            id: `dbg-${Date.now()}`,
            timestamp: new Date().toISOString(),
            task: `Category merge group: "${group.title}"`,
            model,
            durationMs: Date.now() - started,
            prompt: subLines,
            rawResponse: "",
            error: err.message,
          });
        }
      }

      if (!wasAborted) {
        this.state.lastWeeklyAuditAt = new Date().toISOString();
        this.saveState();
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || bgController.signal.aborted) {
        return;
      }
      console.warn("[AI Agent] runCategoryMergeAudit error:", err?.message || err);
    } finally {
      this.liveDebugStream = null;
      if (this.activeBgAbort === bgController) this.activeBgAbort = null;
      this.isBusy = false;
      this.currentTask = null;
    }
  }

  async approveProposal(id: string, overrideValue?: string, overrideUnit?: string) {
    const proposal = this.state.proposals.find((p) => p.id === id);
    if (!proposal) throw new Error("Proposal not found");

    if (proposal.type === "value_unit" && proposal.componentId) {
      const rawVal =
        overrideValue !== undefined ? overrideValue.trim() || null : proposal.proposedValue || null;
      const rawUnit = overrideUnit !== undefined ? overrideUnit : proposal.proposedUnit;
      const split = splitValueAndUnit(rawVal, rawUnit);
      const finalVal = split.value;
      const finalUnit = finalVal ? split.unit : null;

      await this.directusFetch(`/items/components/${proposal.componentId}`, {
        method: "PATCH",
        body: JSON.stringify({
          value: finalVal,
          unit: finalUnit,
        }),
      });
      proposal.proposedValue = finalVal;
      proposal.proposedUnit = finalUnit;
    } else if (
      proposal.type === "category_merge" &&
      proposal.sourceCategoryId &&
      proposal.targetCategoryId
    ) {
      // Re-assign all components in sourceCategoryId -> targetCategoryId
      const compsResp = await this.directusFetch(
        `/items/components?filter[type][_eq]=${proposal.sourceCategoryId}&fields=id&limit=-1`
      );
      const affected: any[] = compsResp?.data || [];
      for (const comp of affected) {
        await this.directusFetch(`/items/components/${comp.id}`, {
          method: "PATCH",
          body: JSON.stringify({ type: proposal.targetCategoryId }),
        });
      }
      // Delete source category
      await this.directusFetch(`/items/components_types/${proposal.sourceCategoryId}`, {
        method: "DELETE",
      });
    }

    proposal.status = "approved";
    proposal.resolvedAt = new Date().toISOString();
    this.saveState();
    return proposal;
  }

  dismissProposal(id: string) {
    const proposal = this.state.proposals.find((p) => p.id === id);
    if (!proposal) throw new Error("Proposal not found");
    proposal.status = "dismissed";
    proposal.resolvedAt = new Date().toISOString();
    this.saveState();
    return proposal;
  }

  private async getCachedInventoryForRag(): Promise<{ comps: any[]; types: any[] }> {
    const now = Date.now();
    if (this.ragCache && now - this.ragCache.fetchedAt < 120000) {
      return { comps: this.ragCache.comps, types: this.ragCache.types };
    }
    if (this.ragInFlight) {
      return this.ragInFlight;
    }
    this.ragInFlight = (async () => {
      try {
        const [compsResp, typesResp] = await Promise.all([
          this.directusFetch("/items/components?fields=id,name,quantity_available,value,unit,type.id,type.name,type.subcategory,location.name&limit=-1"),
          this.directusFetch("/items/components_types?fields=id,name,subcategory&limit=-1"),
        ]);
        const comps: any[] = compsResp?.data || [];
        const types: any[] = typesResp?.data || [];
        this.ragCache = { fetchedAt: Date.now(), comps, types };
        return { comps, types };
      } finally {
        this.ragInFlight = null;
      }
    })();
    return this.ragInFlight;
  }

  private async buildSmartRagContext(userQuery: string): Promise<string> {
    try {
      const { comps, types } = await this.getCachedInventoryForRag();
      const q = userQuery.toLowerCase();
      const lines: string[] = [
        `Inventory: ${comps.length} SKUs, ${types.length} categories.`,
      ];

      const asksStock =
        /(stock|faible|low|manque|reste|rupture|combien|inventaire|quantit|qty)/i.test(q);
      const asksCategories = /(cat[eé]gor|type|liste|r[eé]sume|famille)/i.test(q);

      if (asksStock) {
        const low = comps
          .filter((c) => (c.quantity_available ?? 0) <= 5)
          .slice(0, 10);
        lines.push(
          `Low stock (<=5): ${
            low
              .map((c) => `${c.name}[${c.quantity_available}]`)
              .join(", ") || "None"
          }`
        );
      }

      if (asksCategories) {
        lines.push(
          `Categories: ${types
            .slice(0, 25)
            .map((t) => t.name + (t.subcategory ? `/${t.subcategory}` : ""))
            .join(", ")}`
        );
      }

      // Extract meaningful keywords (>=2 chars, excluding common FR/EN stop words)
      const stopWords = new Set([
        "le", "la", "les", "un", "une", "des", "de", "du", "pour", "avec", "dans",
        "sur", "est", "sont", "quel", "quels", "quelle", "quelles", "que", "qui",
        "the", "and", "for", "with", "what", "which", "how", "are", "mon", "mes",
        "ton", "tes", "stock", "ai", "j'ai", "moi", "pas", "plus", "une",
      ]);
      const terms = q
        .split(/[^a-z0-9µμωΩ.%+-]+/i)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !stopWords.has(t));

      if (terms.length > 0) {
        const scored = comps
          .map((c) => {
            const hay = `${c.name || ""} ${c.value || ""}${c.unit || ""} ${
              c.type?.name || ""
            } ${c.type?.subcategory || ""}`.toLowerCase();
            let score = 0;
            for (const term of terms) {
              if (hay.includes(term)) score += 1;
            }
            return { c, score };
          })
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 10)
          .map((x) => x.c);

        if (scored.length > 0) {
          lines.push(
            `Matching parts: ${scored
              .map(
                (c) =>
                  `${c.name}${c.value ? ` (${c.value}${c.unit || ""})` : ""} [qty:${
                    c.quantity_available
                  }${c.location?.name ? ` @${c.location.name}` : ""}]`
              )
              .join("; ")}`
          );
        }
      }

      return "\n\n" + lines.join("\n");
    } catch {
      return "";
    }
  }

  async warmupModel(requestedModel?: string) {
    if (this.isBusy || this.chatActive) return { ok: true, skipped: true };
    const ollama = await getOllamaStatus();
    if (!ollama.available) return { ok: false };
    const model = requestedModel || ollama.model || DEFAULT_OLLAMA_MODEL;
    try {
      await fetch(`${DEFAULT_OLLAMA_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          keep_alive: "30m",
          messages: [],
        }),
      });
      return { ok: true, model };
    } catch {
      return { ok: false };
    }
  }

  async chatWithQwen(
    messages: { role: "user" | "assistant"; content: string }[],
    includeInventoryContext: boolean,
    requestedModel?: string
  ) {
    const ollama = await getOllamaStatus();
    if (!ollama.available) throw new Error("Local Ollama is offline");
    const model = requestedModel || ollama.model || DEFAULT_OLLAMA_MODEL;

    let systemPrompt =
      "You are Qwen, an electronics hardware & inventory assistant on Raspberry Pi 4. Reply concisely in the user's language.";

    if (includeInventoryContext) {
      const lastUserMsg = [...messages].reverse().find((m) => m.role === "user")?.content || "";
      systemPrompt += await this.buildSmartRagContext(lastUserMsg);
    }

    const started = Date.now();
    const res = await fetch(`${DEFAULT_OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        keep_alive: "30m",
        options: {
          temperature: 0.35,
          num_ctx: 1536,
          num_thread: 4,
          num_batch: 256,
          num_predict: 350,
        },
        messages: [{ role: "system", content: systemPrompt }, ...messages],
      }),
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Ollama error ${res.status}: ${txt}`);
    }

    const data = await res.json();
    const reply = String(data?.message?.content || "");
    const durationMs = Date.now() - started;

    this.pushDebugLog({
      id: `dbg-${Date.now()}`,
      timestamp: new Date().toISOString(),
      task: "Qwen Chat",
      model,
      durationMs,
      prompt: messages[messages.length - 1]?.content || "",
      rawResponse: reply,
    });

    return { reply, model, durationMs };
  }

  async streamChatWithQwen(
    messages: { role: "user" | "assistant"; content: string }[],
    includeInventoryContext: boolean,
    onChunk: (token: string) => void,
    onStatus?: (status: { type: string; interruptedTask?: string | null }) => void,
    requestedModel?: string,
    abortSignal?: AbortSignal
  ) {
    this.chatActive = true;
    try {
      // Preempt any running background Ollama task so Chat gets immediate priority
      if (this.isBusy) {
        const interruptedTask = this.currentTask;
        this.preemptedByChat = true;
        this.activeBgAbort?.abort();
        onStatus?.({ type: "preempted", interruptedTask });

        const deadline = Date.now() + 2000;
        while (this.isBusy && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 50));
        }
      }

      const ollama = await getOllamaStatus();
      if (!ollama.available) throw new Error("Local Ollama is offline");
      const model = requestedModel || ollama.model || DEFAULT_OLLAMA_MODEL;

      let systemPrompt =
        "You are Qwen, an electronics hardware & inventory assistant on Raspberry Pi 4. Reply concisely in the user's language.";

      if (includeInventoryContext) {
        const lastUserMsg = [...messages].reverse().find((m) => m.role === "user")?.content || "";
        systemPrompt += await this.buildSmartRagContext(lastUserMsg);
      }

      const started = Date.now();
      const res = await fetch(`${DEFAULT_OLLAMA_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abortSignal,
        body: JSON.stringify({
          model,
          stream: true,
          keep_alive: "30m",
          options: {
            temperature: 0.35,
            num_ctx: 1536,
            num_thread: 4,
            num_batch: 256,
            num_predict: 350,
          },
          messages: [{ role: "system", content: systemPrompt }, ...messages],
        }),
      });

      if (!res.ok || !res.body) {
        const txt = await res.text().catch(() => "");
        throw new Error(`Ollama error ${res.status}: ${txt}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let fullReply = "";
      let streamedChunks = 0;
      let firstTokenAt: number | null = null;
      let evalCount = 0;
      let evalDurationNs = 0;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const parsed = JSON.parse(trimmed);
            const token = parsed?.message?.content;
            if (token) {
              if (firstTokenAt === null) firstTokenAt = Date.now();
              streamedChunks += 1;
              fullReply += token;
              onChunk(token);
            }
            if (parsed?.done) {
              if (typeof parsed.eval_count === "number") evalCount = parsed.eval_count;
              if (typeof parsed.eval_duration === "number") evalDurationNs = parsed.eval_duration;
            }
          } catch {
            // Ignore partial JSON lines
          }
        }
      }

      const durationMs = Date.now() - started;
      const finalTokens = evalCount > 0 ? evalCount : streamedChunks;
      const tokensPerSec =
        evalCount > 0 && evalDurationNs > 0
          ? Number((evalCount / (evalDurationNs / 1e9)).toFixed(1))
          : firstTokenAt && finalTokens > 0
          ? Number((finalTokens / Math.max(0.2, (Date.now() - firstTokenAt) / 1000)).toFixed(1))
          : 0;

      this.pushDebugLog({
        id: `dbg-${Date.now()}`,
        timestamp: new Date().toISOString(),
        task: "Qwen Live Chat",
        model,
        durationMs,
        prompt: messages[messages.length - 1]?.content || "",
        rawResponse: fullReply,
      });

      return { reply: fullReply, model, durationMs, evalCount: finalTokens, tokensPerSec };
    } finally {
      this.chatActive = false;
      if (this.preemptedByChat) {
        this.preemptedByChat = false;
        // Resume interrupted background agent task from the beginning
        setTimeout(() => {
          this.runTick().catch((e) => console.warn("[AI Agent] Resume tick error:", e));
        }, 800);
      }
    }
  }
}

export const aiAgent = new LocalAiAgent();
