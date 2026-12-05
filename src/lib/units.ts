export interface UnitGroup {
  label: string;
  baseUnit?: SiBaseUnit;
  units: { value: string; label: string }[];
}

export type SiBaseUnit = "Ω" | "F" | "H" | "V" | "A" | "W" | "Hz" | "B";

export const ELECTRONIC_UNIT_GROUPS: UnitGroup[] = [
  {
    label: "Resistance (SI: Ω)",
    baseUnit: "Ω",
    units: [
      { value: "mΩ", label: "mΩ (milliohm)" },
      { value: "Ω", label: "Ω (ohm — SI)" },
      { value: "kΩ", label: "kΩ (kilohm)" },
      { value: "MΩ", label: "MΩ (megohm)" },
      { value: "GΩ", label: "GΩ (gigohm)" },
    ],
  },
  {
    label: "Capacitance (SI: F)",
    baseUnit: "F",
    units: [
      { value: "pF", label: "pF (picofarad)" },
      { value: "nF", label: "nF (nanofarad)" },
      { value: "µF", label: "µF (microfarad)" },
      { value: "mF", label: "mF (millifarad)" },
      { value: "F", label: "F (farad — SI)" },
    ],
  },
  {
    label: "Inductance (SI: H)",
    baseUnit: "H",
    units: [
      { value: "nH", label: "nH (nanohenry)" },
      { value: "µH", label: "µH (microhenry)" },
      { value: "mH", label: "mH (millihenry)" },
      { value: "H", label: "H (henry — SI)" },
    ],
  },
  {
    label: "Voltage (SI: V)",
    baseUnit: "V",
    units: [
      { value: "µV", label: "µV (microvolt)" },
      { value: "mV", label: "mV (millivolt)" },
      { value: "V", label: "V (volt — SI)" },
      { value: "kV", label: "kV (kilovolt)" },
    ],
  },
  {
    label: "Current (SI: A)",
    baseUnit: "A",
    units: [
      { value: "µA", label: "µA (microamp)" },
      { value: "mA", label: "mA (milliamp)" },
      { value: "A", label: "A (ampere — SI)" },
    ],
  },
  {
    label: "Power (SI: W)",
    baseUnit: "W",
    units: [
      { value: "mW", label: "mW (milliwatt)" },
      { value: "W", label: "W (watt — SI)" },
      { value: "kW", label: "kW (kilowatt)" },
    ],
  },
  {
    label: "Frequency (SI: Hz)",
    baseUnit: "Hz",
    units: [
      { value: "Hz", label: "Hz (hertz — SI)" },
      { value: "kHz", label: "kHz (kilohertz)" },
      { value: "MHz", label: "MHz (megahertz)" },
      { value: "GHz", label: "GHz (gigahertz)" },
    ],
  },
  {
    label: "Other",
    units: [
      { value: "B", label: "B (bytes — SI)" },
      { value: "KB", label: "KB" },
      { value: "MB", label: "MB" },
      { value: "GB", label: "GB" },
      { value: "pins", label: "pins" },
      { value: "%", label: "%" },
    ],
  },
];

export const ALL_UNITS = ELECTRONIC_UNIT_GROUPS.flatMap((g) => g.units.map((u) => u.value));

interface UnitScaleEntry {
  baseUnit: SiBaseUnit;
  exp: number; // power of 10 relative to SI base unit
}

const UNIT_TO_SI_MAP: Record<string, UnitScaleEntry> = {
  "µΩ": { baseUnit: "Ω", exp: -6 },
  "mΩ": { baseUnit: "Ω", exp: -3 },
  "Ω": { baseUnit: "Ω", exp: 0 },
  "kΩ": { baseUnit: "Ω", exp: 3 },
  "MΩ": { baseUnit: "Ω", exp: 6 },
  "GΩ": { baseUnit: "Ω", exp: 9 },

  "pF": { baseUnit: "F", exp: -12 },
  "nF": { baseUnit: "F", exp: -9 },
  "µF": { baseUnit: "F", exp: -6 },
  "mF": { baseUnit: "F", exp: -3 },
  "F": { baseUnit: "F", exp: 0 },

  "pH": { baseUnit: "H", exp: -12 },
  "nH": { baseUnit: "H", exp: -9 },
  "µH": { baseUnit: "H", exp: -6 },
  "mH": { baseUnit: "H", exp: -3 },
  "H": { baseUnit: "H", exp: 0 },

  "µV": { baseUnit: "V", exp: -6 },
  "mV": { baseUnit: "V", exp: -3 },
  "V": { baseUnit: "V", exp: 0 },
  "kV": { baseUnit: "V", exp: 3 },

  "µA": { baseUnit: "A", exp: -6 },
  "mA": { baseUnit: "A", exp: -3 },
  "A": { baseUnit: "A", exp: 0 },
  "kA": { baseUnit: "A", exp: 3 },

  "µW": { baseUnit: "W", exp: -6 },
  "mW": { baseUnit: "W", exp: -3 },
  "W": { baseUnit: "W", exp: 0 },
  "kW": { baseUnit: "W", exp: 3 },

  "Hz": { baseUnit: "Hz", exp: 0 },
  "kHz": { baseUnit: "Hz", exp: 3 },
  "MHz": { baseUnit: "Hz", exp: 6 },
  "GHz": { baseUnit: "Hz", exp: 9 },

  "B": { baseUnit: "B", exp: 0 },
  "KB": { baseUnit: "B", exp: 3 },
  "MB": { baseUnit: "B", exp: 6 },
  "GB": { baseUnit: "B", exp: 9 },
};

const PREFIX_EXP: Record<string, number> = {
  p: -12,
  n: -9,
  u: -6,
  µ: -6,
  μ: -6,
  m: -3,
  k: 3,
  K: 3,
  M: 6,
  G: 9,
};

export function getSiBaseUnit(unit?: string | null): SiBaseUnit | null {
  const norm = normalizeElectronicUnit(unit);
  if (!norm) return null;
  return UNIT_TO_SI_MAP[norm]?.baseUnit ?? null;
}

export function getQuickUnitsForBase(baseUnit?: SiBaseUnit | null): string[] {
  switch (baseUnit) {
    case "Ω":
      return ["mΩ", "Ω", "kΩ", "MΩ"];
    case "F":
      return ["pF", "nF", "µF", "F"];
    case "H":
      return ["nH", "µH", "mH", "H"];
    case "V":
      return ["mV", "V"];
    case "A":
      return ["µA", "mA", "A"];
    case "W":
      return ["mW", "W"];
    case "Hz":
      return ["Hz", "kHz", "MHz", "GHz"];
    case "B":
      return ["B", "KB", "MB", "GB"];
    default:
      return ["Ω", "kΩ", "nF", "µF", "µH", "V", "mA", "MHz"];
  }
}

export function normalizeElectronicUnit(raw?: string | null): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s || s.toLowerCase() === "null" || s.toLowerCase() === "none" || s === "N/A") {
    return null;
  }

  // Case-sensitive disambiguations first (m vs M!)
  if (s === "MΩ" || s === "mΩ" || s === "mV" || s === "mA" || s === "mW" || s === "mF" || s === "mH") {
    return s;
  }
  if (/^M\s*(ohm|ohms|ω|Ω|r)$/i.test(s) && s.startsWith("M")) return "MΩ";
  if (/^m\s*(ohm|ohms|ω|Ω|r)$/i.test(s) && s.startsWith("m")) return "mΩ";

  const compact = s.replace(/\s+/g, "");
  if (compact === "M" || compact === "MR" || compact === "MΩ" || compact === "Mω") return "MΩ";
  if (compact === "mΩ" || compact === "mω") return "mΩ";
  if (compact === "mF") return "mF";
  if (compact === "MF") return "µF"; // vintage capacitor notation MF = µF
  if (compact === "mH") return "mH";
  if (compact === "MH" || compact === "MHz") return compact === "MHz" ? "MHz" : "MHz";

  const lower = compact.toLowerCase();
  const map: Record<string, string> = {
    ohm: "Ω",
    ohms: "Ω",
    r: "Ω",
    "ω": "Ω",
    "Ω": "Ω",
    uohm: "µΩ",
    "µω": "µΩ",
    mohm: "mΩ",
    mohms: "mΩ",
    milliohm: "mΩ",
    milliohms: "mΩ",
    kohm: "kΩ",
    kohms: "kΩ",
    kilohm: "kΩ",
    kilohms: "kΩ",
    kiloohm: "kΩ",
    k: "kΩ",
    kr: "kΩ",
    "kω": "kΩ",
    meg: "MΩ",
    megohm: "MΩ",
    megohms: "MΩ",
    megaohm: "MΩ",
    mr: "MΩ",
    "mω": "MΩ",
    gohm: "GΩ",
    gohms: "GΩ",
    pf: "pF",
    picofarad: "pF",
    nf: "nF",
    nanofarad: "nF",
    uf: "µF",
    "µf": "µF",
    "μf": "µF",
    microfarad: "µF",
    mf: "mF",
    millifarad: "mF",
    f: "F",
    farad: "F",
    farads: "F",
    ph: "pH",
    nh: "nH",
    nanohenry: "nH",
    uh: "µH",
    "µh": "µH",
    "μh": "µH",
    microhenry: "µH",
    mh: "mH",
    millihenry: "mH",
    h: "H",
    henry: "H",
    uv: "µV",
    "µv": "µV",
    "μv": "µV",
    mv: "mV",
    millivolt: "mV",
    v: "V",
    volt: "V",
    volts: "V",
    vdc: "V",
    vac: "V",
    kv: "kV",
    ua: "µA",
    "µa": "µA",
    "μa": "µA",
    ma: "mA",
    milliamp: "mA",
    milliamps: "mA",
    a: "A",
    amp: "A",
    amps: "A",
    ampere: "A",
    ka: "kA",
    uw: "µW",
    "µw": "µW",
    mw: "mW",
    milliwatt: "mW",
    w: "W",
    watt: "W",
    watts: "W",
    kw: "kW",
    hz: "Hz",
    hertz: "Hz",
    khz: "kHz",
    kilohertz: "kHz",
    mhz: "MHz",
    megahertz: "MHz",
    ghz: "GHz",
    gigahertz: "GHz",
    b: "B",
    byte: "B",
    bytes: "B",
    kb: "KB",
    mb: "MB",
    gb: "GB",
    pin: "pins",
    pins: "pins",
    "%": "%",
  };

  if (map[lower]) return map[lower];

  const exact = ALL_UNITS.find((u) => u.toLowerCase() === lower);
  return exact ?? s;
}

/**
 * Exact decimal string power-of-10 shifter without IEEE-754 floating-point drift.
 * Example: shiftDecimalString("4.7", 3) -> "4700"
 * Example: shiftDecimalString("100", -9) -> "0.0000001"
 */
export function shiftDecimalString(rawNum: string, expShift: number): string {
  const cleaned = rawNum.trim().replace(/,/g, ".");
  const m = cleaned.match(/^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/);
  if (!m) return cleaned;

  const sign = m[1] === "-" ? "-" : "";
  const intPart = m[2];
  const fracPart = m[3] || "";
  const sciExp = m[4] ? parseInt(m[4], 10) : 0;

  const digitsRaw = (intPart + fracPart).replace(/^0+/, "");
  if (!digitsRaw) return "0";

  // Position of decimal point from start of digitsRaw
  const leadingZerosInInt = intPart.replace(/^0+/, "");
  let decPos: number;
  if (leadingZerosInInt.length > 0) {
    decPos = leadingZerosInInt.length + sciExp + expShift;
  } else {
    const firstNonZeroInFrac = fracPart.search(/[1-9]/);
    decPos = -firstNonZeroInFrac + sciExp + expShift;
  }

  let result: string;
  if (decPos >= digitsRaw.length) {
    result = digitsRaw + "0".repeat(decPos - digitsRaw.length);
  } else if (decPos <= 0) {
    const trimmedDigits = digitsRaw.replace(/0+$/, "");
    result = "0." + "0".repeat(-decPos) + trimmedDigits;
  } else {
    const left = digitsRaw.slice(0, decPos);
    const right = digitsRaw.slice(decPos).replace(/0+$/, "");
    result = right ? `${left}.${right}` : left;
  }

  return result === "0" ? "0" : sign + result;
}

function shiftMaybeRangeString(valStr: string, expShift: number): string {
  const rangeMatch = valStr.match(
    /^([+-]?\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?)\s*([-~])\s*([+-]?\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?)$/
  );
  if (rangeMatch) {
    const left = shiftDecimalString(rangeMatch[1], expShift);
    const sep = rangeMatch[2];
    const right = shiftDecimalString(rangeMatch[3], expShift);
    return `${left}${sep}${right}`;
  }
  return shiftDecimalString(valStr, expShift);
}

/**
 * Splits a combined value+unit string (e.g. "800mA", "10kΩ", "4K7", "100 nF", "4u7")
 * into separate clean `value` and normalized `unit` fields (before SI scaling).
 */
export function splitValueAndUnit(
  rawValue?: string | null,
  rawUnit?: string | null,
  hintSiUnit?: SiBaseUnit | null
): { value: string | null; unit: string | null } {
  let unit = normalizeElectronicUnit(rawUnit);

  if (rawValue === null || rawValue === undefined) {
    return { value: null, unit: null };
  }

  let val = String(rawValue).trim();
  if (!val || val.toLowerCase() === "null" || val.toLowerCase() === "n/a" || val.toLowerCase() === "none") {
    return { value: null, unit: null };
  }

  // 1. Engineering inline radix notation: 4K7, 4R7, 2M2, 100R, 4u7, 2n2, 4p7
  const engMatch = val.match(/^(\d+)([RrKkMmUuµμNnPp])(\d+)$/);
  if (engMatch) {
    const whole = engMatch[1];
    const letter = engMatch[2];
    const frac = engMatch[3];
    const numeric = `${whole}.${frac}`;

    let inferredUnit: string | null = null;
    if (letter === "R" || letter === "r") {
      inferredUnit = "Ω";
    } else if (letter === "K" || letter === "k") {
      inferredUnit = hintSiUnit === "Hz" ? "kHz" : "kΩ";
    } else if (letter === "M") {
      inferredUnit = hintSiUnit === "Hz" ? "MHz" : "MΩ";
    } else if (letter === "m") {
      inferredUnit =
        hintSiUnit === "H"
          ? "mH"
          : hintSiUnit === "V"
          ? "mV"
          : hintSiUnit === "A"
          ? "mA"
          : hintSiUnit === "W"
          ? "mW"
          : hintSiUnit === "F"
          ? "mF"
          : "mΩ";
    } else if (letter === "u" || letter === "U" || letter === "µ" || letter === "μ") {
      inferredUnit = hintSiUnit === "H" ? "µH" : hintSiUnit === "A" ? "µA" : hintSiUnit === "V" ? "µV" : "µF";
    } else if (letter === "n" || letter === "N") {
      inferredUnit = hintSiUnit === "H" ? "nH" : "nF";
    } else if (letter === "p" || letter === "P") {
      inferredUnit = hintSiUnit === "H" ? "pH" : "pF";
    }
    return { value: numeric, unit: unit || inferredUnit };
  }

  // 2. Trailing single-letter prefix shorthand with hintSiUnit (e.g. "100n", "22p", "4.7u", "10k", "100R")
  const shortSuffixMatch = val.match(/^([+-]?\d+(?:[.,]\d+)?)\s*([RrKkMmUuµμNnPp])$/);
  if (shortSuffixMatch) {
    const numericPart = shortSuffixMatch[1].replace(/,/g, ".");
    const letter = shortSuffixMatch[2];
    if (letter === "R" || letter === "r") {
      return { value: numericPart, unit: unit || "Ω" };
    }
    if ((letter === "K" || letter === "k") && (!unit || unit === "Ω" || unit === "Hz")) {
      return { value: numericPart, unit: (unit === "Hz" || hintSiUnit === "Hz") ? "kHz" : "kΩ" };
    }
    if (letter === "M" && (!unit || unit === "Ω" || unit === "Hz")) {
      return { value: numericPart, unit: (unit === "Hz" || hintSiUnit === "Hz") ? "MHz" : "MΩ" };
    }
    const effectiveBase = getSiBaseUnit(unit) || hintSiUnit;
    if (effectiveBase && PREFIX_EXP[letter] !== undefined) {
      const targetExp = PREFIX_EXP[letter];
      const matchedUnit = Object.entries(UNIT_TO_SI_MAP).find(
        ([, info]) => info.baseUnit === effectiveBase && info.exp === targetExp
      )?.[0];
      if (matchedUnit) {
        return { value: numericPart, unit: matchedUnit };
      }
    }
  }

  // 3. Combined number + full unit suffix, e.g. "800mA", "800 mA", "10kΩ", "3.3V", "100nF", "10%"
  const suffixMatch = val.match(
    /^([+-]?\d+(?:[.,]\d+)?(?:\s*[-~]\s*[+-]?\d+(?:[.,]\d+)?)?)\s*([a-zA-ZµμΩω%]+)$/
  );
  if (suffixMatch) {
    const numericPart = suffixMatch[1].replace(/,/g, ".").trim();
    const rawSuffix = suffixMatch[2].trim();
    const normalizedSuffix = normalizeElectronicUnit(rawSuffix);
    const isKnownUnit =
      normalizedSuffix !== null &&
      (ALL_UNITS.includes(normalizedSuffix) || UNIT_TO_SI_MAP[normalizedSuffix] !== undefined);

    if (isKnownUnit) {
      // Note: if rawValue already carried a specific prefix (e.g. "10kΩ") and rawUnit was base ("Ω"), keep normalizedSuffix!
      const rawUnitScale = unit ? UNIT_TO_SI_MAP[unit] : undefined;
      const suffixScale = normalizedSuffix ? UNIT_TO_SI_MAP[normalizedSuffix] : undefined;
      const chosenUnit =
        !unit || (rawUnitScale && suffixScale && rawUnitScale.baseUnit === suffixScale.baseUnit && rawUnitScale.exp === 0)
          ? normalizedSuffix
          : unit;
      return {
        value: numericPart,
        unit: chosenUnit,
      };
    }
    if (unit && rawSuffix.toLowerCase() === unit.toLowerCase()) {
      return {
        value: numericPart,
        unit,
      };
    }
  }

  // 4. Strip trailing duplicate unit if present
  if (unit) {
    const escaped = unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const trailingRegex = new RegExp(`\\s*${escaped}$`, "i");
    if (trailingRegex.test(val)) {
      const stripped = val.replace(trailingRegex, "").trim();
      if (stripped) val = stripped;
    }
  }

  val = val.replace(/,/g, ".");
  if (!unit && hintSiUnit && /^[+-]?\d+(?:\.\d+)?$/.test(val)) {
    unit = hintSiUnit;
  }

  return { value: val, unit };
}

/**
 * Converts any electronic value + unit into strict SI base storage format:
 *   - 10 kΩ   -> { value: "10000", unit: "Ω" }
 *   - 4K7     -> { value: "4700", unit: "Ω" }
 *   - 100 nF  -> { value: "0.0000001", unit: "F" }
 *   - 16 MHz  -> { value: "16000000", unit: "Hz" }
 *   - 800 mA  -> { value: "0.8", unit: "A" }
 *   - 3.3 V   -> { value: "3.3", unit: "V" }
 */
export function toSiValueAndUnit(
  rawValue?: string | null,
  rawUnit?: string | null,
  hintSiUnit?: SiBaseUnit | null
): { value: string | null; unit: string | null } {
  const split = splitValueAndUnit(rawValue, rawUnit, hintSiUnit);
  if (!split.value) {
    return { value: null, unit: null };
  }

  const normUnit = split.unit || (hintSiUnit ?? null);
  if (!normUnit) {
    // Clean numeric normalize if plain number without unit
    if (/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(split.value)) {
      return { value: shiftDecimalString(split.value, 0), unit: null };
    }
    return { value: split.value, unit: null };
  }

  const scale = UNIT_TO_SI_MAP[normUnit];
  if (!scale) {
    return { value: split.value, unit: normUnit };
  }

  // Only shift if value is a clean number or numeric range
  const isNumericOrRange =
    /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?:\s*[-~]\s*[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)?$/.test(
      split.value
    );
  if (!isNumericOrRange) {
    return { value: split.value, unit: scale.baseUnit };
  }

  const siVal = shiftMaybeRangeString(split.value, scale.exp);
  return {
    value: siVal,
    unit: scale.baseUnit,
  };
}

interface DisplayScaleRule {
  minAbs: number;
  maxAbsExclusive: number;
  unit: string;
  exp: number; // divide SI value by 10^exp (i.e. shiftDecimalString(siVal, -exp))
}

const DISPLAY_SCALES_BY_BASE: Record<SiBaseUnit, DisplayScaleRule[]> = {
  "Ω": [
    { minAbs: 0, maxAbsExclusive: 1, unit: "mΩ", exp: -3 },
    { minAbs: 1, maxAbsExclusive: 1e3, unit: "Ω", exp: 0 },
    { minAbs: 1e3, maxAbsExclusive: 1e6, unit: "kΩ", exp: 3 },
    { minAbs: 1e6, maxAbsExclusive: 1e9, unit: "MΩ", exp: 6 },
    { minAbs: 1e9, maxAbsExclusive: Infinity, unit: "GΩ", exp: 9 },
  ],
  F: [
    { minAbs: 0, maxAbsExclusive: 1e-9, unit: "pF", exp: -12 },
    { minAbs: 1e-9, maxAbsExclusive: 1e-6, unit: "nF", exp: -9 },
    // Standard electronics convention: electrolytic caps up to 99,999 µF stay in µF (e.g. 1000 µF, 4700 µF)
    { minAbs: 1e-6, maxAbsExclusive: 0.1, unit: "µF", exp: -6 },
    { minAbs: 0.1, maxAbsExclusive: Infinity, unit: "F", exp: 0 },
  ],
  H: [
    { minAbs: 0, maxAbsExclusive: 1e-6, unit: "nH", exp: -9 },
    { minAbs: 1e-6, maxAbsExclusive: 1e-3, unit: "µH", exp: -6 },
    { minAbs: 1e-3, maxAbsExclusive: 1, unit: "mH", exp: -3 },
    { minAbs: 1, maxAbsExclusive: Infinity, unit: "H", exp: 0 },
  ],
  V: [
    { minAbs: 0, maxAbsExclusive: 1e-3, unit: "µV", exp: -6 },
    { minAbs: 1e-3, maxAbsExclusive: 1, unit: "mV", exp: -3 },
    { minAbs: 1, maxAbsExclusive: 1e3, unit: "V", exp: 0 },
    { minAbs: 1e3, maxAbsExclusive: Infinity, unit: "kV", exp: 3 },
  ],
  A: [
    { minAbs: 0, maxAbsExclusive: 1e-3, unit: "µA", exp: -6 },
    { minAbs: 1e-3, maxAbsExclusive: 1, unit: "mA", exp: -3 },
    { minAbs: 1, maxAbsExclusive: 1e3, unit: "A", exp: 0 },
    { minAbs: 1e3, maxAbsExclusive: Infinity, unit: "kA", exp: 3 },
  ],
  W: [
    { minAbs: 0, maxAbsExclusive: 1, unit: "mW", exp: -3 },
    { minAbs: 1, maxAbsExclusive: 1e3, unit: "W", exp: 0 },
    { minAbs: 1e3, maxAbsExclusive: Infinity, unit: "kW", exp: 3 },
  ],
  Hz: [
    { minAbs: 0, maxAbsExclusive: 1e3, unit: "Hz", exp: 0 },
    { minAbs: 1e3, maxAbsExclusive: 1e6, unit: "kHz", exp: 3 },
    { minAbs: 1e6, maxAbsExclusive: 1e9, unit: "MHz", exp: 6 },
    { minAbs: 1e9, maxAbsExclusive: Infinity, unit: "GHz", exp: 9 },
  ],
  B: [
    { minAbs: 0, maxAbsExclusive: 1e3, unit: "B", exp: 0 },
    { minAbs: 1e3, maxAbsExclusive: 1e6, unit: "KB", exp: 3 },
    { minAbs: 1e6, maxAbsExclusive: 1e9, unit: "MB", exp: 6 },
    { minAbs: 1e9, maxAbsExclusive: Infinity, unit: "GB", exp: 9 },
  ],
};

function roundReadableDecimal(numStr: string, maxDecimals = 4): string {
  if (!numStr.includes(".")) return numStr;
  const n = Number(numStr);
  if (!Number.isFinite(n)) return numStr;
  const fixed = n.toFixed(maxDecimals).replace(/\.?0+$/, "");
  return fixed === "-0" ? "0" : fixed;
}

/**
 * Converts any stored value+unit (SI or legacy) into a clean human-readable engineering pair.
 * Example: ("4700", "Ω") -> { value: "4.7", unit: "kΩ", formatted: "4.7 kΩ", siValue: "4700", siUnit: "Ω" }
 * Example: ("0.0000001", "F") -> { value: "100", unit: "nF", formatted: "100 nF", siValue: "0.0000001", siUnit: "F" }
 */
export function toHumanValueAndUnit(
  rawValue?: string | null,
  rawUnit?: string | null
): {
  value: string | null;
  unit: string | null;
  formatted: string;
  siValue: string | null;
  siUnit: string | null;
} {
  const si = toSiValueAndUnit(rawValue, rawUnit);
  if (!si.value) {
    return { value: null, unit: null, formatted: "", siValue: null, siUnit: null };
  }

  if (!si.unit) {
    return {
      value: si.value,
      unit: null,
      formatted: si.value,
      siValue: si.value,
      siUnit: null,
    };
  }

  const baseScale = UNIT_TO_SI_MAP[si.unit];
  if (!baseScale) {
    const formatted = `${si.value}${si.unit === "%" ? "%" : ` ${si.unit}`}`;
    return {
      value: si.value,
      unit: si.unit,
      formatted,
      siValue: si.value,
      siUnit: si.unit,
    };
  }

  const baseUnit = baseScale.baseUnit;
  const scales = DISPLAY_SCALES_BY_BASE[baseUnit];

  // Extract first number to pick appropriate display scale (works for both single numbers and ranges)
  const firstNumMatch = si.value.match(/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
  if (!firstNumMatch) {
    return {
      value: si.value,
      unit: baseUnit,
      formatted: `${si.value} ${baseUnit}`,
      siValue: si.value,
      siUnit: baseUnit,
    };
  }

  const absNum = Math.abs(Number(firstNumMatch[0]));
  if (absNum === 0) {
    return {
      value: "0",
      unit: baseUnit,
      formatted: `0 ${baseUnit}`,
      siValue: "0",
      siUnit: baseUnit,
    };
  }

  const rule =
    scales.find((r) => absNum >= r.minAbs && absNum < r.maxAbsExclusive) ||
    scales[scales.length - 1];

  const shifted = shiftMaybeRangeString(si.value, -rule.exp);
  const cleanVal = shifted.includes("-") || shifted.includes("~")
    ? shifted
    : roundReadableDecimal(shifted, 4);

  return {
    value: cleanVal,
    unit: rule.unit,
    formatted: `${cleanVal} ${rule.unit}`,
    siValue: si.value,
    siUnit: baseUnit,
  };
}

/**
 * Formats a component's stored value & unit cleanly for badges, cards, and tables.
 */
export function formatSiValue(rawValue?: string | null, rawUnit?: string | null): string {
  return toHumanValueAndUnit(rawValue, rawUnit).formatted;
}

/**
 * Infers whether a Directus category expects a scalar electrical measurement,
 * along with its target metric description and SI base unit.
 */
export function inferCategoryValueSpec(
  categoryName?: string | null,
  subcategoryName?: string | null
): {
  eligible: boolean;
  metric: string | null;
  siUnit: SiBaseUnit | null;
  defaultUnit: string | null;
} {
  const txt = `${categoryName || ""} ${subcategoryName || ""}`.toLowerCase();

  // Explicit exclusions first (active ICs, drivers, controllers, connectors, mechanical)
  if (
    /\b(mcu|microcontroller|op-amp|opamp|operational amplifier|comparator|transceiver|interface|driver|controller|fpga|cpld|memory|eeprom|flash|sram|sensor|connector|header|socket|plug|jack|terminal|switch|button|relay|motor|display|oled|lcd|tft|enclosure|heatsink|standoff|screw|cable|wire|wire-to-board|pcb|module|development board|adapter|antenna)\b/.test(
      txt
    ) &&
    !/\b(regulator|ldo)\b/.test(txt)
  ) {
    return { eligible: false, metric: null, siUnit: null, defaultUnit: null };
  }

  if (/\b(mosfet|bjt|transistor|igbt|jfet|triac|thyristor|scr)\b/.test(txt)) {
    return { eligible: false, metric: null, siUnit: null, defaultUnit: null };
  }

  if (/resistor|potentiometer|trimmer|rheostat|thermistor|ntc|ptc|varistor|résist/.test(txt)) {
    return { eligible: true, metric: "resistance", siUnit: "Ω", defaultUnit: "kΩ" };
  }
  if (/ferrite\s*bead/.test(txt)) {
    return { eligible: true, metric: "impedance @ 100MHz", siUnit: "Ω", defaultUnit: "Ω" };
  }
  if (/capacitor|condensat|mlcc|supercap/.test(txt)) {
    return { eligible: true, metric: "capacitance", siUnit: "F", defaultUnit: "nF" };
  }
  if (/inductor|choke|coil|bobine|inductance/.test(txt)) {
    return { eligible: true, metric: "inductance", siUnit: "H", defaultUnit: "µH" };
  }
  if (/crystal|resonator|oscillator|quartz/.test(txt)) {
    return { eligible: true, metric: "frequency", siUnit: "Hz", defaultUnit: "MHz" };
  }
  if (/zener/.test(txt)) {
    return { eligible: true, metric: "zener voltage", siUnit: "V", defaultUnit: "V" };
  }
  if (/regulator|ldo|voltage\s*reference|buck|boost/.test(txt)) {
    return { eligible: true, metric: "output voltage", siUnit: "V", defaultUnit: "V" };
  }
  if (/fuse|polyfuse/.test(txt)) {
    return { eligible: true, metric: "rated current", siUnit: "A", defaultUnit: "A" };
  }
  if (/\bleds?\b/.test(txt)) {
    return { eligible: true, metric: "forward voltage", siUnit: "V", defaultUnit: "V" };
  }

  return { eligible: false, metric: null, siUnit: null, defaultUnit: null };
}

/**
 * Parses a user search string (e.g. "10k", "4k7", "100nF", "0.1uF", "16MHz", "3.3V")
 * into SI filter conditions so Directus finds components stored in SI base units
 * (as well as legacy non-SI records if any remain).
 */
export function parseSearchQueryToSiFilters(
  query: string,
  explicitUnit?: string | null
): { siValue: string; siUnit: SiBaseUnit; humanValue: string; humanUnit: string } | null {
  const q = query.trim();
  if (!q) return null;

  // Must look like a standalone value+unit or value with explicitUnit (don't match part numbers like "STM32F4" or "C2040")
  const hasExplicitUnit = Boolean(explicitUnit && explicitUnit !== "__missing__");
  const looksLikeValueExpr =
    /^(\d+[RrKkMmUuµμNnPp]\d+)$/.test(q) ||
    /^([+-]?\d+(?:[.,]\d+)?)\s*([a-zA-ZµμΩω]+)$/.test(q) ||
    (hasExplicitUnit && /^[+-]?\d+(?:[.,]\d+)?$/.test(q));

  if (!looksLikeValueExpr) return null;

  const si = toSiValueAndUnit(q, explicitUnit || null);
  if (!si.value || !si.unit) return null;

  const scale = UNIT_TO_SI_MAP[si.unit];
  if (!scale) return null;

  const human = toHumanValueAndUnit(si.value, si.unit);
  return {
    siValue: si.value,
    siUnit: scale.baseUnit,
    humanValue: human.value || si.value,
    humanUnit: human.unit || scale.baseUnit,
  };
}

export interface DetectedValueCandidate {
  label: string;
  siValue: string;
  siUnit: SiBaseUnit;
  humanValue: string;
  humanUnit: string;
}

/**
 * Scans component title & description to detect likely scalar electrical values
 * so the user can apply them in a single click during manual entry.
 */
export function extractCandidateValuesFromText(
  name?: string | null,
  description?: string | null,
  hintSiUnit?: SiBaseUnit | null
): DetectedValueCandidate[] {
  const text = `${name || ""}\n${(description || "").slice(0, 1200)}`;
  if (!text.trim()) return [];

  const found: DetectedValueCandidate[] = [];
  const seenKeys = new Set<string>();

  const pushCandidate = (rawVal: string, rawUnit?: string | null) => {
    const si = toSiValueAndUnit(rawVal, rawUnit, hintSiUnit);
    if (!si.value || !si.unit) return;
    const scale = UNIT_TO_SI_MAP[si.unit];
    if (!scale) return;
    const key = `${si.value}|${scale.baseUnit}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    const human = toHumanValueAndUnit(si.value, scale.baseUnit);
    if (!human.value || !human.unit) return;
    found.push({
      label: human.formatted,
      siValue: si.value,
      siUnit: scale.baseUnit,
      humanValue: human.value,
      humanUnit: human.unit,
    });
  };

  // 1. Engineering inline notation in title/text (e.g. 4K7, 4R7, 100R, 2M2, 4u7, 10n)
  const inlineRegex = /(?:^|[\s(_/-])(\d+[RrKkMmUuµμNnPp]\d+)(?=$|[\s)_/,-])/g;
  let m: RegExpExecArray | null;
  while ((m = inlineRegex.exec(text)) !== null) {
    pushCandidate(m[1], null);
  }

  // 2. Explicit number + unit tokens (e.g. 10kΩ, 10Kohm, 100nF, 22pF, 4.7uH, 16MHz, 3.3V, 800mA, 100R)
  const unitTokenRegex =
    /(?:^|[\s(|:=-])(\d+(?:[.,]\d+)?)\s*(mΩ|kΩ|MΩ|GΩ|Ω|mohms?|kohms?|megohms?|ohms?|pF|nF|µF|μF|uF|mF|nH|µH|μH|uH|mH|kHz|MHz|GHz|Hz|mV|kV|V|µA|μA|uA|mA|A|mW|kW|W|[RrKk])\b/gi;
  while ((m = unitTokenRegex.exec(text)) !== null) {
    const num = m[1];
    const u = m[2];
    // Avoid matching package codes like "0402", "0603", "0805", "1206" followed by random letter, or "100V" voltage rating on a capacitor when hintSiUnit is F unless needed
    if ((u === "R" || u === "r" || u === "K" || u === "k") && num.length >= 4 && /^0[2468]/.test(num)) {
      continue;
    }
    pushCandidate(num, u);
  }

  // Prioritize candidates matching the category's expected SI base unit
  if (hintSiUnit) {
    const matching = found.filter((c) => c.siUnit === hintSiUnit);
    const others = found.filter((c) => c.siUnit !== hintSiUnit);
    return [...matching, ...others].slice(0, 6);
  }

  return found.slice(0, 6);
}
