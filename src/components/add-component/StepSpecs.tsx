import React, { useState } from "react";
import {
  Paperclip,
  Image as ImageIcon,
  FileText,
  UploadCloud,
  FilePlus,
  Globe,
  Sparkles,
  Loader2,
  X,
  Search,
  Link2,
  CheckCircle2,
  ExternalLink,
  AlertCircle,
} from "lucide-react";
import MDEditor from "@uiw/react-md-editor";
import { getFileUrl } from "../../lib/directus";
import {
  ComponentFormData,
  ProceduralState,
  StepValidationErrors,
} from "./types";
import {
  ResistorVisual,
  InductorVisual,
  TransistorVisual,
  CapacitorVisual,
} from "./ProceduralVisuals";
import { CardSpotlight } from "../ui/card-spotlight";
import { Input, Textarea } from "../ui/input";
import { Label, LabelInputContainer } from "../ui/label";
import { FileUploadZone } from "../ui/file-upload";
import { AnimatedPillTabs } from "../ui/tabs";
import { GradientPillButton } from "../ui/gradient-pill-button";

interface StepSpecsProps {
  formData: ComponentFormData;
  onInputChange: (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => void;
  setDescription: (val: string) => void;
  previewMode: boolean;
  setPreviewMode: (val: boolean) => void;
  procedural: ProceduralState;
  mainImage: File | null;
  setMainImage: React.Dispatch<React.SetStateAction<File | null>>;
  existingMainImage: string | null;
  datasheet: File | null;
  setDatasheet: React.Dispatch<React.SetStateAction<File | null>>;
  existingDatasheet: string | null;
  linkedDatasheetUrl: string;
  onAttachDatasheetUrl: (url: string) => Promise<void>;
  additionalImages: File[];
  setAdditionalImages: React.Dispatch<React.SetStateAction<File[]>>;
  additionalFiles: File[];
  setAdditionalFiles: React.Dispatch<React.SetStateAction<File[]>>;
  isLcscLoading: boolean;
  isAiFilling: boolean;
  enableAiSuggestions: boolean;
  onAutoFillAssets: () => void;
  onOpenDatasheetSearch: () => void;
  onOpenImageSearch: (type: "main" | "additional" | "datasheet", query: string) => void;
  onAiFill: () => void;
  errors: StepValidationErrors;
}

export const StepSpecs: React.FC<StepSpecsProps> = ({
  formData,
  onInputChange,
  setDescription,
  previewMode,
  setPreviewMode,
  procedural,
  mainImage,
  setMainImage,
  existingMainImage,
  datasheet,
  setDatasheet,
  existingDatasheet,
  linkedDatasheetUrl,
  onAttachDatasheetUrl,
  additionalImages,
  setAdditionalImages,
  additionalFiles,
  setAdditionalFiles,
  isLcscLoading,
  isAiFilling,
  enableAiSuggestions,
  onAutoFillAssets,
  onOpenDatasheetSearch,
  onOpenImageSearch,
  onAiFill,
  errors,
}) => {
  const [manualDatasheetInput, setManualDatasheetInput] = useState(
    linkedDatasheetUrl || ""
  );
  const [isAttachingUrl, setIsAttachingUrl] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(Boolean(linkedDatasheetUrl));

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
  } = procedural;

  const removeMultipleFile = (
    index: number,
    setter: React.Dispatch<React.SetStateAction<File[]>>
  ) => {
    setter((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAttachUrlClick = async () => {
    const trimmed = manualDatasheetInput.trim();
    if (!trimmed) return;
    setIsAttachingUrl(true);
    try {
      await onAttachDatasheetUrl(trimmed);
    } finally {
      setIsAttachingUrl(false);
    }
  };

  const insertSpecTemplate = () => {
    const template = `## ${
      formData.name || "Component Overview"
    }\n\n### Key Features\n- Operating Voltage: \n- Package / Footprint: \n- Temperature Range: \n\n### Pinout & Application Notes\n- `;
    setDescription(
      formData.description ? `${formData.description}\n\n${template}` : template
    );
  };

  return (
    <div className="space-y-6">
      {/* Technical Specifications & Markdown Description */}
      <CardSpotlight className="p-5 sm:p-8">
        <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 dark:border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-blue-500/12 border border-blue-500/20 text-blue-500 dark:text-blue-300">
              <FileText className="w-4 h-4" />
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              Specifications & Description
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={insertSpecTemplate}
              className="text-xs font-medium text-slate-400 hover:text-blue-400 transition-colors px-2 py-1 cursor-pointer"
            >
              + Template
            </button>

            {enableAiSuggestions && (
              <GradientPillButton
                variant="secondary"
                size="xs"
                onClick={onAiFill}
                disabled={isAiFilling || !formData.name.trim()}
              >
                {isAiFilling ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                )}
                <span>Generate with AI</span>
              </GradientPillButton>
            )}

            <AnimatedPillTabs
              layoutId="specs-markdown-tabs"
              value={previewMode ? "preview" : "write"}
              onChange={(v) => setPreviewMode(v === "preview")}
              options={[
                { value: "write", label: "Write" },
                { value: "preview", label: "Preview" },
              ]}
            />
          </div>
        </div>

        <LabelInputContainer>
          <Label htmlFor="component-description-textarea">
            Description & Technical Specifications{" "}
            <span className="text-rose-500">*</span>
          </Label>

          {!previewMode ? (
            <Textarea
              id="component-description-textarea"
              name="description"
              mono
              hasError={Boolean(errors.description)}
              value={formData.description}
              onChange={onInputChange}
              className="min-h-[220px] resize-y"
              placeholder="Enter component specifications, electrical ratings, pinout, and technical notes... (Markdown supported)"
            />
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-white/12 bg-white dark:bg-[#0b1120] p-4 prose dark:prose-invert max-w-none min-h-[220px] text-sm [&_table]:w-full [&_table]:border-collapse [&_th]:bg-slate-100 dark:[&_th]:bg-white/[0.05] [&_th]:px-3 [&_th]:py-2 [&_td]:px-3 [&_td]:py-2 [&_td]:font-mono [&_td]:border-t [&_td]:border-slate-200 dark:[&_td]:border-white/10 [&_tr]:bg-transparent!">
              {formData.description ? (
                <MDEditor.Markdown
                  source={formData.description}
                  style={{ backgroundColor: "transparent", color: "inherit" }}
                />
              ) : (
                <p className="text-slate-400 italic">Nothing to preview...</p>
              )}
            </div>
          )}

          {errors.description && (
            <p className="text-xs text-rose-500 flex items-center gap-1 font-medium mt-0.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              {errors.description}
            </p>
          )}
        </LabelInputContainer>
        </div>
      </CardSpotlight>

      {/* Assets & Documentation */}
      <CardSpotlight className="p-5 sm:p-8">
        <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 dark:border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-blue-500/12 border border-blue-500/20 text-blue-500 dark:text-blue-300">
              <Paperclip className="w-4 h-4" />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              Images & Datasheet
            </h3>
          </div>

          <GradientPillButton
            variant="secondary"
            size="sm"
            onClick={onAutoFillAssets}
            disabled={isLcscLoading}
          >
            {isLcscLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-blue-400" />
            )}
            <span>Auto-Fill Assets</span>
          </GradientPillButton>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Main Image */}
          <div className="flex flex-col gap-2">
            <div className="flex justify-between items-center">
              <Label>
                Main Image <span className="text-rose-500">*</span>
              </Label>
              <GradientPillButton
                variant="secondary"
                size="xs"
                onClick={() => onOpenImageSearch("main", formData.name)}
              >
                <Globe className="w-3 h-3 text-cyan-500" />
                <span>Search Web</span>
              </GradientPillButton>
            </div>

            {isResistor ? (
              <ResistorVisual
                value={isBatchMode ? "Batch Mode" : resistorValue}
                unit={resistorUnit}
                tolerance={tolerance}
                tempCo={tempCo}
                bandCount={bandCount}
              />
            ) : isInductor ? (
              <InductorVisual
                value={isBatchMode ? "Batch Mode" : inductanceValue}
                unit={inductorUnit}
                tolerance={tolerance}
              />
            ) : isTransistor ? (
              <TransistorVisual
                value={isBatchMode ? "Batch Mode" : transistorValue}
              />
            ) : isCapacitor ? (
              <CapacitorVisual
                value={isBatchMode ? "Batch Mode" : capacitorValue}
                unit={capacitorUnit}
                type={capacitorType}
              />
            ) : (
              <FileUploadZone
                accept="image/*"
                hasError={Boolean(errors.mainImage)}
                icon={<ImageIcon className="w-5 h-5" />}
                title="Upload Main Image"
                subtitle="Drag & drop PNG/JPG or click to browse"
                onFilesSelected={(files) => setMainImage(files[0])}
                previewContent={
                  mainImage ? (
                    <div className="flex flex-col items-center text-cyan-500 w-full">
                      <img
                        src={URL.createObjectURL(mainImage)}
                        alt="Main preview"
                        className="w-full h-32 object-contain rounded-lg mb-2"
                      />
                      <p className="text-xs font-mono font-bold text-center truncate w-full px-4">
                        {mainImage.name}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Click or drop to replace
                      </p>
                    </div>
                  ) : existingMainImage ? (
                    <div className="flex flex-col items-center text-cyan-500 w-full">
                      <img
                        src={getFileUrl(existingMainImage)}
                        alt="Existing Main"
                        className="w-full h-32 object-contain rounded-lg mb-2"
                      />
                      <p className="text-xs font-bold text-center">Current Image</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Click or drop to replace
                      </p>
                    </div>
                  ) : undefined
                }
              />
            )}

            {errors.mainImage && (
              <p className="text-xs text-rose-500 flex items-center gap-1 font-medium">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {errors.mainImage}
              </p>
            )}
          </div>

          {/* Datasheet PDF / Image */}
          <div className="flex flex-col gap-2">
            <div className="flex justify-between items-center">
              <Label>Datasheet (PDF / Pinout)</Label>
              <div className="flex items-center gap-1.5">
                <GradientPillButton
                  variant="ghost"
                  size="xs"
                  onClick={onOpenDatasheetSearch}
                  className="border border-slate-200/70 dark:border-white/10 text-slate-500 dark:text-slate-300"
                >
                  <Search className="w-3 h-3" />
                  <span>Lookup PDF</span>
                </GradientPillButton>
                <GradientPillButton
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    onOpenImageSearch("datasheet", `${formData.name} datasheet`)
                  }
                  className="border border-slate-200/70 dark:border-white/10 text-slate-500 dark:text-slate-300"
                >
                  <Globe className="w-3 h-3" />
                  <span>Web</span>
                </GradientPillButton>
              </div>
            </div>

            <FileUploadZone
              accept=".pdf,image/*"
              icon={<FileText className="w-5 h-5" />}
              title="Upload Datasheet PDF"
              subtitle="Drag & drop PDF/image or use Lookup PDF"
              onFilesSelected={(files) => setDatasheet(files[0])}
              previewContent={
                datasheet ? (
                  <div className="flex flex-col items-center w-full">
                    {datasheet.type.startsWith("image/") ? (
                      <img
                        src={URL.createObjectURL(datasheet)}
                        alt="Datasheet preview"
                        className="w-full h-28 object-contain rounded-lg mb-2"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center w-full h-28 rounded-xl mb-2 border border-rose-500/30 bg-rose-500/10">
                        <FileText className="w-9 h-9 text-rose-400 mb-1.5" />
                        <span className="text-xs font-bold text-rose-500 dark:text-rose-300">
                          PDF Datasheet Attached
                        </span>
                        <span className="text-[10px] font-mono text-rose-400/80">
                          {(datasheet.size / 1024 / 1024).toFixed(2)} MB
                        </span>
                      </div>
                    )}
                    <p className="text-xs font-mono font-bold text-center truncate w-full px-4">
                      {datasheet.name}
                    </p>
                  </div>
                ) : existingDatasheet ? (
                  <div className="flex flex-col items-center w-full">
                    <div className="flex flex-col items-center justify-center w-full h-28 rounded-xl mb-2 border border-cyan-500/25 bg-cyan-500/10">
                      <FileText className="w-9 h-9 text-cyan-400 mb-1.5" />
                      <span className="text-xs font-bold text-cyan-600 dark:text-cyan-300">
                        Current Datasheet Stored
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Click or drop to replace
                    </p>
                  </div>
                ) : undefined
              }
            />

            {/* Optional Direct PDF URL Toggle */}
            <div className="flex flex-col gap-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <button
                  type="button"
                  onClick={() => setShowUrlInput((v) => !v)}
                  className="inline-flex items-center gap-1 font-medium hover:text-blue-400 transition-colors cursor-pointer"
                >
                  <Link2 className="w-3 h-3" />
                  <span>{showUrlInput ? "Hide PDF URL input" : "Or paste a direct PDF URL"}</span>
                </button>
                {linkedDatasheetUrl && (
                  <a
                    href={linkedDatasheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-400 hover:underline font-semibold"
                  >
                    <span>Open Linked PDF</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                )}
              </div>
              {showUrlInput && (
                <div className="flex gap-2 items-center">
                  <Input
                    type="url"
                    mono
                    value={manualDatasheetInput}
                    onChange={(e) => setManualDatasheetInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAttachUrlClick();
                      }
                    }}
                    placeholder="https://.../datasheet.pdf"
                    className="h-9 text-xs"
                    wrapperClassName="flex-1"
                  />
                  <GradientPillButton
                    variant="secondary"
                    size="sm"
                    onClick={handleAttachUrlClick}
                    disabled={isAttachingUrl || !manualDatasheetInput.trim()}
                  >
                    {isAttachingUrl ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    )}
                    <span>Attach</span>
                  </GradientPillButton>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Additional Images & Additional Files */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
          <div className="flex flex-col gap-2">
            <Label>Additional Photos</Label>
            <FileUploadZone
              accept="image/*"
              multiple
              icon={<UploadCloud className="w-5 h-5" />}
              title="Add Extra Images"
              subtitle="Drop multiple product or pinout photos"
              className="min-h-[126px] p-4"
              onFilesSelected={(files) =>
                setAdditionalImages((prev) => [...prev, ...files])
              }
            />
            {additionalImages.length > 0 && (
              <div className="flex flex-col gap-2 mt-1 max-h-36 overflow-y-auto pr-1">
                {additionalImages.map((file, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between bg-slate-50 dark:bg-[#080d1a] p-2 rounded-xl border border-slate-200 dark:border-white/10"
                  >
                    <div className="flex items-center gap-2 overflow-hidden">
                      <img
                        src={URL.createObjectURL(file)}
                        alt={`Preview ${idx}`}
                        className="size-8 object-cover rounded-lg shrink-0 border border-white/10"
                      />
                      <span className="text-xs font-mono truncate">
                        {file.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeMultipleFile(idx, setAdditionalImages)}
                      className="text-slate-400 hover:text-rose-500 p-1 transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Label>Additional CAD / Docs</Label>
            <FileUploadZone
              multiple
              icon={<FilePlus className="w-5 h-5" />}
              title="Add CAD / Footprint Files"
              subtitle="STEP, KiCad/EasyEDA SVG, ZIP, application notes"
              className="min-h-[126px] p-4"
              onFilesSelected={(files) =>
                setAdditionalFiles((prev) => [...prev, ...files])
              }
            />
            {additionalFiles.length > 0 && (
              <div className="flex flex-col gap-2 mt-1 max-h-36 overflow-y-auto pr-1">
                {additionalFiles.map((file, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between bg-slate-50 dark:bg-[#080d1a] p-2 rounded-xl border border-slate-200 dark:border-white/10"
                  >
                    <div className="flex items-center gap-2 overflow-hidden">
                      <FileText className="w-4 h-4 text-cyan-500 shrink-0" />
                      <span className="text-xs font-mono truncate">
                        {file.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeMultipleFile(idx, setAdditionalFiles)}
                      className="text-slate-400 hover:text-rose-500 p-1 transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Reference URL */}
        <LabelInputContainer className="pt-1">
          <Label htmlFor="component-reference-url">
            Supplier / Product URL
          </Label>
          <Input
            id="component-reference-url"
            name="referenceUrl"
            mono
            value={formData.referenceUrl}
            onChange={onInputChange}
            placeholder="https://www.lcsc.com/product-detail/... or https://www.mouser.com/..."
          />
        </LabelInputContainer>
        </div>
      </CardSpotlight>
    </div>
  );
};
