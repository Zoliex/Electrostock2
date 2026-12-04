import { normalizeElectronicUnit, splitValueAndUnit } from "./units";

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
    packageName?: string | null;
    targetMetric?: string | null;
  },
  requestedModel?: string,
  externalSignal?: AbortSignal
): Promise<OllamaValueExtraction> {
  const status = await getOllamaStatus();
  if (!status.available) {
    throw new Error(status.error || "Local Ollama service is not running");
  }

  const model = requestedModel || status.model || DEFAULT_OLLAMA_MODEL;
  const cleanDescription = (component.description || "")
    .replace(/[#*`|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 700);

  const systemPrompt = `You are an electronics component engineering parser.
Extract the PRIMARY electrical/numeric value and unit from the component title and description.
Return ONLY valid JSON with this exact schema:
{
  "value": string or null,
  "unit": string or null,
  "confidence": number (0 to 100),
  "reason": string (short explanation <= 12 words)
}

Rules:
1. ${component.targetMetric ? `TARGET METRIC TO EXTRACT: "${component.targetMetric}". Extract ONLY this metric!` : "Extract the single most defining electrical/numeric value for this component type."}
2. "value" MUST contain ONLY the numeric value (NO unit letters! e.g. "800", NOT "800mA"; "10", NOT "10kΩ").
3. Allowed units ONLY: "mΩ", "Ω", "kΩ", "MΩ", "pF", "nF", "µF", "mF", "F", "nH", "µH", "mH", "H", "mV", "V", "mA", "A", "mW", "W", "Hz", "kHz", "MHz", "GHz", "KB", "MB", "pins", "%".
4. For resistors ("4R7" -> value "4.7" unit "Ω", "4K7" -> value "4.7" unit "kΩ", "100R" -> value "100" unit "Ω").
5. If the target metric is NOT present in the title or description, return {"value": null, "unit": null, "confidence": 85, "reason": "Target metric not found in specs"}.
6. Do NOT invent values not supported by the title or description.`;

  const userPrompt = [
    component.targetMetric ? `Target Metric: ${component.targetMetric}` : "",
    `Title: ${component.name}`,
    component.category ? `Category: ${component.category}` : "",
    component.packageName ? `Package: ${component.packageName}` : "",
    cleanDescription ? `Description: ${cleanDescription}` : "Description: (none)",
  ]
    .filter(Boolean)
    .join("\n");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35000);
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
        stream: false,
        format: "json",
        keep_alive: "10m",
        options: {
          temperature: 0.1,
          num_predict: 160,
        },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Ollama API error ${res.status}: ${txt}`);
    }

    const data = await res.json();
    const rawContent = String(data?.message?.content || "{}").trim();

    let parsed: any = {};
    try {
      parsed = JSON.parse(rawContent);
    } catch {
      const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      }
    }

    const { value: val, unit } = splitValueAndUnit(parsed.value, parsed.unit);

    const rawConf = Number(parsed.confidence);
    const confidence = Number.isFinite(rawConf)
      ? Math.max(0, Math.min(100, Math.round(rawConf)))
      : val
      ? 70
      : 80;

    return {
      value: val,
      unit,
      confidence,
      reason: String(parsed.reason || (val ? "Extracted from specs" : "No scalar value needed")).slice(0, 140),
      model,
    };
  } finally {
    clearTimeout(timeout);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}
