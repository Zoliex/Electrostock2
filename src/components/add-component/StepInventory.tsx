import React, { useState, useEffect } from "react";
import {
  Package,
  Barcode,
  RefreshCw,
  Camera,
  X,
  Zap,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Edit3,
  AlertCircle,
  Smartphone,
  Wifi,
} from "lucide-react";
import BarcodeGenerator from "react-barcode";
import { toast } from "sonner";
import { Box, ComponentPackage, ComponentType } from "../../lib/directus";
import {
  ComponentFormData,
  ProceduralState,
  StepValidationErrors,
  generateRandomBarcode,
} from "./types";
import {
  NetworkAddressInfo,
  generateSessionId,
  generateQrDataUrl,
  playScanFeedbackSound,
  buildWsUrl,
} from "../../lib/scannerSocket";
import { parseLcscBagScan } from "../../lib/lcsc";
import { CardSpotlight } from "../ui/card-spotlight";
import { BackgroundGradient } from "../ui/background-gradient";
import { Input, Select } from "../ui/input";
import { Label, LabelInputContainer } from "../ui/label";
import { GradientPillButton } from "../ui/gradient-pill-button";
import { TechBadge } from "../ui/tech-badge";

interface StepInventoryProps {
  formData: ComponentFormData;
  onInputChange: (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => void;
  onAdjustQuantity: (delta: number) => void;
  locations: Box[];
  categories: ComponentType[];
  packages: ComponentPackage[];
  isLoadingOptions: boolean;
  barcodes: string[];
  setBarcodes: React.Dispatch<React.SetStateAction<string[]>>;
  barcodeInput: string;
  setBarcodeInput: (val: string) => void;
  handleBarcodeKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  removeBarcode: (code: string) => void;
  onOpenScanner: () => void;
  procedural: ProceduralState;
  tags: string[];
  mainImage: File | null;
  existingMainImage: string | null;
  datasheet: File | null;
  existingDatasheet: string | null;
  linkedDatasheetUrl: string;
  additionalImagesCount: number;
  additionalFilesCount: number;
  onJumpToStep: (step: number) => void;
  errors: StepValidationErrors;
}

export const StepInventory: React.FC<StepInventoryProps> = ({
  formData,
  onInputChange,
  onAdjustQuantity,
  locations,
  categories,
  packages,
  isLoadingOptions,
  barcodes,
  setBarcodes,
  barcodeInput,
  setBarcodeInput,
  handleBarcodeKeyDown,
  removeBarcode,
  onOpenScanner,
  procedural,
  tags,
  mainImage,
  existingMainImage,
  datasheet,
  existingDatasheet,
  linkedDatasheetUrl,
  additionalImagesCount,
  additionalFilesCount,
  onJumpToStep,
  errors,
}) => {
  const {
    isResistor,
    isInductor,
    isTransistor,
    isCapacitor,
    isBatchMode,
    batchItems,
  } = procedural;
  const isProcedural = isResistor || isInductor || isTransistor || isCapacitor;

  const [showRemotePhone, setShowRemotePhone] = useState(false);
  const [phoneCount, setPhoneCount] = useState(0);
  const [networkAddresses, setNetworkAddresses] = useState<NetworkAddressInfo[]>(
    []
  );
  const [selectedHostOrigin, setSelectedHostOrigin] = useState<string>(
    () => window.location.origin
  );
  const [sessionId] = useState<string>(() => {
    try {
      const existing = localStorage.getItem("electrostock_scanner_session_id");
      if (existing && existing.length >= 4) return existing;
      const created = generateSessionId();
      localStorage.setItem("electrostock_scanner_session_id", created);
      return created;
    } catch {
      return generateSessionId();
    }
  });

  useEffect(() => {
    if (!showRemotePhone) return;
    fetch("/api/network-info")
      .then((r) => r.json())
      .then((data) => {
        if (data && Array.isArray(data.addresses)) {
          setNetworkAddresses(data.addresses);
          const isLocalhost =
            window.location.hostname === "localhost" ||
            window.location.hostname === "127.0.0.1";
          if (isLocalhost && data.addresses.length > 0) {
            const portPart = window.location.port
              ? `:${window.location.port}`
              : `:${data.port || 3000}`;
            setSelectedHostOrigin(
              `${window.location.protocol}//${data.addresses[0].ip}${portPart}`
            );
          }
        }
      })
      .catch(() => {});

    const ws = new WebSocket(buildWsUrl(sessionId, "pc"));
    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: "sync_state",
          mode: "single_component",
          items: [],
          activeRowId: null,
        })
      );
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.type === "presence" || msg.type === "init_state") {
          if (typeof msg.phoneCount === "number") setPhoneCount(msg.phoneCount);
        } else if (msg.type === "remote_scan" && msg.rawCode) {
          playScanFeedbackSound("success");
          const parsed = parseLcscBagScan(msg.rawCode);
          const code = parsed.internalBagBarcode || parsed.rawNormalized;
          if (code) {
            setBarcodes((prev) => (prev.includes(code) ? prev : [...prev, code]));
            toast.success(`Code reçu du téléphone : ${code}`);
          }
        }
      } catch {
        // Ignore malformed WS message
      }
    };
    return () => {
      ws.close();
    };
  }, [showRemotePhone, sessionId, setBarcodes]);

  const selectedCategory = categories.find(
    (c) => String(c.id) === String(formData.category)
  );
  const selectedPackage = packages.find(
    (p) => String(p.id) === String(formData.pkg)
  );
  const selectedLocation = locations.find(
    (l) => String(l.id) === String(formData.storageLocation)
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Left 2 Columns: Storage, Quantity, Pricing & Barcodes */}
      <div className="lg:col-span-2 space-y-6">
        <CardSpotlight className="p-5 sm:p-8 space-y-6">
          <div className="flex items-center gap-3 border-b border-slate-200/70 dark:border-white/10 pb-5">
            <div className="flex size-10 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/25 text-cyan-500">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Inventory & Storage Location
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Assign physical storage box, stock count, unit cost, and bag barcodes
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {/* Storage Location */}
            <LabelInputContainer>
              <Label htmlFor="component-location-select">
                Storage Box <span className="text-rose-500">*</span>
              </Label>
              <Select
                id="component-location-select"
                name="storageLocation"
                hasError={Boolean(errors.storageLocation)}
                value={formData.storageLocation}
                onChange={onInputChange}
                disabled={isLoadingOptions}
              >
                <option value="" disabled>
                  {isLoadingOptions ? "Loading..." : "Select a storage box..."}
                </option>
                {!isLoadingOptions &&
                  locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} ({loc.unique_id})
                    </option>
                  ))}
              </Select>
              {errors.storageLocation && (
                <p className="text-xs text-rose-500 flex items-center gap-1 font-medium mt-0.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  {errors.storageLocation}
                </p>
              )}
            </LabelInputContainer>

            {/* Packet Reference */}
            <LabelInputContainer>
              <Label htmlFor="component-packet-ref">
                Packet Reference (LCSC C-Code / MPN)
              </Label>
              <Input
                id="component-packet-ref"
                name="packetReference"
                mono
                value={formData.packetReference}
                onChange={onInputChange}
                placeholder="e.g. C11368 or MPN"
              />
            </LabelInputContainer>

            {/* Quantity & Unit Price */}
            {!isBatchMode ? (
              <>
                <LabelInputContainer>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor="component-quantity-input">
                      Quantity Available
                    </Label>
                    <div className="flex items-center gap-1">
                      {[1, 5, 10, 50, 100].map((inc) => (
                        <button
                          key={inc}
                          type="button"
                          onClick={() => onAdjustQuantity(inc)}
                          className="px-2 py-0.5 rounded-full border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 hover:border-cyan-400/50 hover:text-cyan-400 text-[10px] font-mono font-bold transition-colors cursor-pointer"
                        >
                          +{inc}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Input
                    id="component-quantity-input"
                    name="quantity"
                    type="number"
                    min="0"
                    mono
                    hasError={Boolean(errors.quantity)}
                    value={formData.quantity}
                    onChange={onInputChange}
                    className="font-bold text-base"
                    placeholder="0"
                  />
                  {errors.quantity && (
                    <p className="text-xs text-rose-500 flex items-center gap-1 font-medium">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      {errors.quantity}
                    </p>
                  )}
                </LabelInputContainer>

                <LabelInputContainer>
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="component-price-input">
                      Unit Price (€){" "}
                      <span className="text-xs font-normal text-slate-400">
                        (optional)
                      </span>
                    </Label>
                    {formData.price &&
                      !isNaN(Number(formData.price)) &&
                      Number(formData.price) > 0 && (
                        <TechBadge tone="emerald" mono>
                          Total: €
                          {(
                            Number(formData.price) *
                            (Number(formData.quantity) || 0)
                          ).toFixed(2)}
                        </TechBadge>
                      )}
                  </div>
                  <Input
                    id="component-price-input"
                    name="price"
                    type="number"
                    step="any"
                    min="0"
                    mono
                    value={formData.price ?? ""}
                    onChange={onInputChange}
                    className="font-bold text-base"
                    placeholder="0.0000"
                  />
                </LabelInputContainer>
              </>
            ) : (
              <div className="sm:col-span-2 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-between">
                <div className="text-xs text-amber-700 dark:text-amber-300">
                  <strong>Batch Entry Mode Active:</strong>{" "}
                  <span className="font-mono">
                    {batchItems.filter((i) => i.value.trim()).length}
                  </span>{" "}
                  component variant(s) will be created with individual quantities.
                </div>
                <button
                  type="button"
                  onClick={() => onJumpToStep(1)}
                  className="text-xs font-bold text-amber-500 hover:underline cursor-pointer shrink-0 ml-2"
                >
                  Edit Batch
                </button>
              </div>
            )}
          </div>

          {/* Bag Barcodes / SKUs */}
          <div className="pt-5 border-t border-slate-200/70 dark:border-white/10 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>Internal Bag Barcode / SKU (e.g. X130138209)</Label>

              <div className="flex items-center gap-2">
                <GradientPillButton
                  variant="secondary"
                  size="xs"
                  onClick={onOpenScanner}
                >
                  <Camera className="w-3.5 h-3.5 text-cyan-500" />
                  <span>Camera</span>
                </GradientPillButton>

                <GradientPillButton
                  variant={showRemotePhone ? "emerald" : "secondary"}
                  size="xs"
                  onClick={() => setShowRemotePhone((v) => !v)}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>
                    {phoneCount > 0
                      ? `Phone Linked (${phoneCount})`
                      : "Phone Scanner (WS)"}
                  </span>
                </GradientPillButton>
              </div>
            </div>

            {showRemotePhone && (
              <div className="p-4 rounded-2xl bg-[#070b15] text-white border border-cyan-500/25 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <TechBadge tone="emerald" mono>
                      <Wifi className="w-3 h-3" />
                      <span>WS : {sessionId}</span>
                    </TechBadge>
                    {phoneCount > 0 && (
                      <span className="text-xs font-bold text-emerald-400">
                        • {phoneCount} phone connected
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-300">
                    Scan this QR code with your phone to turn its camera into a wireless barcode gun for this PC.
                  </p>
                  <select
                    value={selectedHostOrigin}
                    onChange={(e) => setSelectedHostOrigin(e.target.value)}
                    className="h-8 px-2.5 rounded-full bg-slate-900 border border-white/15 text-xs font-mono text-white"
                  >
                    <option value={window.location.origin}>
                      {window.location.origin}
                    </option>
                    {networkAddresses.map((addr) => {
                      const portPart = window.location.port
                        ? `:${window.location.port}`
                        : ":3000";
                      const url = `${window.location.protocol}//${addr.ip}${portPart}`;
                      return (
                        <option key={addr.ip} value={url}>
                          {url} ({addr.name})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className="p-2 bg-white rounded-xl shrink-0">
                  <img
                    src={generateQrDataUrl(
                      `${selectedHostOrigin}/remote-scan?session=${sessionId}`
                    )}
                    alt="QR Code Remote Scanner"
                    className="w-24 h-24 object-contain"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 p-2.5 border border-slate-200/90 dark:border-white/12 rounded-xl bg-white dark:bg-[#0b1120] focus-within:border-cyan-500 dark:focus-within:border-cyan-400 focus-within:ring-2 focus-within:ring-cyan-500/20 transition-all">
              {barcodes.map((code) => (
                <TechBadge key={code} tone="cyan" mono size="sm">
                  <span>{code}</span>
                  <button
                    type="button"
                    onClick={() => removeBarcode(code)}
                    className="ml-0.5 hover:text-rose-400 rounded-full p-0.5 transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </TechBadge>
              ))}
              <div className="relative flex-1 min-w-[200px] flex items-center">
                <Barcode className="w-4 h-4 text-slate-400 ml-1.5 shrink-0" />
                <input
                  className="w-full bg-transparent border-none focus:ring-0 text-sm h-8 pl-2.5 pr-16 outline-none font-mono text-slate-900 dark:text-white placeholder:font-sans placeholder:text-slate-400"
                  placeholder="Scan bag barcode or type SKU + Enter..."
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  onKeyDown={handleBarcodeKeyDown}
                />
                <div className="absolute right-1 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const newCode = generateRandomBarcode();
                      if (!barcodes.includes(newCode)) {
                        setBarcodes([...barcodes, newCode]);
                        toast.success(`Generated barcode: ${newCode}`);
                      }
                    }}
                    className="p-1.5 text-slate-400 hover:text-cyan-400 transition-colors cursor-pointer"
                    title="Generate Random Barcode"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onOpenScanner}
                    className="p-1.5 text-slate-400 hover:text-cyan-400 transition-colors cursor-pointer"
                    title="Scan with Camera"
                  >
                    <Camera className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50/80 dark:bg-[#080d1a]/80 p-5 flex flex-col items-center justify-center gap-4 border border-slate-200/80 dark:border-white/8 min-h-[140px]">
              {barcodes.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                  {barcodes.map((code) => (
                    <div
                      key={code}
                      className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-white/12 shadow-sm flex flex-col items-center justify-center gap-2 relative"
                    >
                      <div className="flex justify-between items-start w-full">
                        <div className="flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5 text-amber-500" />
                          <span className="text-[8px] font-mono font-black uppercase tracking-widest text-slate-400">
                            ElectroStock
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeBarcode(code)}
                          className="text-slate-400 hover:text-rose-500 transition-colors cursor-pointer"
                          title="Remove Barcode"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="w-full flex flex-col items-center justify-center bg-white rounded-lg p-2.5 border border-slate-200">
                        <BarcodeGenerator
                          value={code}
                          height={36}
                          displayValue={false}
                          background="transparent"
                          width={1.4}
                          margin={0}
                        />
                        <div className="text-center text-[10px] font-mono mt-1.5 tracking-[0.2em] font-bold text-slate-900">
                          {code}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1.5 py-2 text-center">
                  <Barcode className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                  <p className="text-xs text-slate-400 font-medium">
                    No bag barcodes scanned yet (optional)
                  </p>
                </div>
              )}
            </div>
          </div>
        </CardSpotlight>
      </div>

      {/* Right Column: Sticky Component Summary wrapped in Aceternity BackgroundGradient */}
      <div>
        <div className="sticky top-20">
          <BackgroundGradient className="p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-white/10 pb-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                Component Summary
              </h3>
              <TechBadge tone="emerald" mono>
                READY
              </TechBadge>
            </div>

            {/* Step 1 Summary */}
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                <span>Identification</span>
                <button
                  type="button"
                  onClick={() => onJumpToStep(1)}
                  className="text-cyan-500 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Edit3 className="w-3 h-3" /> Edit
                </button>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#080d1a] border border-slate-200/70 dark:border-white/8 space-y-1.5">
                <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                  {formData.name || "Unnamed Component"}
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Category:</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200 text-right">
                    {selectedCategory
                      ? `${selectedCategory.name}${
                          selectedCategory.subcategory
                            ? ` › ${selectedCategory.subcategory}`
                            : ""
                        }`
                      : "Not selected"}
                  </span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Package:</span>
                  <span className="font-mono font-bold text-cyan-600 dark:text-cyan-300">
                    {selectedPackage ? selectedPackage.name : "None"}
                  </span>
                </div>
                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1.5">
                    {tags.slice(0, 6).map((t) => (
                      <TechBadge key={t} tone="slate" mono>
                        {t}
                      </TechBadge>
                    ))}
                    {tags.length > 6 && (
                      <TechBadge tone="cyan" mono>
                        +{tags.length - 6}
                      </TechBadge>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Step 2 Summary */}
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                <span>Specs & Assets</span>
                <button
                  type="button"
                  onClick={() => onJumpToStep(2)}
                  className="text-cyan-500 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Edit3 className="w-3 h-3" /> Edit
                </button>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#080d1a] border border-slate-200/70 dark:border-white/8 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5" /> Main Image:
                  </span>
                  <span className="font-mono font-semibold text-emerald-500">
                    {isProcedural
                      ? "Auto SVG"
                      : mainImage
                      ? mainImage.name.slice(0, 16)
                      : existingMainImage
                      ? "Stored"
                      : "Missing"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" /> Datasheet:
                  </span>
                  <span
                    className={`font-mono font-semibold ${
                      datasheet ||
                      existingDatasheet ||
                      linkedDatasheetUrl ||
                      isProcedural
                        ? "text-emerald-500"
                        : "text-slate-400"
                    }`}
                  >
                    {datasheet
                      ? "PDF Attached"
                      : existingDatasheet
                      ? "Stored PDF"
                      : linkedDatasheetUrl
                      ? "URL Linked"
                      : isProcedural
                      ? "Auto SVG"
                      : "Optional"}
                  </span>
                </div>
                {(additionalImagesCount > 0 || additionalFilesCount > 0) && (
                  <div className="text-[11px] font-mono text-slate-400 pt-1 border-t border-white/10">
                    +{additionalImagesCount} photo(s), +{additionalFilesCount} doc(s)
                  </div>
                )}
              </div>
            </div>

            {/* Step 3 Summary */}
            <div className="space-y-2 text-xs">
              <span className="text-slate-400 font-bold uppercase tracking-wider text-[10px] block">
                Storage Target
              </span>
              <div className="p-3.5 rounded-xl bg-cyan-500/8 border border-cyan-500/25 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Box:</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {selectedLocation
                      ? `${selectedLocation.name} (${selectedLocation.unique_id})`
                      : "Select box"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Qty:</span>
                  <span className="font-mono font-bold text-cyan-500">
                    {isBatchMode
                      ? `${
                          batchItems.filter((i) => i.value.trim()).length
                        } variants`
                      : `${formData.quantity} pcs`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    Scanned SKUs:
                  </span>
                  <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                    {barcodes.length}
                  </span>
                </div>
              </div>
            </div>
          </BackgroundGradient>
        </div>
      </div>
    </div>
  );
};
