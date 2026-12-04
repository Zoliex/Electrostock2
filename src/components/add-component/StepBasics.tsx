import React, { useState } from "react";
import {
  Settings,
  Zap,
  Activity,
  Cpu,
  Battery,
  Layers,
  RefreshCw,
  Plus,
  Trash2,
  Sparkles,
  Loader2,
  Edit,
  X,
  Search,
  AlertCircle,
  FileSpreadsheet,
} from "lucide-react";
import { toast } from "sonner";
import { ComponentPackage, ComponentType } from "../../lib/directus";
import {
  ComponentFormData,
  ProceduralState,
  StepValidationErrors,
  generateRandomBarcode,
} from "./types";
import {
  TOLERANCE_MAP,
  TEMPCO_MAP,
  ResistorVisual,
  InductorVisual,
  TransistorVisual,
  CapacitorVisual,
} from "./ProceduralVisuals";
import { CardSpotlight } from "../ui/card-spotlight";
import { Input, Select } from "../ui/input";
import { Label, LabelInputContainer } from "../ui/label";
import { GradientPillButton } from "../ui/gradient-pill-button";
import { TechBadge } from "../ui/tech-badge";
import { ELECTRONIC_UNIT_GROUPS } from "../../lib/units";
import { cn } from "../../lib/utils";

interface StepBasicsProps {
  formData: ComponentFormData;
  onInputChange: (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => void;
  categories: ComponentType[];
  packages: ComponentPackage[];
  isLoadingOptions: boolean;
  openCategoryModal: (category?: ComponentType) => void;
  openPackageModal: (pkg?: ComponentPackage) => void;
  tags: string[];
  tagInput: string;
  setTagInput: (val: string) => void;
  handleTagKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  removeTag: (tag: string) => void;
  procedural: ProceduralState;
  setProcedural: React.Dispatch<React.SetStateAction<ProceduralState>>;
  isAiFilling: boolean;
  enableAiSuggestions: boolean;
  onOpenDatasheetSearch: () => void;
  onOpenOrderImport: () => void;
  onAiFill: () => void;
  errors: StepValidationErrors;
  onAdvanceStep: () => void;
}

export const StepBasics: React.FC<StepBasicsProps> = ({
  formData,
  onInputChange,
  categories,
  packages,
  isLoadingOptions,
  openCategoryModal,
  openPackageModal,
  tags,
  tagInput,
  setTagInput,
  handleTagKeyDown,
  removeTag,
  procedural,
  setProcedural,
  isAiFilling,
  enableAiSuggestions,
  onOpenDatasheetSearch,
  onOpenOrderImport,
  onAiFill,
  errors,
  onAdvanceStep,
}) => {
  const [isDetectingValue, setIsDetectingValue] = useState(false);

  const handleDetectValueWithOllama = async () => {
    if (!formData.name.trim()) {
      toast.error("Please enter a component name first");
      return;
    }
    setIsDetectingValue(true);
    try {
      const catObj = categories.find((c) => c.id === Number(formData.category));
      const pkgObj = packages.find((p) => p.id === Number(formData.pkg));
      const res = await fetch("/api/ollama/extract-value", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          component: {
            name: formData.name,
            description: formData.description,
            category: catObj?.name || "",
            packageName: pkgObj?.name || "",
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ollama extraction failed");

      onInputChange({
        target: { name: "value", value: data.value || "" },
      } as React.ChangeEvent<HTMLInputElement>);
      onInputChange({
        target: { name: "unit", value: data.unit || "" },
      } as React.ChangeEvent<HTMLSelectElement>);

      if (data.value) {
        toast.success(
          `Detected ${data.value}${data.unit ? " " + data.unit : ""} (${data.confidence}% conf)`
        );
      } else {
        toast.info("No scalar value needed for this component");
      }
    } catch (err: any) {
      toast.error(err.message || "Local Ollama not available");
    } finally {
      setIsDetectingValue(false);
    }
  };

  const {
    isResistor,
    isInductor,
    isTransistor,
    isCapacitor,
    capacitorType,
    bandCount,
    resistorValue,
    inductanceValue,
    transistorValue,
    capacitorValue,
    tolerance,
    tempCo,
    resistorUnit,
    inductorUnit,
    capacitorUnit,
    isBatchMode,
    batchItems,
  } = procedural;

  const isProcedural = isResistor || isInductor || isTransistor || isCapacitor;

  const updateProcedural = (patch: Partial<ProceduralState>) => {
    setProcedural((prev) => ({ ...prev, ...patch }));
  };

  const presetButtons = [
    {
      key: "resistor",
      label: "Resistor",
      active: isResistor,
      icon: <Zap className="w-4 h-4 shrink-0" />,
      onClick: () =>
        updateProcedural({
          isResistor: !isResistor,
          isInductor: false,
          isTransistor: false,
          isCapacitor: false,
        }),
    },
    {
      key: "inductor",
      label: "Inductor",
      active: isInductor,
      icon: <Activity className="w-4 h-4 shrink-0" />,
      onClick: () =>
        updateProcedural({
          isInductor: !isInductor,
          isResistor: false,
          isTransistor: false,
          isCapacitor: false,
        }),
    },
    {
      key: "transistor",
      label: "Transistor",
      active: isTransistor,
      icon: <Cpu className="w-4 h-4 shrink-0" />,
      onClick: () =>
        updateProcedural({
          isTransistor: !isTransistor,
          isResistor: false,
          isInductor: false,
          isCapacitor: false,
        }),
    },
    {
      key: "capacitor",
      label: "Capacitor",
      active: isCapacitor,
      icon: <Battery className="w-4 h-4 shrink-0" />,
      onClick: () =>
        updateProcedural({
          isCapacitor: !isCapacitor,
          isResistor: false,
          isInductor: false,
          isTransistor: false,
        }),
    },
  ];

  return (
    <CardSpotlight className="p-5 sm:p-8 space-y-6">
      {/* Header & Smart Lookup Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 dark:border-white/10 pb-5">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/25 text-cyan-500">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Identification & Basics
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              MPN / designation, category, footprint package, and search tags
            </p>
          </div>
        </div>

        <div className="w-full sm:w-auto flex flex-wrap items-center gap-2">
          <GradientPillButton
            variant="ghost"
            size="xs"
            onClick={onOpenOrderImport}
            title="Importer un fichier CSV de commande LCSC complète"
            className="text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-white/10"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span>Import LCSC Order</span>
          </GradientPillButton>

          <GradientPillButton
            variant="ghost"
            size="xs"
            onClick={onOpenDatasheetSearch}
            title="Search by part number, MPN, or LCSC code (e.g. C2040, ATmega328P)"
            className="text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-white/10"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span>Lookup Part & PDF</span>
          </GradientPillButton>

          {enableAiSuggestions && (
            <GradientPillButton
              variant="secondary"
              size="sm"
              onClick={onAiFill}
              disabled={isAiFilling || !formData.name.trim()}
              title="Research & Classify with AI"
            >
              {isAiFilling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400 shrink-0" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              )}
              <span>Fill with AI</span>
            </GradientPillButton>
          )}
        </div>
      </div>

      {/* Quick Procedural Component Generators & Batch Entry */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-full border border-slate-200/80 dark:border-white/10 bg-slate-100/70 dark:bg-[#080d1a]/85">
        {presetButtons.map((btn) => (
          <button
            key={btn.key}
            type="button"
            onClick={btn.onClick}
            className={cn(
              "flex-1 min-w-[92px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-full text-xs font-semibold transition-all cursor-pointer",
              btn.active
                ? "bg-gradient-to-r from-blue-600 via-blue-700 to-indigo-800 text-white shadow-[0_4px_14px_-3px_rgba(37,99,235,0.5),inset_0_1px_0_0_rgba(255,255,255,0.25)]"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-white/[0.04]"
            )}
          >
            {btn.icon}
            <span className="truncate">{btn.label}</span>
          </button>
        ))}

        <div className="hidden sm:block h-5 w-px bg-slate-300/70 dark:bg-white/10 mx-0.5" />

        <button
          type="button"
          onClick={() => updateProcedural({ isBatchMode: !isBatchMode })}
          className={cn(
            "flex-1 min-w-[104px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-full text-xs font-semibold transition-all cursor-pointer",
            isBatchMode
              ? "bg-gradient-to-r from-blue-600 via-blue-700 to-indigo-800 text-white shadow-[0_4px_14px_-3px_rgba(37,99,235,0.5),inset_0_1px_0_0_rgba(255,255,255,0.25)]"
              : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-white/[0.04]"
          )}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Batch Entry</span>
        </button>
      </div>

      {/* Dynamic Procedural / Batch Controls */}
      {(isProcedural || isBatchMode) && (
        <div className="p-4 sm:p-5 rounded-2xl border border-cyan-500/25 bg-gradient-to-br from-cyan-500/[0.06] via-sky-500/[0.03] to-indigo-500/[0.06] space-y-5">
          {isProcedural && (
            <div className="flex flex-col md:flex-row gap-6 items-center">
              <div className="flex-1 w-full grid grid-cols-1 sm:grid-cols-2 gap-4">
                {isResistor && (
                  <>
                    <LabelInputContainer>
                      <Label>Band Count</Label>
                      <Select
                        value={bandCount}
                        onChange={(e) =>
                          updateProcedural({ bandCount: Number(e.target.value) })
                        }
                      >
                        <option value={4}>4 Bands</option>
                        <option value={5}>5 Bands</option>
                        <option value={6}>6 Bands</option>
                      </Select>
                    </LabelInputContainer>

                    <LabelInputContainer>
                      <Label>Tolerance</Label>
                      <Select
                        mono
                        value={tolerance}
                        onChange={(e) =>
                          updateProcedural({ tolerance: e.target.value })
                        }
                      >
                        {Object.keys(TOLERANCE_MAP).map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </Select>
                    </LabelInputContainer>

                    {bandCount === 6 && (
                      <LabelInputContainer>
                        <Label>TempCo</Label>
                        <Select
                          mono
                          value={tempCo}
                          onChange={(e) =>
                            updateProcedural({ tempCo: e.target.value })
                          }
                        >
                          {Object.keys(TEMPCO_MAP).map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </Select>
                      </LabelInputContainer>
                    )}

                    {!isBatchMode && (
                      <LabelInputContainer>
                        <Label>Resistance Value</Label>
                        <div className="flex gap-2">
                          <Input
                            mono
                            value={resistorValue}
                            onChange={(e) =>
                              updateProcedural({ resistorValue: e.target.value })
                            }
                            placeholder="e.g. 4.7, 100, 10"
                            wrapperClassName="flex-1 min-w-0"
                          />
                          <Select
                            mono
                            value={resistorUnit}
                            onChange={(e) =>
                              updateProcedural({ resistorUnit: e.target.value })
                            }
                            wrapperClassName="w-24 shrink-0"
                          >
                            <option value="Ω">Ω</option>
                            <option value="kΩ">kΩ</option>
                            <option value="MΩ">MΩ</option>
                          </Select>
                        </div>
                      </LabelInputContainer>
                    )}
                  </>
                )}

                {isInductor && (
                  <>
                    <LabelInputContainer>
                      <Label>Tolerance</Label>
                      <Select
                        mono
                        value={tolerance}
                        onChange={(e) =>
                          updateProcedural({ tolerance: e.target.value })
                        }
                      >
                        {Object.keys(TOLERANCE_MAP).map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </Select>
                    </LabelInputContainer>

                    {!isBatchMode && (
                      <LabelInputContainer>
                        <Label>Inductance Value</Label>
                        <div className="flex gap-2">
                          <Input
                            mono
                            value={inductanceValue}
                            onChange={(e) =>
                              updateProcedural({
                                inductanceValue: e.target.value,
                              })
                            }
                            placeholder="e.g. 10, 100, 1"
                            wrapperClassName="flex-1 min-w-0"
                          />
                          <Select
                            mono
                            value={inductorUnit}
                            onChange={(e) =>
                              updateProcedural({ inductorUnit: e.target.value })
                            }
                            wrapperClassName="w-24 shrink-0"
                          >
                            <option value="nH">nH</option>
                            <option value="µH">µH</option>
                            <option value="mH">mH</option>
                            <option value="H">H</option>
                          </Select>
                        </div>
                      </LabelInputContainer>
                    )}
                  </>
                )}

                {isTransistor && (
                  <LabelInputContainer className="sm:col-span-2">
                    <Label>Transistor Marking / MPN</Label>
                    <Input
                      mono
                      value={transistorValue}
                      onChange={(e) =>
                        updateProcedural({ transistorValue: e.target.value })
                      }
                      placeholder="e.g. 2N2222, BC547, AO3400"
                    />
                  </LabelInputContainer>
                )}

                {isCapacitor && (
                  <>
                    <LabelInputContainer>
                      <Label>Dielectric Type</Label>
                      <Select
                        value={capacitorType}
                        onChange={(e) =>
                          updateProcedural({
                            capacitorType: e.target.value as any,
                          })
                        }
                      >
                        <option value="Electrolytic">Electrolytic</option>
                        <option value="Tantalum">Tantalum</option>
                        <option value="Ceramic">Ceramic</option>
                      </Select>
                    </LabelInputContainer>

                    {!isBatchMode && (
                      <LabelInputContainer>
                        <Label>Capacitance Value</Label>
                        <div className="flex gap-2">
                          <Input
                            mono
                            value={capacitorValue}
                            onChange={(e) =>
                              updateProcedural({
                                capacitorValue: e.target.value,
                              })
                            }
                            placeholder="e.g. 10, 100"
                            wrapperClassName="flex-1 min-w-0"
                          />
                          <Select
                            mono
                            value={capacitorUnit}
                            onChange={(e) =>
                              updateProcedural({
                                capacitorUnit: e.target.value,
                              })
                            }
                            wrapperClassName="w-24 shrink-0"
                          >
                            <option value="µF">µF</option>
                            <option value="nF">nF</option>
                            <option value="pF">pF</option>
                          </Select>
                        </div>
                      </LabelInputContainer>
                    )}
                  </>
                )}
              </div>

              {/* Live Procedural SVG Preview */}
              <div className="w-44 sm:w-48 shrink-0">
                {isResistor && (
                  <ResistorVisual
                    value={isBatchMode ? "Batch" : resistorValue}
                    unit={resistorUnit}
                    tolerance={tolerance}
                    tempCo={tempCo}
                    bandCount={bandCount}
                  />
                )}
                {isInductor && (
                  <InductorVisual
                    value={isBatchMode ? "Batch" : inductanceValue}
                    unit={inductorUnit}
                    tolerance={tolerance}
                  />
                )}
                {isTransistor && (
                  <TransistorVisual value={isBatchMode ? "Batch" : transistorValue} />
                )}
                {isCapacitor && (
                  <CapacitorVisual
                    value={isBatchMode ? "Batch" : capacitorValue}
                    unit={capacitorUnit}
                    type={capacitorType}
                  />
                )}
              </div>
            </div>
          )}

          {/* Batch Mode Items Table */}
          {isBatchMode && (
            <div
              className={cn(
                "space-y-3",
                isProcedural && "pt-4 border-t border-cyan-500/20"
              )}
            >
              <div className="flex flex-wrap justify-between items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Batch Variants (<span className="font-mono">{batchItems.length}</span>)
                </span>
                <div className="flex gap-2">
                  <GradientPillButton
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      const newItems = batchItems.map((item) => ({
                        ...item,
                        barcode: item.barcode || generateRandomBarcode(),
                      }));
                      updateProcedural({ batchItems: newItems });
                      toast.success("Generated barcodes for all batch items");
                    }}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Generate All SKUs</span>
                  </GradientPillButton>
                  <GradientPillButton
                    variant="primary"
                    size="xs"
                    onClick={() =>
                      updateProcedural({
                        batchItems: [
                          ...batchItems,
                          {
                            value: "",
                            quantity: 1,
                            unit: isResistor
                              ? resistorUnit
                              : isInductor
                              ? inductorUnit
                              : isCapacitor
                              ? capacitorUnit
                              : "",
                          },
                        ],
                      })
                    }
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Variant</span>
                  </GradientPillButton>
                </div>
              </div>

              {errors.batchItems && (
                <p className="text-xs text-rose-500 flex items-center gap-1 font-medium">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {errors.batchItems}
                </p>
              )}

              <div className="space-y-2.5">
                {batchItems.map((item, index) => (
                  <div
                    key={index}
                    className="flex flex-wrap sm:flex-nowrap gap-2.5 items-end"
                  >
                    <div className="flex-1 min-w-[140px] flex flex-col gap-1">
                      <span className="text-[10px] uppercase font-bold text-slate-400">
                        Value
                      </span>
                      <div className="flex gap-1.5">
                        <Input
                          mono
                          value={item.value}
                          onChange={(e) => {
                            const newItems = [...batchItems];
                            newItems[index].value = e.target.value;
                            updateProcedural({ batchItems: newItems });
                          }}
                          placeholder="e.g. 10k, 4.7uF"
                          className="h-9"
                          wrapperClassName="flex-1 min-w-0"
                        />
                        {isProcedural && !isTransistor && (
                          <Select
                            mono
                            value={
                              item.unit ||
                              (isResistor
                                ? resistorUnit
                                : isInductor
                                ? inductorUnit
                                : isCapacitor
                                ? capacitorUnit
                                : "")
                            }
                            onChange={(e) => {
                              const newItems = [...batchItems];
                              newItems[index].unit = e.target.value;
                              updateProcedural({ batchItems: newItems });
                            }}
                            className="h-9 px-2 text-xs"
                            wrapperClassName="w-20 shrink-0"
                          >
                            {isResistor ? (
                              <>
                                <option value="Ω">Ω</option>
                                <option value="kΩ">kΩ</option>
                                <option value="MΩ">MΩ</option>
                              </>
                            ) : isInductor ? (
                              <>
                                <option value="nH">nH</option>
                                <option value="µH">µH</option>
                                <option value="mH">mH</option>
                                <option value="H">H</option>
                              </>
                            ) : isCapacitor ? (
                              <>
                                <option value="pF">pF</option>
                                <option value="nF">nF</option>
                                <option value="µF">µF</option>
                              </>
                            ) : null}
                          </Select>
                        )}
                      </div>
                    </div>

                    <div className="w-24 flex flex-col gap-1">
                      <span className="text-[10px] uppercase font-bold text-slate-400">
                        Qty
                      </span>
                      <Input
                        type="number"
                        mono
                        value={item.quantity}
                        onChange={(e) => {
                          const newItems = [...batchItems];
                          newItems[index].quantity = parseInt(e.target.value, 10) || 0;
                          updateProcedural({ batchItems: newItems });
                        }}
                        className="h-9"
                      />
                    </div>

                    <div className="w-40 flex flex-col gap-1">
                      <span className="text-[10px] uppercase font-bold text-slate-400">
                        Barcode SKU
                      </span>
                      <div className="relative">
                        <Input
                          mono
                          value={item.barcode || ""}
                          onChange={(e) => {
                            const newItems = [...batchItems];
                            newItems[index].barcode = e.target.value;
                            updateProcedural({ batchItems: newItems });
                          }}
                          placeholder="Optional SKU"
                          className="h-9 pr-8 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const newItems = [...batchItems];
                            newItems[index].barcode = generateRandomBarcode();
                            updateProcedural({ batchItems: newItems });
                          }}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-cyan-400 transition-colors cursor-pointer"
                          title="Generate Barcode"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        updateProcedural({
                          batchItems: batchItems.filter((_, i) => i !== index),
                        })
                      }
                      disabled={batchItems.length === 1}
                      className="h-9 w-9 flex items-center justify-center rounded-full border border-rose-500/25 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 disabled:opacity-30 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Primary Aceternity Form Fields */}
      <div className="space-y-5">
        <LabelInputContainer>
          <Label htmlFor="component-name-input">
            Component Name / Part Number <span className="text-rose-500">*</span>
          </Label>
          <Input
            id="component-name-input"
            name="name"
            value={formData.name}
            hasError={Boolean(errors.name)}
            onChange={onInputChange}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onAdvanceStep();
              }
            }}
            className="h-12 text-base font-semibold"
            placeholder="e.g. ATmega328P-AU, ESP32-S3-WROOM-1, LM358DR"
          />
          {errors.name && (
            <p className="text-xs text-rose-500 flex items-center gap-1 font-medium mt-0.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              {errors.name}
            </p>
          )}
        </LabelInputContainer>

        {/* Category & Package */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <LabelInputContainer>
            <Label htmlFor="component-category-select">
              Category <span className="text-rose-500">*</span>
            </Label>
            <div className="flex gap-2 items-center">
              <Select
                id="component-category-select"
                name="category"
                value={formData.category}
                hasError={Boolean(errors.category)}
                onChange={onInputChange}
                disabled={isLoadingOptions}
                wrapperClassName="flex-1 min-w-0"
              >
                <option value="" disabled>
                  {isLoadingOptions ? "Loading..." : "Select a category..."}
                </option>
                {!isLoadingOptions &&
                  categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                      {cat.subcategory ? ` › ${cat.subcategory}` : ""}
                    </option>
                  ))}
              </Select>
              <button
                type="button"
                onClick={() => openCategoryModal()}
                className="flex items-center justify-center size-11 rounded-full border border-slate-200 dark:border-white/12 bg-white dark:bg-[#0b1120] text-slate-600 dark:text-slate-300 hover:border-cyan-400 hover:text-cyan-400 transition-colors shrink-0 cursor-pointer"
                title="Create New Category"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const selected = categories.find(
                    (c) => c.id === Number(formData.category)
                  );
                  if (selected) openCategoryModal(selected);
                }}
                disabled={!formData.category}
                className="flex items-center justify-center size-11 rounded-full border border-slate-200 dark:border-white/12 bg-white dark:bg-[#0b1120] text-slate-600 dark:text-slate-300 hover:border-cyan-400 hover:text-cyan-400 transition-colors shrink-0 disabled:opacity-40 cursor-pointer"
                title="Edit Selected Category"
              >
                <Edit className="w-4 h-4" />
              </button>
            </div>
            {errors.category && (
              <p className="text-xs text-rose-500 flex items-center gap-1 font-medium mt-0.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {errors.category}
              </p>
            )}
          </LabelInputContainer>

          <LabelInputContainer>
            <Label htmlFor="component-package-select">Package / Footprint</Label>
            <div className="flex gap-2 items-center">
              <Select
                id="component-package-select"
                name="pkg"
                mono
                value={formData.pkg}
                onChange={onInputChange}
                disabled={isLoadingOptions}
                wrapperClassName="flex-1 min-w-0"
              >
                <option value="">
                  {isLoadingOptions ? "Loading..." : "Select a package..."}
                </option>
                {!isLoadingOptions &&
                  packages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </Select>
              <button
                type="button"
                onClick={() => openPackageModal()}
                className="flex items-center justify-center size-11 rounded-full border border-slate-200 dark:border-white/12 bg-white dark:bg-[#0b1120] text-slate-600 dark:text-slate-300 hover:border-cyan-400 hover:text-cyan-400 transition-colors shrink-0 cursor-pointer"
                title="Create New Package"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const selected = packages.find(
                    (p) => p.id === Number(formData.pkg)
                  );
                  if (selected) openPackageModal(selected);
                }}
                disabled={!formData.pkg}
                className="flex items-center justify-center size-11 rounded-full border border-slate-200 dark:border-white/12 bg-white dark:bg-[#0b1120] text-slate-600 dark:text-slate-300 hover:border-cyan-400 hover:text-cyan-400 transition-colors shrink-0 disabled:opacity-40 cursor-pointer"
                title="Edit Selected Package"
              >
                <Edit className="w-4 h-4" />
              </button>
            </div>
          </LabelInputContainer>
        </div>

        {/* Component Value & Unit (Optional) */}
        <div className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Primary Electrical Value & Unit (Optional)
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Leave empty for ICs, connectors, or modules without a scalar value.
              </p>
            </div>
            <GradientPillButton
              type="button"
              variant="secondary"
              size="xs"
              disabled={isDetectingValue || !formData.name.trim()}
              onClick={handleDetectValueWithOllama}
              title="Use local Ollama AI on Raspberry Pi to detect value & unit"
            >
              {isDetectingValue ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-blue-500" />
              )}
              <span>{isDetectingValue ? "Analyzing..." : "Detect with Local AI"}</span>
            </GradientPillButton>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <LabelInputContainer>
              <Label htmlFor="component-value-input">Value</Label>
              <Input
                id="component-value-input"
                name="value"
                mono
                value={formData.value}
                onChange={onInputChange}
                placeholder="e.g. 10, 4.7, 100, 3.3 (or leave empty)"
              />
            </LabelInputContainer>

            <LabelInputContainer>
              <Label htmlFor="component-unit-select">Unit</Label>
              <Select
                id="component-unit-select"
                name="unit"
                mono
                value={formData.unit}
                onChange={onInputChange}
              >
                <option value="">None / N/A</option>
                {ELECTRONIC_UNIT_GROUPS.map((grp) => (
                  <optgroup key={grp.label} label={grp.label}>
                    {grp.units.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </LabelInputContainer>
          </div>
        </div>

        {/* Keywords / Tags */}
        <LabelInputContainer>
          <Label htmlFor="component-tags-input">
            Technical Keywords / Tags <span className="text-rose-500">*</span>
          </Label>
          <div
            className={cn(
              "flex flex-wrap gap-2 p-2.5 rounded-xl border bg-white dark:bg-[#0b1120] transition-all min-h-[48px] items-center",
              errors.tags
                ? "border-rose-500 ring-2 ring-rose-500/20"
                : "border-slate-200/90 dark:border-white/12 focus-within:border-cyan-500 dark:focus-within:border-cyan-400 focus-within:ring-2 focus-within:ring-cyan-500/20"
            )}
          >
            {tags.map((tag) => (
              <TechBadge key={tag} tone="cyan" mono size="sm">
                <span>{tag}</span>
                <button
                  type="button"
                  onClick={() => removeTag(tag)}
                  className="ml-0.5 hover:text-rose-400 rounded-full p-0.5 transition-colors cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </TechBadge>
            ))}
            <input
              id="component-tags-input"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={handleTagKeyDown}
              className="border-none bg-transparent focus:ring-0 text-sm font-mono flex-1 min-w-[180px] p-1 outline-none text-slate-900 dark:text-white placeholder:font-sans placeholder:text-slate-400"
              placeholder="Type keyword (e.g. MCU, 3.3V, I2C, QFN) and press Enter..."
            />
          </div>
          {errors.tags && (
            <p className="text-xs text-rose-500 flex items-center gap-1 font-medium mt-0.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              {errors.tags}
            </p>
          )}
        </LabelInputContainer>
      </div>
    </CardSpotlight>
  );
};
