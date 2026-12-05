import { SiBaseUnit, toSiValueAndUnit } from "./units";

const DEFAULT_OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const DEFAULT_OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5:1.5b";

export interface OllamaStatusResult {
  available: boolean;
  url: string;
  model: string;
  models: string[];
  error?: string;
}

export interface OllamaValueExtraction {
  value: string | null;
  unit: string | null;
  confidence: number;
  reason: string;
  model: string;
  prompt?: string;
  rawResponse?: string;
}

export async function getOllamaStatus(): Promise<OllamaStatusResult> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);

    const res = await fetch(`${DEFAULT_OLLAMA_URL}/api/tags`, {
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      return {
        available: false,
        url: DEFAULT_OLLAMA_URL,
        model: DEFAULT_OLLAMA_MODEL,
        models: [],
        error: `Ollama HTTP ${res.status}`,
      };
    }

    const data = await res.json();
    const models: string[] = Array.isArray(data?.models)
      ? data.models.map((m: any) => String(m.name || m.model))
      : [];

    const preferred =
      models.find((m) => m === DEFAULT_OLLAMA_MODEL) ||
      models.find((m) => m.startsWith("qwen2.5")) ||
      models[0] ||
      DEFAULT_OLLAMA_MODEL;

    return {
      available: models.length > 0,
      url: DEFAULT_OLLAMA_URL,
      model: preferred,
      models,
    };
  } catch (err: any) {
    return {
      available: false,
      url: DEFAULT_OLLAMA_URL,
      model: DEFAULT_OLLAMA_MODEL,
      models: [],
      error: err?.name === "AbortError" ? "Ollama timeout" : err?.message || "Ollama unreachable",
    };
  }
}

export async function extractComponentValueWithOllama(
  component: {
    name: string;
    description?: string | null;
    category?: string | null;
    subcategory?: string | null;
    packageName?: string | null;
    targetMetric?: string | null;
    targetSiUnit?: SiBaseUnit | null;
  },
  requestedModel?: string,
  externalSignal?: AbortSignal,
  onPartial?: (partial: string) => void
): Promise<OllamaValueExtraction> {
  let model = requestedModel || DEFAULT_OLLAMA_MODEL;
  if (!requestedModel) {
    const status = await getOllamaStatus();
    if (!status.available) {
      throw new Error(status.error || "Local Ollama service is not running");
    }
    model = status.model || DEFAULT_OLLAMA_MODEL;
  }

  const cleanDescription = (component.description || "")
    .replace(/[#*`|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 520);

  const unitInstruction = component.targetSiUnit
    ? `Required physical dimension: base SI unit "${component.targetSiUnit}" (you may output standard multiples such as mΩ/Ω/kΩ/MΩ for Ω, pF/nF/µF/F for F, nH/µH/mH/H for H, mV/V for V, µA/mA/A for A, mW/W for W, Hz/kHz/MHz/GHz for Hz — it will be converted to SI "${component.targetSiUnit}"). Do NOT extract an unrelated rating (e.g. do NOT return 50V voltage rating when capacitance F is requested!).`
    : `Allowed units ONLY: "mΩ", "Ω", "kΩ", "MΩ", "pF", "nF", "µF", "mF", "F", "nH", "µH", "mH", "H", "mV", "V", "µA", "mA", "A", "mW", "W", "Hz", "kHz", "MHz", "GHz".`;

  const systemPrompt = `Extract the PRIMARY scalar electrical value and unit from an electronic component.
Return ONLY valid JSON: {"value": string or null, "unit": string or null, "confidence": number, "reason": string}
Rules:
1. ${
    component.targetMetric
      ? `TARGET MEASUREMENT: "${component.targetMetric}". Extract ONLY this measurement!`
      : "Extract the single defining electrical value for this component."
  }
2. "value" MUST be a number only (e.g. "10", "4.7", "100", "0.1" — NEVER include unit letters in value).
3. ${unitInstruction}
4. Engineering codes: "4R7" -> value "4.7" unit "Ω", "4K7" -> value "4.7" unit "kΩ", "100R" -> value "100" unit "Ω", "104" MLCC -> value "100" unit "nF".
5. If the requested measurement is NOT present in Title or Description, return {"value": null, "unit": null, "confidence": 85, "reason": "Target value not in text"}. Never guess.`;

  const catFull = [component.category, component.subcategory].filter(Boolean).join(" > ");
  const userPrompt = [
    component.targetMetric
      ? `Requested Measurement: ${component.targetMetric}${
          component.targetSiUnit ? ` (SI base: ${component.targetSiUnit})` : ""
        }`
      : "",
    `Title: ${component.name}`,
    catFull ? `Category: ${catFull}` : "",
    component.packageName ? `Package: ${component.packageName}` : "",
    cleanDescription ? `Specs: ${cleanDescription}` : "Specs: (none)",
  ]
    .filter(Boolean)
    .join("\n");

  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 90000);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const res = await fetch(`${DEFAULT_OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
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
          num_predict: 110,
        },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!res.ok || !res.body) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Ollama API error ${res.status}: ${txt}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let rawContent = "";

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
          const chunk = JSON.parse(tr);
          if (chunk?.message?.content) {
            rawContent += chunk.message.content;
            onPartial?.(rawContent);
          }
        } catch {
          // ignore partial JSON frame
        }
      }
    }

    rawContent = rawContent.trim() || "{}";

    let parsed: any = {};
    try {
      parsed = JSON.parse(rawContent);
    } catch {
      const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          parsed = JSON.parse(jsonMatch[0]);
        } catch {
          parsed = {};
        }
      }
    }

    // Convert immediately to strict SI base unit!
    let { value: siVal, unit: siUnit } = toSiValueAndUnit(
      parsed.value,
      parsed.unit,
      component.targetSiUnit
    );

    // Dimension guard: if category demands a specific SI base unit (e.g. F for Capacitor),
    // reject mismatched physical units (e.g. 50 V voltage rating or 10 % tolerance)
    let rejectionReason: string | null = null;
    if (siVal && component.targetSiUnit && siUnit !== component.targetSiUnit) {
      rejectionReason = `Rejected mismatched unit "${siUnit || "none"}" (expected ${component.targetSiUnit})`;
      siVal = null;
      siUnit = null;
    }

    const rawConf = Number(parsed.confidence);
    const confidence = Number.isFinite(rawConf)
      ? Math.max(0, Math.min(100, Math.round(rawConf)))
      : siVal
      ? 75
      : 80;

    return {
      value: siVal,
      unit: siVal ? siUnit : null,
      confidence,
      reason: String(
        rejectionReason ||
          parsed.reason ||
          (siVal ? "Extracted & converted to SI" : "Target value not found in specs")
      ).slice(0, 140),
      model,
      prompt: `${systemPrompt}\n\n${userPrompt}`,
      rawResponse: rawContent,
    };
  } catch (err: any) {
    if (timedOut && !externalSignal?.aborted) {
      const timeoutErr: any = new Error("Ollama inference timed out after 90s");
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timeout);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}
