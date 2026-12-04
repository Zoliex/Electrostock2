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
