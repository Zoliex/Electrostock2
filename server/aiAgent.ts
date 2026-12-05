import fs from "fs";
import path from "path";
import os from "os";
import { getOllamaStatus, extractComponentValueWithOllama } from "../src/lib/ollama.ts";
import {
  SiBaseUnit,
  formatSiValue,
  getSiBaseUnit,
  inferCategoryValueSpec,
  toSiValueAndUnit,
} from "../src/lib/units.ts";

const DIRECTUS_TOKEN = "MprhfY1x9EXUx-JIcxMnUzF6jY3lyC-Y";
const DEFAULT_OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const DEFAULT_OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5:1.5b";
const STATE_FILE = path.join(process.cwd(), "ai-agent-state.json");
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const CURRENT_PROMPT_VERSION = 4;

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
  // For value_unit proposals (stored strictly in SI base unit):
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
  lastSiMigrationAt?: string | null;
  eligibleValueCategoryIds: number[];
  categoryTargetMetrics: Record<number, string>;
  categoryTargetSiUnits: Record<number, SiBaseUnit>;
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

const VALID_SI_BASE_UNITS = new Set<SiBaseUnit>(["Ω", "F", "H", "V", "A", "W", "Hz", "B"]);

function parseSiUnitToken(raw?: string | null): SiBaseUnit | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (VALID_SI_BASE_UNITS.has(trimmed as SiBaseUnit)) return trimmed as SiBaseUnit;
  return getSiBaseUnit(trimmed);
}

/**
 * Reads MemAvailable on Linux (/proc/meminfo) so Linux page cache does not look like OOM.
 * Falls back to os.freemem() on Windows/macOS.
 */
function getAvailableMemoryBytes(): number {
  if (process.platform === "linux") {
    try {
      const meminfo = fs.readFileSync("/proc/meminfo", "utf-8");
      const m = meminfo.match(/^MemAvailable:\s+(\d+)\s+kB/m);
      if (m) {
        return Number(m[1]) * 1024;
      }
    } catch {
      // Fallback below
    }
  }
  return os.freemem();
}

class LocalAiAgent {
  private state: PersistedAgentState;
  private localPort = 3000;
  private isBusy = false;
  private tickRunning = false;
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
        const isCurrentVersion = Number(raw.promptVersion) === CURRENT_PROMPT_VERSION;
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
              const si = toSiValueAndUnit(p.proposedValue, p.proposedUnit);
              return { ...p, proposedValue: si.value, proposedUnit: si.unit };
            }
            return p;
          });

        const filteredProposals = isCurrentVersion
          ? sanitizedProposals
          : sanitizedProposals.filter(
              (p) =>
                !(
                  p.type === "value_unit" &&
                  p.status === "dismissed" &&
                  (!p.proposedValue || p.reason?.includes("Stage-1"))
                )
            );

        return {
          promptVersion: CURRENT_PROMPT_VERSION,
          autoLoopEnabled: raw.autoLoopEnabled !== false,
          lastWeeklyAuditAt: isCurrentVersion ? raw.lastWeeklyAuditAt || null : null,
          lastValueCategoryAuditAt: isCurrentVersion ? raw.lastValueCategoryAuditAt || null : null,
          lastValueCategoryReason: isCurrentVersion ? raw.lastValueCategoryReason || null : null,
          lastSiMigrationAt: isCurrentVersion ? raw.lastSiMigrationAt || null : null,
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
          categoryTargetSiUnits:
            isCurrentVersion &&
            raw.categoryTargetSiUnits &&
            typeof raw.categoryTargetSiUnits === "object"
              ? raw.categoryTargetSiUnits
              : {},
          classifiedCategoryIds:
            isCurrentVersion && Array.isArray(raw.classifiedCategoryIds)
              ? raw.classifiedCategoryIds.map(Number)
              : [],
          proposals: filteredProposals,
          debugLogs: Array.isArray(raw.debugLogs) ? raw.debugLogs.slice(0, 50) : [],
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
      lastSiMigrationAt: null,
      eligibleValueCategoryIds: [],
      categoryTargetMetrics: {},
      categoryTargetSiUnits: {},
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
    this.state.debugLogs = [log, ...this.state.debugLogs].slice(0, 50);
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

    // Hourly check to wake up for the next weekly cycle (7 days) or newly added parts
    this.loopTimer = setInterval(() => {
      this.runTick().catch((e) => console.warn("[AI Agent] Hourly cycle check error:", e));
    }, 60 * 60 * 1000);

    console.log("[AI Agent] Boot-chained Ollama agent scheduled (SI mode, weekly cycle)");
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
      targetMetric: string | null;
      targetSiUnit: SiBaseUnit | null;
      classified: boolean;
      componentCount: number;
      missingValueCount: number;
    }[] = [];

    try {
      const { comps, types } = await this.getCachedInventoryForRag();
      const eligibleSet = new Set(this.state.eligibleValueCategoryIds);
      const classifiedSet = new Set(this.state.classifiedCategoryIds);
      const counts = new Map<number, number>();
      const missingCounts = new Map<number, number>();

      for (const c of comps) {
        const tid = typeof c.type === "object" && c.type ? c.type.id : c.type;
        if (tid) {
          const numTid = Number(tid);
          counts.set(numTid, (counts.get(numTid) || 0) + 1);
          if (!c.value || String(c.value).trim() === "") {
            missingCounts.set(numTid, (missingCounts.get(numTid) || 0) + 1);
          }
        }
      }

      categoriesOverview = types
        .map((t) => {
          const tid = Number(t.id);
          const inferred = inferCategoryValueSpec(t.name, t.subcategory);
          const isClassified = classifiedSet.has(tid);
          const isEligible = isClassified ? eligibleSet.has(tid) : inferred.eligible;
          return {
            id: tid,
            name: String(t.name || ""),
            subcategory: String(t.subcategory || ""),
            eligible: isEligible,
            targetMetric:
              this.state.categoryTargetMetrics[tid] || (isEligible ? inferred.metric : null),
            targetSiUnit:
              this.state.categoryTargetSiUnits[tid] || (isEligible ? inferred.siUnit : null),
            classified: isClassified,
            componentCount: counts.get(tid) || 0,
            missingValueCount: missingCounts.get(tid) || 0,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name) || a.subcategory.localeCompare(b.subcategory));
    } catch {
      // Ignore if Directus temporarily unreachable
    }

    return {
      ollama,
      autoLoopEnabled: this.state.autoLoopEnabled,
      isBusy: this.isBusy || this.tickRunning,
      currentTask: this.currentTask,
      liveDebugStream: this.liveDebugStream,
      lastWeeklyAuditAt: this.state.lastWeeklyAuditAt,
      lastValueCategoryAuditAt: this.state.lastValueCategoryAuditAt,
      lastValueCategoryReason: this.state.lastValueCategoryReason,
      lastSiMigrationAt: this.state.lastSiMigrationAt || null,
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

  resolveComponentProposals(componentId: number, value: string | null, unit: string | null) {
    const si = toSiValueAndUnit(value, unit);
    let updated = 0;
    for (const p of this.state.proposals) {
      if (
        p.type === "value_unit" &&
        p.status === "pending" &&
        Number(p.componentId) === Number(componentId)
      ) {
        p.status = "approved";
        p.resolvedAt = new Date().toISOString();
        p.proposedValue = si.value;
        p.proposedUnit = si.unit;
        updated++;
      }
    }
    if (updated > 0) {
      this.ragCache = null;
      this.saveState();
    }
    return { updated };
  }

  setAutoLoop(enabled: boolean) {
    this.state.autoLoopEnabled = enabled;
    this.saveState();
    if (enabled && !this.isBusy && !this.tickRunning && !this.chatActive) {
      setTimeout(() => {
        this.runTick().catch(() => {});
      }, 250);
    }
    return this.state.autoLoopEnabled;
  }

  async runFullCycle() {
    this.state.lastWeeklyAuditAt = null;
    this.state.lastValueCategoryAuditAt = null;
    this.state.lastSiMigrationAt = null;
    this.state.classifiedCategoryIds = [];
    this.state.eligibleValueCategoryIds = [];
    this.state.categoryTargetMetrics = {};
    this.state.categoryTargetSiUnits = {};
    // Re-open previously auto-dismissed components without values so they get re-evaluated cleanly
    this.state.proposals = this.state.proposals.filter(
      (p) => !(p.type === "value_unit" && p.status === "dismissed" && !p.proposedValue)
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

  /**
   * Automatically normalizes any existing non-SI component values in Directus
   * (e.g. "10" + "kΩ" -> "10000" + "Ω", "100" + "nF" -> "0.0000001" + "F").
   */
  async migrateExistingValuesToSi(): Promise<{ scanned: number; migrated: number }> {
    try {
      this.currentTask = "Normalizing existing Directus component values to SI base units...";
      const resp = await this.directusFetch(
        "/items/components?fields=id,name,value,unit,type.id,type.name,type.subcategory&limit=-1"
      );
      const components: any[] = resp?.data || [];
      let migrated = 0;
      const examples: string[] = [];

      for (const c of components) {
        const rawVal = c.value !== null && c.value !== undefined ? String(c.value).trim() : "";
        const rawUnit = c.unit !== null && c.unit !== undefined ? String(c.unit).trim() : "";
        if (!rawVal && !rawUnit) continue;

        const typeObj = typeof c.type === "object" && c.type ? c.type : null;
        const tid = typeObj ? Number(typeObj.id) : Number(c.type);
        const hintSiUnit =
          (tid && this.state.categoryTargetSiUnits[tid]) ||
          inferCategoryValueSpec(typeObj?.name, typeObj?.subcategory).siUnit;

        const si = toSiValueAndUnit(rawVal || null, rawUnit || null, hintSiUnit);
        const nextVal = si.value ?? null;
        const nextUnit = nextVal ? si.unit ?? null : null;
        const prevVal = rawVal || null;
        const prevUnit = rawUnit || null;

        if (nextVal !== prevVal || nextUnit !== prevUnit) {
          await this.directusFetch(`/items/components/${c.id}`, {
            method: "PATCH",
            body: JSON.stringify({ value: nextVal, unit: nextUnit }),
          });
          migrated++;
          if (examples.length < 8) {
            examples.push(
              `#${c.id} ${c.name}: "${prevVal || ""}${prevUnit ? ` ${prevUnit}` : ""}" -> "${
                nextVal || ""
              }${nextUnit ? ` ${nextUnit}` : ""}"`
            );
          }
        }
      }

      this.state.lastSiMigrationAt = new Date().toISOString();
      if (migrated > 0) {
        this.ragCache = null;
        this.pushDebugLog({
          id: `dbg-si-${Date.now()}`,
          timestamp: new Date().toISOString(),
          task: `SI Base Unit Normalization (${migrated} updated)`,
          model: "deterministic-si",
          durationMs: 0,
          prompt: `Scanned ${components.length} components for non-SI units (kΩ->Ω, nF/µF->F, µH->H, MHz->Hz, mA->A...)`,
          rawResponse: examples.join("\n"),
        });
      } else {
        this.saveState();
      }

      return { scanned: components.length, migrated };
    } catch (err: any) {
      console.warn("[AI Agent] SI migration warning:", err?.message || err);
      return { scanned: 0, migrated: 0 };
    } finally {
      this.currentTask = null;
    }
  }

  async runTick() {
    if (!this.state.autoLoopEnabled || this.isBusy || this.tickRunning || this.chatActive) return;

    this.tickRunning = true;
    try {
      // Always normalize existing non-SI values in Directus first (pure Node math, 0 RAM load)
      const lastSiMs = this.state.lastSiMigrationAt
        ? new Date(this.state.lastSiMigrationAt).getTime()
        : 0;
      if (!lastSiMs || Date.now() - lastSiMs > 60 * 60 * 1000) {
        await this.migrateExistingValuesToSi();
      }

      // RAM safeguard on low-memory hosts (<= 5 GB total, e.g. RPi4) using MemAvailable
      const isLowRamHost = os.totalmem() <= 5 * 1024 ** 3;
      if (isLowRamHost && getAvailableMemoryBytes() < 180 * 1024 * 1024) {
        await this.unloadOllamaModels();
        if (getAvailableMemoryBytes() < 130 * 1024 * 1024) {
          console.warn("[AI Agent] Skipping background tick: MemAvailable critically low");
          return;
        }
      }

      const ollama = await getOllamaStatus();
      if (!ollama.available || this.chatActive) return;

      const lastAuditMs = this.state.lastWeeklyAuditAt
        ? new Date(this.state.lastWeeklyAuditAt).getTime()
        : 0;
      const isWeeklyDue = !lastAuditMs || Date.now() - lastAuditMs > SEVEN_DAYS_MS;

      if (isWeeklyDue && lastAuditMs > 0) {
        // Weekly refresh: re-evaluate categories, merges & previously unguessable components
        this.state.lastValueCategoryAuditAt = null;
        this.state.classifiedCategoryIds = [];
        this.state.eligibleValueCategoryIds = [];
        this.state.categoryTargetMetrics = {};
        this.state.categoryTargetSiUnits = {};
        this.state.proposals = this.state.proposals.filter(
          (p) => !(p.type === "value_unit" && p.status === "dismissed" && !p.proposedValue)
        );
        this.ragCache = null;
        this.saveState();
      }

      // STEP 1: Extract & classify Directus categories (which require a value + target metric & SI unit)
      if (!this.chatActive && this.state.autoLoopEnabled) {
        await this.runStage1CategoryClassification(ollama.model);
      }

      // STEP 2: Verify if subcategories can be merged (pair-by-pair weekly audit)
      if (isWeeklyDue && !this.chatActive && this.state.autoLoopEnabled) {
        await this.runCategoryMergeAudit(ollama.model);
      }

      // STEP 3: Extract missing values & SI units for all eligible unvalued components
      const failedInSessionIds = new Set<number>();
      while (this.state.autoLoopEnabled && !this.chatActive) {
        const processedOne = await this.analyzeNextUnvaluedComponent(
          ollama.model,
          failedInSessionIds
        );
        if (!processedOne) break;
        await new Promise((r) => setTimeout(r, 200));
      }

      // Cycle finished & going to weekly sleep: free Ollama model RAM on low-RAM hosts
      if (!this.chatActive && isLowRamHost) {
        await this.unloadOllamaModels();
      }
    } finally {
      this.tickRunning = false;
    }
  }

  private async runStage1CategoryClassification(model: string): Promise<number[]> {
    if (this.isBusy || this.chatActive) return this.state.eligibleValueCategoryIds;
    this.isBusy = true;
    const bgController = new AbortController();
    this.activeBgAbort = bgController;
    try {
      return await this.ensureEligibleValueCategories(model, bgController.signal);
    } catch (err: any) {
      if (err?.name !== "AbortError" && !bgController.signal.aborted) {
        console.warn("[AI Agent] Stage 1 classification error:", err?.message || err);
      }
      return this.state.eligibleValueCategoryIds;
    } finally {
      this.liveDebugStream = null;
      if (this.activeBgAbort === bgController) this.activeBgAbort = null;
      this.isBusy = false;
      this.currentTask = null;
    }
  }

  /**
   * Stage 1: Ask Qwen which Directus categories use a single scalar electrical value+unit,
   * and determine the exact requested measurement & SI base unit (Ω, F, H, V, A, W, Hz).
   */
  private async ensureEligibleValueCategories(
    model: string,
    signal: AbortSignal
  ): Promise<number[]> {
    const [typesResp, compsResp] = await Promise.all([
      this.directusFetch("/items/components_types?fields=id,name,subcategory&limit=-1"),
      this.directusFetch("/items/components?fields=id,name,type&limit=-1"),
    ]);
    const types: any[] = typesResp?.data || [];
    const comps: any[] = compsResp?.data || [];
    if (types.length === 0) return [];

    const samplesByType = new Map<number, string[]>();
    for (const c of comps) {
      const tid = typeof c.type === "object" && c.type ? Number(c.type.id) : Number(c.type);
      if (!tid || !c.name) continue;
      const arr = samplesByType.get(tid) || [];
      if (arr.length < 3) {
        arr.push(String(c.name));
        samplesByType.set(tid, arr);
      }
    }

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

    this.currentTask = "Stage 1: Classifying Directus categories & SI measurements...";
    const nextMetrics: Record<number, string> = { ...this.state.categoryTargetMetrics };
    const nextSiUnits: Record<number, SiBaseUnit> = { ...this.state.categoryTargetSiUnits };

    const pendingTypes = isFresh
      ? types.filter((t) => !classifiedSet.has(Number(t.id)))
      : types;

    if (!isFresh) {
      for (const k of Object.keys(nextMetrics)) delete nextMetrics[Number(k)];
      for (const k of Object.keys(nextSiUnits)) delete nextSiUnits[Number(k)];
      classifiedSet.clear();
    }

    try {
      for (let i = 0; i < pendingTypes.length; i++) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        const t = pendingTypes[i];
        const tid = Number(t.id);
        const catLabel = `${t.name}${t.subcategory ? ` > ${t.subcategory}` : ""}`;
        const samples = samplesByType.get(tid) || [];
        const heuristic = inferCategoryValueSpec(t.name, t.subcategory);

        const systemRule = `Classify one electronics inventory category. Return ONLY JSON:
{"eligible": boolean, "metric": string or null, "siUnit": "Ω" | "F" | "H" | "V" | "A" | "W" | "Hz" | null}
- eligible=true ONLY for categories defined by a primary scalar measurement:
  * Resistors / Potentiometers / Thermistors / Ferrite Beads -> metric "resistance", siUnit "Ω"
  * Capacitors / MLCC / Electrolytic / Supercapacitors -> metric "capacitance", siUnit "F"
  * Inductors / Chokes / Coils -> metric "inductance", siUnit "H"
  * Crystals / Resonators / Oscillators -> metric "frequency", siUnit "Hz"
  * Zener Diodes -> metric "zener voltage", siUnit "V"
  * Voltage Regulators / LDOs / Buck / Boost / Voltage References -> metric "output voltage", siUnit "V"
  * Fuses / Polyfuses -> metric "rated current", siUnit "A"
  * Discrete LEDs -> metric "forward voltage", siUnit "V"
- eligible=false for: MCUs, Logic/Op-Amp/Driver/Interface/Memory ICs, Transistors, MOSFETs, Standard/Schottky/Rectifier/TVS Diodes, Modules, Sensors, Connectors, Switches, Relays, Motors, Displays, Enclosures, Mechanical parts.`;

        const userMsg = `Category: "${catLabel}"${
          samples.length > 0 ? `\nSample parts: ${samples.join(", ")}` : ""
        }`;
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
              options: {
                temperature: 0.05,
                num_ctx: 768,
                num_thread: 4,
                num_batch: 256,
                num_predict: 64,
              },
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
          let parsedSiUnit: SiBaseUnit | null = null;

          try {
            const parsed = JSON.parse(raw || "{}");
            isEligible =
              parsed.eligible === true || String(parsed.eligible).toLowerCase() === "true";
            if (
              typeof parsed.metric === "string" &&
              parsed.metric.trim() &&
              parsed.metric.trim().toLowerCase() !== "null"
            ) {
              metric = parsed.metric.trim().slice(0, 48);
            }
            parsedSiUnit = parseSiUnitToken(parsed.siUnit);
          } catch {
            isEligible = /"eligible"\s*:\s*true/i.test(raw);
          }

          // Deterministic electronics safeguard: clear passive/regulator categories are never missed
          if (heuristic.eligible && heuristic.siUnit) {
            isEligible = true;
            metric = heuristic.metric || metric;
            parsedSiUnit = heuristic.siUnit;
          }

          if (isEligible) {
            const finalSiUnit = parsedSiUnit || heuristic.siUnit || "Ω";
            const finalMetric = metric || heuristic.metric || "nominal value";
            nextMetrics[tid] = `${finalMetric} (SI: ${finalSiUnit})`;
            nextSiUnits[tid] = finalSiUnit;
          } else {
            delete nextMetrics[tid];
            delete nextSiUnits[tid];
          }

          classifiedSet.add(tid);
          const eligibleIdsNow = Object.keys(nextMetrics).map(Number);
          this.state.categoryTargetMetrics = nextMetrics;
          this.state.categoryTargetSiUnits = nextSiUnits;
          this.state.eligibleValueCategoryIds = eligibleIdsNow;
          this.state.classifiedCategoryIds = Array.from(classifiedSet);
          if (classifiedSet.size >= allIds.length) {
            this.state.lastValueCategoryAuditAt = new Date().toISOString();
          }
          this.state.lastValueCategoryReason = `${eligibleIdsNow.length}/${classifiedSet.size} categories selected`;

          this.pushDebugLog({
            id: `dbg-${Date.now()}-${tid}`,
            timestamp: new Date().toISOString(),
            task: `Stage 1: "${catLabel}" -> ${
              isEligible ? `ELIGIBLE (${nextMetrics[tid]})` : "EXCLUDED"
            }`,
            model,
            durationMs: Date.now() - started,
            prompt: fullPromptForLog,
            rawResponse: raw,
          });
        } catch (catErr: any) {
          if (catErr?.name === "AbortError" || signal.aborted) {
            throw catErr;
          }
          // Fallback to deterministic heuristic if Ollama fails on one category
          if (heuristic.eligible && heuristic.siUnit) {
            nextMetrics[tid] = `${heuristic.metric} (SI: ${heuristic.siUnit})`;
            nextSiUnits[tid] = heuristic.siUnit;
          }
          classifiedSet.add(tid);
          this.state.categoryTargetMetrics = nextMetrics;
          this.state.categoryTargetSiUnits = nextSiUnits;
          this.state.eligibleValueCategoryIds = Object.keys(nextMetrics).map(Number);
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
    this.state.categoryTargetSiUnits = {};
    this.ragCache = null;
    this.saveState();

    const ollama = await getOllamaStatus();
    if (!ollama.available) throw new Error("Ollama unavailable");

    // Kick off the full background tick asynchronously so Stage 1 + Stage 2 run completely without HTTP timeout
    setTimeout(() => {
      this.runTick().catch((e) => console.warn("[AI Agent] Reclassify chain error:", e));
    }, 50);
  }

  async analyzeNextUnvaluedComponent(
    model: string,
    failedInSessionIds?: Set<number>
  ): Promise<boolean> {
    if (this.isBusy || this.chatActive) return false;
    this.isBusy = true;
    this.currentTask = "Scanning for components missing value/unit...";
    const bgController = new AbortController();
    this.activeBgAbort = bgController;

    try {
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
          .filter(
            (p) =>
              p.type === "value_unit" &&
              p.componentId &&
              !(p.status === "dismissed" && p.reason?.includes("Stage-1"))
          )
          .map((p) => Number(p.componentId!))
      );

      // Pick next unvalued component strictly within eligible categories
      const candidate = components.find((c) => {
        const cid = Number(c.id);
        const tid = typeof c.type === "object" && c.type ? c.type.id : c.type;
        return (
          tid &&
          eligibleSet.has(Number(tid)) &&
          (!c.value || String(c.value).trim() === "") &&
          !handledCompIds.has(cid) &&
          !failedInSessionIds?.has(cid)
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
      const inferred = inferCategoryValueSpec(
        candidate.type?.name,
        candidate.type?.subcategory
      );
      const targetMetric =
        this.state.categoryTargetMetrics[candidateTid] || inferred.metric || null;
      const targetSiUnit =
        this.state.categoryTargetSiUnits[candidateTid] || inferred.siUnit || null;

      this.currentTask = `Stage 3: Extracting ${targetMetric || "SI value"} for #${candidate.id} (${candidate.name})`;
      const started = Date.now();
      const promptSummary = `Target: ${targetMetric || "auto"}${
        targetSiUnit ? ` [SI: ${targetSiUnit}]` : ""
      }\nTitle: ${candidate.name}\nCategory: ${candidate.type?.name || ""}${
        candidate.type?.subcategory ? ` > ${candidate.type.subcategory}` : ""
      }\nPackage: ${candidate.package?.name || ""}\nDescription: ${String(
        candidate.description || ""
      ).slice(0, 320)}`;

      this.liveDebugStream = {
        task: `Stage 3: Extracting ${targetMetric || "value"} for #${candidate.id} (${candidate.name})`,
        model,
        startedAt: started,
        prompt: promptSummary,
        partialResponse: "",
      };

      try {
        const result = await extractComponentValueWithOllama(
          {
            name: candidate.name,
            description: candidate.description,
            category: candidate.type?.name || "",
            subcategory: candidate.type?.subcategory || "",
            packageName: candidate.package?.name || "",
            targetMetric,
            targetSiUnit,
          },
          model,
          bgController.signal,
          (partial) => {
            if (this.liveDebugStream) {
              this.liveDebugStream.partialResponse = partial;
            }
          }
        );
        this.liveDebugStream = null;

        const si = toSiValueAndUnit(result.value, result.unit, targetSiUnit);
        result.value = si.value;
        result.unit = si.unit;

        this.pushDebugLog({
          id: `dbg-${Date.now()}-${candidate.id}`,
          timestamp: new Date().toISOString(),
          task: `Stage 3 Value #${candidate.id} (${candidate.name}) -> ${
            result.value ? `${result.value} ${result.unit || ""} (${formatSiValue(result.value, result.unit)})` : "NONE"
          }`,
          model: result.model,
          durationMs: Date.now() - started,
          prompt: result.prompt || promptSummary,
          rawResponse: result.rawResponse || JSON.stringify(result),
        });

        // Remove any stale Stage-1-dismissed entry for this component before inserting fresh proposal
        this.state.proposals = this.state.proposals.filter(
          (p) =>
            !(
              p.type === "value_unit" &&
              Number(p.componentId) === Number(candidate.id) &&
              p.status === "dismissed"
            )
        );

        if (result.value) {
          const pretty = formatSiValue(result.value, result.unit);
          this.state.proposals.unshift({
            id: `val-${candidate.id}-${Date.now()}`,
            type: "value_unit",
            status: "pending",
            createdAt: new Date().toISOString(),
            confidence: result.confidence,
            reason: `${pretty} (SI: ${result.value}${result.unit ? ` ${result.unit}` : ""}) — ${result.reason}`,
            componentId: Number(candidate.id),
            componentName: candidate.name,
            proposedValue: result.value,
            proposedUnit: result.unit,
          });
        } else {
          this.state.proposals.unshift({
            id: `val-${candidate.id}-${Date.now()}`,
            type: "value_unit",
            status: "dismissed",
            createdAt: new Date().toISOString(),
            resolvedAt: new Date().toISOString(),
            confidence: result.confidence,
            reason: result.reason || "Target value not found in specs",
            componentId: Number(candidate.id),
            componentName: candidate.name,
            proposedValue: null,
            proposedUnit: null,
          });
        }
        this.saveState();
        return true;
      } catch (err: any) {
        // ONLY stop the whole loop if Chat explicitly preempted bgController!
        if (bgController.signal.aborted && !err?.isTimeout) {
          return false;
        }
        // Single-component timeout or parse error: skip this item for this session and continue!
        failedInSessionIds?.add(Number(candidate.id));
        this.pushDebugLog({
          id: `dbg-${Date.now()}-${candidate.id}`,
          timestamp: new Date().toISOString(),
          task: `Stage 3 Value #${candidate.id} (${candidate.name})`,
          model,
          durationMs: Date.now() - started,
          prompt: promptSummary,
          rawResponse: "",
          error: err?.message || "Extraction error",
        });
        return true;
      }
    } catch (err: any) {
      if (bgController.signal.aborted) {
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

  /**
   * Normalizes synonyms before checking truly mutually-exclusive device families.
   * Note: "ceramic" and "mlcc" are synonyms (both -> "ceramic_mlcc"), and "ldo" and "linear"
   * are compatible linear regulators, so they are NOT marked conflicting!
   */
  private hasConflictingSubtypeKeywords(textA: string, textB: string): boolean {
    const normalizeSynonyms = (s: string) =>
      s
        .toLowerCase()
        .replace(/\bmlcc\b/g, "ceramic")
        .replace(/\b(polypropylene|polyester|mylar)\b/g, "film");

    const a = normalizeSynonyms(textA);
    const b = normalizeSynonyms(textB);

    const exclusiveGroups = [
      ["schottky", "zener", "tvs", "esd", "bridge", "photodiode", "varactor", "laser", "triac", "scr", "thyristor"],
      ["npn", "pnp", "nmos", "pmos", "jfet", "igbt", "darlington"],
      ["ceramic", "electrolytic", "tantalum", "film", "supercapacitor", "mica"],
      ["0201", "0402", "0603", "0805", "1206", "1210", "2512", "sot-23", "to-220", "to-92", "qfn", "lqfp", "soic", "dip", "tssop"],
      ["buck", "boost", "linear"],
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

  private normalizeParentCategoryFamily(rawName: string): string {
    const s = rawName.toLowerCase().trim();
    if (/resistor|résist/.test(s)) return "resistor";
    if (/capacitor|condensat|mlcc/.test(s)) return "capacitor";
    if (/inductor|choke|coil|bobine/.test(s)) return "inductor";
    if (/regulator|ldo/.test(s)) return "regulator";
    if (/crystal|resonator|oscillator|quartz/.test(s)) return "crystal";
    if (/diode/.test(s) && !/led|light/.test(s)) return "diode";
    if (/transistor|mosfet|bjt/.test(s)) return "transistor";
    if (/connector|header|terminal|socket/.test(s)) return "connector";
    return s.replace(/[^a-z0-9]/g, "").replace(/ies$/, "y").replace(/s$/, "");
  }

  /**
   * Stage 2: Pair-by-pair subcategory merge verification using Qwen.
   * Comparing 2 subcategories at a time with binary JSON is fast and highly accurate on 1.5B models.
   */
  async runCategoryMergeAudit(forcedModel?: string) {
    if (this.isBusy || this.chatActive) return;
    const ollama = await getOllamaStatus();
    if (!ollama.available) throw new Error("Ollama unavailable");
    const model = forcedModel || ollama.model || DEFAULT_OLLAMA_MODEL;

    this.isBusy = true;
    this.currentTask = "Stage 2: Checking subcategory pairs for possible merges...";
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

      // Group categories by normalized family
      const groupsByParent = new Map<string, { title: string; items: any[] }>();
      for (const t of types) {
        const rawName = String(t.name || "").trim();
        if (!rawName) continue;
        const normKey = this.normalizeParentCategoryFamily(rawName);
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
          .map((p) => [p.sourceCategoryId, p.targetCategoryId].sort((a, b) => Number(a) - Number(b)).join("-"))
      );

      // Build candidate pairs across all multi-subcategory families
      const candidatePairs: { groupTitle: string; a: any; b: any }[] = [];
      for (const group of groupsByParent.values()) {
        if (group.items.length < 2) continue;
        // Sort largest component count first so `a` is naturally the larger keeper
        const sorted = [...group.items].sort(
          (x, y) => (countByType.get(Number(y.id)) || 0) - (countByType.get(Number(x.id)) || 0)
        );
        for (let i = 0; i < sorted.length; i++) {
          for (let j = i + 1; j < sorted.length; j++) {
            const a = sorted[i];
            const b = sorted[j];
            const idA = Number(a.id);
            const idB = Number(b.id);
            const subA = String(a.subcategory || "").trim();
            const subB = String(b.subcategory || "").trim();

            // Never merge a (NO SUBCATEGORY) root record with a specific subcategory
            if ((subA && !subB) || (!subA && subB)) continue;

            if (this.hasConflictingSubtypeKeywords(`${a.name || ""} ${subA}`, `${b.name || ""} ${subB}`)) {
              continue;
            }

            const pairKey = [idA, idB].sort((x, y) => x - y).join("-");
            if (existingMergeKeys.has(pairKey)) continue;

            candidatePairs.push({ groupTitle: group.title, a, b });
          }
        }
      }

      for (let idx = 0; idx < candidatePairs.length; idx++) {
        if (bgController.signal.aborted) {
          wasAborted = true;
          break;
        }

        const { groupTitle, a, b } = candidatePairs[idx];
        const idA = Number(a.id);
        const idB = Number(b.id);
        const pairKey = [idA, idB].sort((x, y) => x - y).join("-");
        if (existingMergeKeys.has(pairKey)) continue;

        const cntA = countByType.get(idA) || 0;
        const cntB = countByType.get(idB) || 0;
        const samplesA = samplesByType.get(idA) || [];
        const samplesB = samplesByType.get(idB) || [];
        const labelA = `${a.name} > ${a.subcategory ? `"${a.subcategory}"` : "(NO SUBCATEGORY)"}`;
        const labelB = `${b.name} > ${b.subcategory ? `"${b.subcategory}"` : "(NO SUBCATEGORY)"}`;

        const systemRule = `Decide if two electronics inventory subcategories are redundant duplicates that should be merged into one.
Return ONLY valid JSON: {"merge": boolean, "keepId": number, "confidence": number, "reason": "short explanation"}
MERGE=true when:
- Both represent the same component subtype with redundant/synonym naming (e.g. "Chip Resistor Surface Mount" & "SMD Resistors", "Ceramic Capacitors" & "MLCC", "LDO" & "Linear Voltage Regulators", or exact/plural duplicates).
MERGE=false when:
- They represent distinct electrical or physical subtypes worth keeping separate (e.g. SMD vs Through-Hole, Ceramic vs Electrolytic, Zener vs Schottky, Buck vs Boost, Male vs Female headers, Audio vs Power connectors).`;

        const userMsg = `Family: "${groupTitle}"
Option A (ID ${idA}, ${cntA} parts): ${labelA}${samplesA.length ? ` | Examples: ${samplesA.join(", ")}` : ""}
Option B (ID ${idB}, ${cntB} parts): ${labelB}${samplesB.length ? ` | Examples: ${samplesB.join(", ")}` : ""}`;

        const fullPrompt = `${systemRule}\n\n${userMsg}`;
        const started = Date.now();
        this.liveDebugStream = {
          task: `Stage 2 Merge Check (${idx + 1}/${candidatePairs.length}): #${idA} vs #${idB}`,
          model,
          startedAt: started,
          prompt: fullPrompt,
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
              options: {
                temperature: 0.05,
                num_ctx: 768,
                num_thread: 4,
                num_batch: 256,
                num_predict: 96,
              },
              messages: [
                { role: "system", content: systemRule },
                { role: "user", content: userMsg },
              ],
            }),
          });

          if (!res.ok || !res.body) {
            throw new Error(`Ollama merge check error ${res.status}`);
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
            const m = raw.match(/\{[\s\S]*\}/);
            if (m) {
              try {
                parsed = JSON.parse(m[0]);
              } catch {
                parsed = {};
              }
            }
          }

          const shouldMerge =
            parsed.merge === true || String(parsed.merge).toLowerCase() === "true";
          const confidence = Math.max(
            0,
            Math.min(100, Math.round(Number(parsed.confidence) || 85))
          );

          this.pushDebugLog({
            id: `dbg-merge-${Date.now()}-${idA}-${idB}`,
            timestamp: new Date().toISOString(),
            task: `Stage 2 Merge: "${labelA}" vs "${labelB}" -> ${shouldMerge ? "MERGE" : "KEEP SEPARATE"}`,
            model,
            durationMs: Date.now() - started,
            prompt: fullPrompt,
            rawResponse: raw,
          });

          if (shouldMerge && confidence >= 70) {
            const requestedKeep = Number(
              String(parsed.keepId ?? "").replace(/[^0-9]/g, "")
            );
            const target = requestedKeep === idB ? b : a;
            const source = target === b ? a : b;
            const targetId = Number(target.id);
            const srcId = Number(source.id);

            existingMergeKeys.add(pairKey);
            this.state.proposals.unshift({
              id: `merge-${srcId}-${targetId}-${Date.now()}`,
              type: "category_merge",
              status: "pending",
              createdAt: new Date().toISOString(),
              confidence,
              reason: String(parsed.reason || "Redundant subcategories in same family").slice(
                0,
                160
              ),
              sourceCategoryId: srcId,
              sourceCategoryName: source.name,
              sourceSubcategory: String(source.subcategory || "").trim(),
              targetCategoryId: targetId,
              targetCategoryName: target.name,
              targetSubcategory: String(target.subcategory || "").trim(),
              affectedCount: countByType.get(srcId) || 0,
              targetCount: countByType.get(targetId) || 0,
              sourceSamples: samplesByType.get(srcId) || [],
              targetSamples: samplesByType.get(targetId) || [],
            });
            this.saveState();
          }
        } catch (err: any) {
          if (err?.name === "AbortError" || bgController.signal.aborted) {
            wasAborted = true;
            break;
          }
          this.pushDebugLog({
            id: `dbg-merge-${Date.now()}-${idA}-${idB}`,
            timestamp: new Date().toISOString(),
            task: `Stage 2 Merge: "${labelA}" vs "${labelB}"`,
            model,
            durationMs: Date.now() - started,
            prompt: fullPrompt,
            rawResponse: "",
            error: err?.message || "Merge check error",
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

      // Always store strictly in SI base unit!
      const si = toSiValueAndUnit(rawVal, rawUnit);
      const finalVal = si.value;
      const finalUnit = finalVal ? si.unit : null;

      await this.directusFetch(`/items/components/${proposal.componentId}`, {
        method: "PATCH",
        body: JSON.stringify({
          value: finalVal,
          unit: finalUnit,
        }),
      });
      proposal.proposedValue = finalVal;
      proposal.proposedUnit = finalUnit;
      this.ragCache = null;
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
      this.ragCache = null;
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
          this.directusFetch(
            "/items/components?fields=id,name,quantity_available,value,unit,type.id,type.name,type.subcategory,location.name&limit=-1"
          ),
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
            low.map((c) => `${c.name}[${c.quantity_available}]`).join(", ") || "None"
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
            const humanVal = formatSiValue(c.value, c.unit);
            const hay = `${c.name || ""} ${c.value || ""}${c.unit || ""} ${humanVal} ${
              c.type?.name || ""
            } ${c.type?.subcategory || ""}`.toLowerCase();
            let score = 0;
            for (const term of terms) {
              if (hay.includes(term)) score += 1;
            }
            return { c, score, humanVal };
          })
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 10);

        if (scored.length > 0) {
          lines.push(
            `Matching parts: ${scored
              .map(
                ({ c, humanVal }) =>
                  `${c.name}${humanVal ? ` (${humanVal})` : ""} [qty:${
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
        setTimeout(() => {
          this.runTick().catch((e) => console.warn("[AI Agent] Resume tick error:", e));
        }, 800);
      }
    }
  }
}

export const aiAgent = new LocalAiAgent();
