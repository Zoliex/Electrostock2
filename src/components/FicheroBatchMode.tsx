import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import {
  BarcodeLabel,
  useFicheroPrinter,
  useBarcodeLabel,
  validate,
  FORMAT_LABELS,
  is2DFormat,
  PRINTHEAD_PX,
  DOTS_PER_MM,
  renderToBitmap,
} from "../lib/fichero-barcode";
import type {
  BarcodeFormat,
  BarcodeOptions,
  Density,
  PaperType,
  Rotation,
  TextPosition,
} from "../lib/fichero-barcode";
import {
  Loader2,
  Barcode as BarcodeIcon,
  Ruler,
  Palette,
  Eye,
  Printer as PrinterIcon,
  Bluetooth,
  Battery,
  Hash,
} from "lucide-react";
import { GradientPillButton } from "./ui/gradient-pill-button";
import { Input, Select } from "./ui/input";
import { Label, LabelInputContainer } from "./ui/label";
import { TechBadge } from "./ui/tech-badge";

// ─── Helpers ──────────────────────────────────────────────────────────────────

const ALL_FORMATS: BarcodeFormat[] = [
  "CODE128",
  "CODE39",
  "EAN13",
  "EAN8",
  "UPCA",
  "ITF14",
  "QR_CODE",
  "DATA_MATRIX",
];

function statusLabel(s: string): string {
  return (
    {
      disconnected: "Disconnected",
      connecting: "Connecting…",
      connected: "Connected",
      printing: "Printing…",
      error: "Error",
    }[s] ?? s
  );
}

function useLocalStorageState<T>(
  key: string,
  defaultValue: T
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [state, setState] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key);
      if (stored !== null) return JSON.parse(stored);
    } catch {
      /* ignore */
    }
    return defaultValue;
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      /* ignore */
    }
  }, [key, state]);

  return [state, setState];
}

interface FicheroBatchModeProps {
  barcodes: string[];
  headerComponent?: React.ReactNode;
  generateControls?: React.ReactNode;
}

function FicheroSinglePreview({
  value,
  baseOptions,
  scale,
  canvasStyle,
  containerWidth,
  containerHeight,
  labelColor,
}: any) {
  const options = useMemo(() => ({ ...baseOptions, value }), [baseOptions, value]);
  const { renderError, isRendering, canvasRef } = useBarcodeLabel(options);

  return (
    <div className="flex flex-col items-center">
      {/* Physical monochrome thermal label preview — MUST keep exact labelColor & multiply blend */}
      <div
        style={{
          background: labelColor,
          padding: 8,
          width: containerWidth + 16,
          height: containerHeight + 16,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
          borderRadius: "8px",
          boxShadow:
            "0 10px 25px -5px rgb(0 0 0 / 0.25), 0 4px 10px -4px rgb(0 0 0 / 0.15)",
        }}
      >
        {isRendering && (
          <div className="absolute">
            <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
          </div>
        )}
        <canvas
          ref={canvasRef as React.RefObject<HTMLCanvasElement>}
          style={{ display: "none" }}
        />
        <BarcodeLabel
          options={options}
          scale={scale}
          style={canvasStyle}
          onError={(err) => console.error("Preview error:", err)}
        />
      </div>
      <div className="mt-3">
        <TechBadge tone="cyan" mono>
          {value}
        </TechBadge>
      </div>
      {renderError && (
        <div className="mt-2 text-rose-500 text-xs">{renderError}</div>
      )}
    </div>
  );
}

export function FicheroBatchMode({
  barcodes,
  headerComponent,
  generateControls,
}: FicheroBatchModeProps) {
  // ── Barcode config state ──────────────────────────────────────────────────
  const [format, setFormat] = useLocalStorageState<BarcodeFormat>(
    "fichero_format",
    "CODE128"
  );
  const [labelH, setLabelH] = useLocalStorageState("fichero_labelH", 30);
  const [labelColor, setLabelColor] = useLocalStorageState(
    "fichero_labelColor",
    "#ffffff"
  );
  const [rotation, setRotation] = useLocalStorageState<Rotation>(
    "fichero_rotation",
    90
  );
  const [barHeight, setBarHeight] = useLocalStorageState(
    "fichero_barHeight",
    1.0
  );
  const [quietZone, setQuietZone] = useLocalStorageState(
    "fichero_quietZone",
    0.04
  );
  const [showText, setShowText] = useLocalStorageState(
    "fichero_showText",
    true
  );
  const [textPos, setTextPos] = useLocalStorageState<TextPosition>(
    "fichero_textPos",
    "bottom"
  );
  const [fontSize, setFontSize] = useLocalStorageState("fichero_fontSize", 14);
  const [inverted, setInverted] = useLocalStorageState(
    "fichero_inverted",
    false
  );
  const [errCorr] = useLocalStorageState<"L" | "M" | "Q" | "H">(
    "fichero_errCorr",
    "M"
  );
  const [offsetX, setOffsetX] = useLocalStorageState("fichero_offsetX", -3);
  const [offsetY, setOffsetY] = useLocalStorageState("fichero_offsetY", -8);
  const [previewRealRotation] = useLocalStorageState(
    "fichero_previewRealRotation",
    false
  );
  const [showOffsetPreview, setShowOffsetPreview] = useLocalStorageState(
    "fichero_showOffsetPreview",
    false
  );

  // ── Print state ───────────────────────────────────────────────────────────
  const [density, setDensity] = useLocalStorageState<Density>(
    "fichero_density",
    2
  );
  const [copies, setCopies] = useLocalStorageState("fichero_copies", 1);
  const [paperType, setPaperType] = useLocalStorageState<PaperType>(
    "fichero_paperType",
    "gap"
  );
  const [, setPrintLog] = useState<{ ts: string; msg: string; ok: boolean }[]>(
    []
  );
  const [printProgress, setPrintProgress] = useState(0);

  // ── Value handling ────────────────────────────────────────────────────────
  const previewValue = barcodes.length > 0 ? barcodes[0] : "EMPTY";

  const validation = useMemo(() => {
    if (!previewValue || previewValue === "EMPTY")
      return { valid: false, error: "No code generated" };
    return validate(previewValue, format);
  }, [previewValue, format]);

  const value = validation.normalized ?? previewValue;

  // ── Build options object for preview ──────────────────────────────────────
  const options: BarcodeOptions = useMemo(
    () => ({
      value,
      format,
      label: { heightMm: labelH },
      style: {
        barHeightRatio: barHeight,
        quietZoneRatio: quietZone,
        showText: is2DFormat(format) ? false : showText,
        textPosition: textPos,
        fontSize,
        inverted,
        offsetX,
        offsetY,
      },
      rotation: is2DFormat(format) ? 0 : rotation,
      twod: { qr: { errorCorrection: errCorr } },
    }),
    [
      value,
      format,
      labelH,
      barHeight,
      quietZone,
      showText,
      textPos,
      fontSize,
      inverted,
      rotation,
      errCorr,
      offsetX,
      offsetY,
    ]
  );

  const previewOptions: BarcodeOptions = useMemo(() => {
    if (showOffsetPreview) return options;
    return {
      ...options,
      style: { ...options.style, offsetX: 0, offsetY: 0 },
    };
  }, [options, showOffsetPreview]);

  // ── Hooks ─────────────────────────────────────────────────────────────────
  const {
    status,
    info,
    error: bleError,
    connect,
    disconnect,
    print,
  } = useFicheroPrinter();
  const { bitmap, renderError } = useBarcodeLabel(options);

  const scanInfo = useMemo(() => {
    if (!bitmap || !validation.valid) return null;
    const barcodeLength =
      options.rotation === 90 || options.rotation === 270
        ? bitmap.rows
        : PRINTHEAD_PX;
    const minPx = barcodeLength / 200;
    return { ok: minPx >= 2, minPx };
  }, [bitmap, validation.valid, options.rotation]);

  const labelHeightPx = Math.round(labelH * DOTS_PER_MM);
  const isConnected = status === "connected" || status === "printing";

  const handleFormatChange = useCallback(
    (f: BarcodeFormat) => {
      setFormat(f);
      if (is2DFormat(f)) setRotation(0);
      else setRotation(90);
    },
    [setFormat, setRotation]
  );

  // ── Batch Print All Barcodes ──────────────────────────────────────────────
  const handlePrintAll = useCallback(async () => {
    if (!isConnected || barcodes.length === 0) return;
    const ts = new Date().toLocaleTimeString();
    setPrintProgress(0);
    try {
      for (let i = 0; i < barcodes.length; i++) {
        const val = barcodes[i];
        const valRes = validate(val, format);
        const finalVal = valRes.normalized ?? val;

        const currentOptions: BarcodeOptions = { ...options, value: finalVal };
        const currentBitmap = await renderToBitmap(currentOptions);

        await print(currentBitmap, { density, copies, paperType });
        setPrintProgress(i + 1);
      }
      setPrintLog((l) => [
        { ts, msg: `${barcodes.length} labels sent`, ok: true },
        ...l.slice(0, 9),
      ]);
      setTimeout(() => setPrintProgress(0), 1000);
    } catch (e) {
      setPrintLog((l) => [
        {
          ts,
          msg: `Error: ${e instanceof Error ? e.message : String(e)}`,
          ok: false,
        },
        ...l.slice(0, 9),
      ]);
      setPrintProgress(0);
    }
  }, [
    options,
    barcodes,
    print,
    isConnected,
    density,
    copies,
    paperType,
    format,
  ]);

  // ── Computed display values (depend on autoScale) ──────────────────────────
  const isUpright =
    !previewRealRotation &&
    !is2DFormat(format) &&
    (rotation === 90 || rotation === 270);

  // ── Auto-fit scale based on container width ───────────────────────────────
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [autoScale, setAutoScale] = useState(2);

  useEffect(() => {
    const container = previewContainerRef.current;
    if (!container) return;
    const updateScale = () => {
      const availableWidth = container.clientWidth - 32;
      const isMobile = window.innerWidth < 1024;
      const availableHeight = isMobile
        ? window.innerHeight * 0.5
        : window.innerHeight - 250;

      const naturalWidth = isUpright ? labelHeightPx : PRINTHEAD_PX;
      const naturalHeight = isUpright ? PRINTHEAD_PX : labelHeightPx;

      const perRow = Math.max(1, Math.floor(availableWidth / naturalWidth));
      const sWidth = availableWidth / (naturalWidth * perRow);
      const sHeight = availableHeight / naturalHeight;

      const s = Math.min(sWidth, sHeight);
      setAutoScale(Math.min(Math.max(1, s), 6));
    };
    updateScale();
    const obs = new ResizeObserver(updateScale);
    obs.observe(container);
    window.addEventListener("resize", updateScale);
    return () => {
      obs.disconnect();
      window.removeEventListener("resize", updateScale);
    };
  }, [isUpright, labelHeightPx, barcodes.length]);

  const displayScale = autoScale;

  const rawWidth = PRINTHEAD_PX * displayScale;
  const rawHeight = labelHeightPx * displayScale;
  const containerWidth = isUpright ? rawHeight : rawWidth;
  const containerHeight = isUpright ? rawWidth : rawHeight;

  const canvasStyle: React.CSSProperties = {
    mixBlendMode: "multiply",
    ...(isUpright
      ? {
          transform: rotation === 90 ? "rotate(-90deg)" : "rotate(90deg)",
          transformOrigin: "center center",
        }
      : {}),
  };

  return (
    <React.Fragment>
      {/* ─────────── LEFT : configuration ─────────── */}
      <aside className="w-full lg:w-80 border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-white/10 bg-white/85 dark:bg-[#090e1c]/90 backdrop-blur-xl p-6 overflow-visible lg:overflow-y-auto shrink-0 no-print">
        {headerComponent}

        <div className="space-y-6">
          {generateControls}

          {/* Format */}
          <div className="space-y-4 pt-5 border-t border-slate-200/80 dark:border-white/10">
            <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
              <BarcodeIcon className="w-4 h-4 text-cyan-500" />
              <span>Barcode Format</span>
            </h3>
            <LabelInputContainer>
              <Label htmlFor="format-select">Symbology</Label>
              <Select
                id="format-select"
                mono
                value={format}
                onChange={(e) =>
                  handleFormatChange(e.target.value as BarcodeFormat)
                }
              >
                {ALL_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {FORMAT_LABELS[f]}
                  </option>
                ))}
              </Select>
            </LabelInputContainer>
          </div>

          {/* Label dimensions */}
          <div className="space-y-4 pt-5 border-t border-slate-200/80 dark:border-white/10">
            <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
              <Ruler className="w-4 h-4 text-cyan-500" />
              <span>Label Geometry</span>
            </h3>

            <LabelInputContainer>
              <Label htmlFor="label-preset">Standard Format</Label>
              <Select
                id="label-preset"
                mono
                value={[30, 40, 50].includes(labelH) ? `14x${labelH}` : "custom"}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val !== "custom") setLabelH(Number(val.split("x")[1]));
                }}
              >
                <option value="14x30">14 × 30 mm</option>
                <option value="14x40">14 × 40 mm</option>
                <option value="14x50">14 × 50 mm</option>
                <option value="custom">Custom…</option>
              </Select>
            </LabelInputContainer>

            <div className="space-y-2">
              <Label htmlFor="label-height" className="flex justify-between">
                <span>Paper Height</span>
                <span className="font-mono text-cyan-600 dark:text-cyan-300">
                  {labelH} mm
                </span>
              </Label>
              <input
                id="label-height"
                type="range"
                min={10}
                max={80}
                step={1}
                value={labelH}
                onChange={(e) => setLabelH(Number(e.target.value))}
                className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
              />
            </div>

            <div className="space-y-2">
              <Label>Paper Color</Label>
              <div className="flex gap-2.5 pt-1">
                {[
                  { name: "White", hex: "#ffffff" },
                  { name: "Yellow", hex: "#fef08a" },
                  { name: "Pink", hex: "#fbcfe8" },
                  { name: "Blue", hex: "#bfdbfe" },
                ].map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    title={c.name}
                    onClick={() => setLabelColor(c.hex)}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      background: c.hex,
                      border:
                        labelColor === c.hex
                          ? "2px solid #0ea5e9"
                          : "1px solid #cbd5e1",
                      cursor: "pointer",
                      outline: "none",
                    }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Style */}
          <div className="space-y-4 pt-5 border-t border-slate-200/80 dark:border-white/10">
            <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
              <Palette className="w-4 h-4 text-cyan-500" />
              <span>Printhead Alignment & Text</span>
            </h3>

            {!is2DFormat(format) && (
              <>
                <LabelInputContainer>
                  <Label htmlFor="rotation">Rotation</Label>
                  <Select
                    id="rotation"
                    mono
                    value={rotation}
                    onChange={(e) =>
                      setRotation(Number(e.target.value) as Rotation)
                    }
                  >
                    <option value={0}>0° (vertical)</option>
                    <option value={90}>90° (horizontal)</option>
                    <option value={180}>180° (inverted)</option>
                    <option value={270}>270° (inverted)</option>
                  </Select>
                </LabelInputContainer>

                <div className="space-y-2">
                  <Label htmlFor="bar-height" className="flex justify-between">
                    <span>Bar Height</span>
                    <span className="font-mono text-cyan-600 dark:text-cyan-300">
                      {Math.round(barHeight * 100)}%
                    </span>
                  </Label>
                  <input
                    id="bar-height"
                    type="range"
                    min={0.2}
                    max={1.0}
                    step={0.05}
                    value={barHeight}
                    onChange={(e) => setBarHeight(Number(e.target.value))}
                    className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                  />
                </div>
              </>
            )}

            <div className="space-y-2">
              <Label htmlFor="quiet-zone" className="flex justify-between">
                <span>Quiet Zone</span>
                <span className="font-mono text-cyan-600 dark:text-cyan-300">
                  {Math.round(quietZone * 100)}%
                </span>
              </Label>
              <input
                id="quiet-zone"
                type="range"
                min={0}
                max={0.15}
                step={0.01}
                value={quietZone}
                onChange={(e) => setQuietZone(Number(e.target.value))}
                className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <LabelInputContainer>
                <Label htmlFor="offset-x" className="flex justify-between">
                  <span>Offset X</span>
                  <span className="font-mono text-slate-400">{offsetX}px</span>
                </Label>
                <Input
                  id="offset-x"
                  type="number"
                  mono
                  value={offsetX}
                  onChange={(e) => setOffsetX(Number(e.target.value))}
                  className="h-9 px-2.5"
                />
              </LabelInputContainer>

              <LabelInputContainer>
                <Label htmlFor="offset-y" className="flex justify-between">
                  <span>Offset Y</span>
                  <span className="font-mono text-slate-400">{offsetY}px</span>
                </Label>
                <Input
                  id="offset-y"
                  type="number"
                  mono
                  value={offsetY}
                  onChange={(e) => setOffsetY(Number(e.target.value))}
                  className="h-9 px-2.5"
                />
              </LabelInputContainer>
            </div>

            <label
              htmlFor="showOffsetPreview"
              className="flex items-center gap-3 pt-1 cursor-pointer select-none"
            >
              <input
                type="checkbox"
                id="showOffsetPreview"
                checked={showOffsetPreview}
                onChange={(e) => setShowOffsetPreview(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-cyan-500 focus:ring-cyan-400 accent-cyan-500 cursor-pointer"
              />
              <span className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                Offset Preview
              </span>
            </label>

            <label
              htmlFor="inverted"
              className="flex items-center gap-3 cursor-pointer select-none"
            >
              <input
                type="checkbox"
                id="inverted"
                checked={inverted}
                onChange={(e) => setInverted(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-cyan-500 focus:ring-cyan-400 accent-cyan-500 cursor-pointer"
              />
              <span className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                Inverted Colors
              </span>
            </label>

            {!is2DFormat(format) && (
              <>
                <label
                  htmlFor="showText"
                  className="flex items-center gap-3 pt-2 border-t border-slate-200/70 dark:border-white/8 cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    id="showText"
                    checked={showText}
                    onChange={(e) => setShowText(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-cyan-500 focus:ring-cyan-400 accent-cyan-500 cursor-pointer"
                  />
                  <span className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                    Readable Text
                  </span>
                </label>

                {showText && (
                  <div className="grid grid-cols-2 gap-3">
                    <LabelInputContainer>
                      <Label htmlFor="text-pos">Position</Label>
                      <Select
                        id="text-pos"
                        value={textPos}
                        onChange={(e) =>
                          setTextPos(e.target.value as TextPosition)
                        }
                        className="h-9 px-2.5"
                      >
                        <option value="top">Top</option>
                        <option value="bottom">Bottom</option>
                      </Select>
                    </LabelInputContainer>

                    <div className="space-y-2">
                      <Label htmlFor="font-size" className="flex justify-between">
                        <span>Size</span>
                        <span className="font-mono text-cyan-600 dark:text-cyan-300">
                          {fontSize}
                        </span>
                      </Label>
                      <input
                        id="font-size"
                        type="range"
                        min={5}
                        max={14}
                        step={1}
                        value={fontSize}
                        onChange={(e) => setFontSize(Number(e.target.value))}
                        className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500 mt-2"
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </aside>

      {/* ─────────── CENTER : preview ─────────── */}
      <section className="flex-1 min-w-0 p-4 lg:p-8 overflow-auto flex flex-col items-center order-1 lg:order-2 min-h-[300px]">
        <div
          ref={previewContainerRef}
          className="w-full max-w-4xl flex flex-col items-center"
        >
          <div className="flex items-center justify-between mb-8 w-full">
            <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <Eye className="w-4 h-4 text-cyan-500" />
              <span>
                Thermal Preview ({barcodes.length} label
                {barcodes.length > 1 ? "s" : ""})
              </span>
            </h3>
            <TechBadge tone="slate" mono>
              14 × {labelH} mm
            </TechBadge>
          </div>

          <div className="flex flex-wrap gap-6 justify-center">
            {barcodes.map((val, idx) => (
              <FicheroSinglePreview
                key={`${val}-${idx}`}
                value={val}
                baseOptions={previewOptions}
                scale={displayScale}
                canvasStyle={canvasStyle}
                containerWidth={containerWidth}
                containerHeight={containerHeight}
                labelColor={labelColor}
              />
            ))}
          </div>

          {renderError && (
            <div className="mt-4 bg-rose-500/10 text-rose-600 dark:text-rose-300 border border-rose-500/30 px-4 py-3 rounded-xl text-xs sm:text-sm max-w-sm text-center">
              ⚠ {renderError}
            </div>
          )}

          {scanInfo && !scanInfo.ok && (
            <div className="mt-4 bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-4 py-3 rounded-xl text-xs sm:text-sm max-w-sm text-center font-mono">
              ⚠ Module too small ({scanInfo.minPx.toFixed(1)}px). Increase bar width.
            </div>
          )}
        </div>
      </section>

      {/* ─────────── RIGHT : printer ─────────── */}
      <aside className="w-full lg:w-80 border-t lg:border-t-0 lg:border-l border-slate-200/80 dark:border-white/10 bg-white/85 dark:bg-[#090e1c]/90 backdrop-blur-xl p-6 overflow-visible lg:overflow-y-auto shrink-0 no-print flex flex-col order-3">
        <div className="mb-6 border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-[#0c1222]/85 p-4 rounded-2xl">
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <PrinterIcon className="w-4 h-4 text-cyan-500" />
              <span>BLE Thermal Printer</span>
            </span>
            <TechBadge
              tone={
                status === "connected" || status === "printing"
                  ? "emerald"
                  : status === "error"
                  ? "red"
                  : "slate"
              }
              dot
              pulseDot={status === "connected" || status === "printing"}
            >
              {statusLabel(status)}
            </TechBadge>
          </div>

          {bleError && (
            <div className="text-rose-600 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 p-3 rounded-xl mb-4 text-xs">
              {bleError}
            </div>
          )}

          {!isConnected ? (
            <GradientPillButton
              variant="primary"
              size="md"
              className="w-full"
              onClick={connect}
              disabled={status === "connecting"}
            >
              {status === "connecting" ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Bluetooth className="w-4 h-4" />
              )}
              <span>{status === "connecting" ? "Pairing..." : "Connect BLE"}</span>
            </GradientPillButton>
          ) : (
            <div className="space-y-3">
              {info && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-white/10 p-2.5 rounded-xl flex items-center justify-between">
                    <span className="text-[11px] text-slate-500 font-semibold">
                      Battery
                    </span>
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-mono font-bold text-slate-800 dark:text-slate-100">
                        {info.battery ?? "?"}%
                      </span>
                      <Battery
                        className={`w-3.5 h-3.5 ${
                          info.battery !== undefined && info.battery < 20
                            ? "text-rose-500"
                            : "text-emerald-500"
                        }`}
                      />
                    </div>
                  </div>
                  <div className="bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-white/10 p-2.5 rounded-xl flex items-center justify-between">
                    <span className="text-[11px] text-slate-500 font-semibold">
                      FW
                    </span>
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-mono font-bold text-slate-800 dark:text-slate-100 truncate max-w-[54px]">
                        {info.firmware ?? "?"}
                      </span>
                      <Hash className="w-3.5 h-3.5 text-slate-400" />
                    </div>
                  </div>
                </div>
              )}

              <GradientPillButton
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={disconnect}
              >
                Disconnect Bluetooth
              </GradientPillButton>
            </div>
          )}
        </div>

        <div className="mb-6 space-y-4">
          <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
            Print Output Parameters
          </h3>

          <LabelInputContainer>
            <Label htmlFor="density-sel">Heat Density</Label>
            <Select
              id="density-sel"
              mono
              value={density}
              onChange={(e) => setDensity(Number(e.target.value) as Density)}
            >
              <option value={0}>0 — Light</option>
              <option value={1}>1 — Normal</option>
              <option value={2}>2 — Thick ★</option>
              <option value={3}>3 — Ultra-thick</option>
            </Select>
          </LabelInputContainer>

          <LabelInputContainer>
            <Label htmlFor="copies-inp">Copies per code</Label>
            <Input
              id="copies-inp"
              type="number"
              mono
              min={1}
              max={20}
              value={copies}
              onChange={(e) => setCopies(Math.max(1, Number(e.target.value)))}
            />
          </LabelInputContainer>

          <LabelInputContainer>
            <Label htmlFor="paper-type">Paper Type</Label>
            <Select
              id="paper-type"
              value={paperType}
              onChange={(e) => setPaperType(e.target.value as PaperType)}
            >
              <option value="gap">Gap (separated) ★</option>
              <option value="continuous">Continuous</option>
            </Select>
          </LabelInputContainer>
        </div>

        <div className="mt-auto pt-5 border-t border-slate-200/80 dark:border-white/10">
          <GradientPillButton
            variant="emerald"
            size="lg"
            className="w-full"
            onClick={handlePrintAll}
            disabled={
              !isConnected ||
              barcodes.length === 0 ||
              !validation.valid ||
              status === "printing"
            }
          >
            {status === "printing" ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  Printing{" "}
                  {barcodes.length > 1
                    ? `(${printProgress}/${barcodes.length})`
                    : "in progress..."}
                </span>
              </>
            ) : (
              <>
                <PrinterIcon className="w-4 h-4" />
                <span>Print ({barcodes.length})</span>
              </>
            )}
          </GradientPillButton>

          {!isConnected && (
            <p className="text-xs text-center text-slate-500 dark:text-slate-400 mt-3">
              Connect the BLE printer above to start printing.
            </p>
          )}
        </div>
      </aside>
    </React.Fragment>
  );
}
