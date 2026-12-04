export interface UnitGroup {
  label: string;
  units: { value: string; label: string }[];
}

export const ELECTRONIC_UNIT_GROUPS: UnitGroup[] = [
  {
    label: "Resistance",
    units: [
      { value: "mΩ", label: "mΩ (milliohm)" },
      { value: "Ω", label: "Ω (ohm)" },
      { value: "kΩ", label: "kΩ (kilohm)" },
      { value: "MΩ", label: "MΩ (megohm)" },
    ],
  },
  {
    label: "Capacitance",
    units: [
      { value: "pF", label: "pF (picofarad)" },
      { value: "nF", label: "nF (nanofarad)" },
      { value: "µF", label: "µF (microfarad)" },
      { value: "mF", label: "mF (millifarad)" },
      { value: "F", label: "F (farad)" },
    ],
  },
  {
    label: "Inductance",
    units: [
      { value: "nH", label: "nH (nanohenry)" },
      { value: "µH", label: "µH (microhenry)" },
      { value: "mH", label: "mH (millihenry)" },
      { value: "H", label: "H (henry)" },
    ],
  },
  {
    label: "Voltage / Current / Power",
    units: [
      { value: "mV", label: "mV (millivolt)" },
      { value: "V", label: "V (volt)" },
      { value: "mA", label: "mA (milliamp)" },
      { value: "A", label: "A (ampere)" },
      { value: "mW", label: "mW (milliwatt)" },
      { value: "W", label: "W (watt)" },
    ],
  },
  {
    label: "Frequency",
    units: [
      { value: "Hz", label: "Hz (hertz)" },
      { value: "kHz", label: "kHz (kilohertz)" },
      { value: "MHz", label: "MHz (megahertz)" },
      { value: "GHz", label: "GHz (gigahertz)" },
    ],
  },
  {
    label: "Other",
    units: [
      { value: "KB", label: "KB" },
      { value: "MB", label: "MB" },
      { value: "pins", label: "pins" },
      { value: "%", label: "%" },
    ],
  },
];

export const ALL_UNITS = ELECTRONIC_UNIT_GROUPS.flatMap((g) => g.units.map((u) => u.value));

export function normalizeElectronicUnit(raw?: string | null): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s || s.toLowerCase() === "null" || s.toLowerCase() === "none" || s === "N/A") {
    return null;
  }

  const lower = s.toLowerCase().replace(/\s+/g, "");
  const map: Record<string, string> = {
    ohm: "Ω",
    ohms: "Ω",
    r: "Ω",
    "ω": "Ω",
    mohm: "mΩ",
    mohms: "mΩ",
    kohm: "kΩ",
    kohms: "kΩ",
    k: "kΩ",
    kr: "kΩ",
    "kω": "kΩ",
    meg: "MΩ",
    megohm: "MΩ",
    megohms: "MΩ",
    mr: "MΩ",
    "mω": "MΩ",
    pf: "pF",
    nf: "nF",
    uf: "µF",
    "μf": "µF",
    mf: "mF",
    f: "F",
    nh: "nH",
    uh: "µH",
    "μh": "µH",
    mh: "mH",
    h: "H",
    mv: "mV",
    v: "V",
    ma: "mA",
    a: "A",
    mw: "mW",
    w: "W",
    hz: "Hz",
    khz: "kHz",
    mhz: "MHz",
    ghz: "GHz",
    kb: "KB",
    mb: "MB",
    pin: "pins",
    pins: "pins",
    "%": "%",
  };

  if (s === "MΩ" || s === "mΩ") return s;
  if (map[lower]) return map[lower];

  const exact = ALL_UNITS.find((u) => u.toLowerCase() === lower);
  return exact ?? s;
}

/**
 * Splits a combined value+unit string (e.g. "800mA", "10kΩ", "4K7", "100 nF")
 * into separate clean `value` and normalized `unit` fields.
 */
export function splitValueAndUnit(
  rawValue?: string | null,
  rawUnit?: string | null
): { value: string | null; unit: string | null } {
  let unit = normalizeElectronicUnit(rawUnit);

  if (rawValue === null || rawValue === undefined) {
    return { value: null, unit: null };
  }

  let val = String(rawValue).trim();
  if (!val || val.toLowerCase() === "null" || val.toLowerCase() === "n/a" || val.toLowerCase() === "none") {
    return { value: null, unit: null };
  }

  // Handle engineering notation like 4K7, 4R7, 2M2, 100R
  const engMatch = val.match(/^(\d+)([RrKkMm])(\d*)$/);
  if (engMatch) {
    const whole = engMatch[1];
    const mult = engMatch[2].toUpperCase();
    const frac = engMatch[3];
    const numeric = frac ? `${whole}.${frac}` : whole;
    const inferredUnit = mult === "R" ? "Ω" : mult === "K" ? "kΩ" : "MΩ";
    return { value: numeric, unit: unit || inferredUnit };
  }

  // Handle combined number + unit suffix, e.g. "800mA", "800 mA", "10kΩ", "3.3V", "10%"
  const suffixMatch = val.match(/^([+-]?\d+(?:[.,]\d+)?(?:\s*[-~]\s*[+-]?\d+(?:[.,]\d+)?)?)\s*([a-zA-ZµμΩ%]+)$/);
  if (suffixMatch) {
    const numericPart = suffixMatch[1].replace(/,/g, ".").trim();
    const rawSuffix = suffixMatch[2].trim();
    const normalizedSuffix = normalizeElectronicUnit(rawSuffix);
    const isKnownUnit = normalizedSuffix !== null && ALL_UNITS.includes(normalizedSuffix);

    if (isKnownUnit) {
      return {
        value: numericPart,
        unit: unit || normalizedSuffix,
      };
    }
    if (unit && rawSuffix.toLowerCase() === unit.toLowerCase()) {
      return {
        value: numericPart,
        unit,
      };
    }
  }

  // If unit was appended directly (case-insensitive) at the end of val
  if (unit) {
    const escaped = unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const trailingRegex = new RegExp(`\\s*${escaped}$`, "i");
    if (trailingRegex.test(val)) {
      const stripped = val.replace(trailingRegex, "").trim();
      if (stripped) val = stripped;
    }
  }

  return { value: val, unit };
}
