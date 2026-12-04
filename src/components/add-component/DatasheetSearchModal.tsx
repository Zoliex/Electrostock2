import React, { useState, useEffect } from "react";
import {
  Search,
  X,
  FileText,
  Download,
  ExternalLink,
  Cpu,
  CheckCircle2,
  Loader2,
  Link2,
  Sparkles,
  Package as PackageIcon,
  Layers,
} from "lucide-react";
import {
  LcscComponentInfo,
  searchPartCatalog,
  normalizeLcscCode,
  fetchLcscComponent,
} from "../../lib/lcsc";
import { AnimatedModal } from "../ui/animated-modal";
import { GradientPillButton } from "../ui/gradient-pill-button";
import { Input } from "../ui/input";
import { TechBadge } from "../ui/tech-badge";

interface DatasheetSearchModalProps {
  isOpen: boolean;
  initialQuery: string;
  onClose: () => void;
  onSelectPart: (
    part: LcscComponentInfo,
    mode: "full" | "datasheet_only"
  ) => Promise<void>;
  onManualDatasheetUrl: (url: string) => Promise<void>;
}

export const DatasheetSearchModal: React.FC<DatasheetSearchModalProps> = ({
  isOpen,
  initialQuery,
  onClose,
  onSelectPart,
  onManualDatasheetUrl,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<LcscComponentInfo[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [applyingPartId, setApplyingPartId] = useState<string | null>(null);

  const [manualPdfUrl, setManualPdfUrl] = useState("");
  const [isApplyingManualUrl, setIsApplyingManualUrl] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const cleanInit = (initialQuery || "").trim();
      setQuery(cleanInit);
      setErrorMessage(null);
      if (cleanInit.length >= 2) {
        performSearch(cleanInit);
      } else {
        setResults([]);
        setHasSearched(false);
      }
    }
  }, [isOpen, initialQuery]);

  const performSearch = async (searchQuery: string) => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;

    setIsSearching(true);
    setHasSearched(true);
    setErrorMessage(null);

    try {
      const effectiveQuery = trimmed.includes("lcsc.com")
        ? normalizeLcscCode(trimmed) || trimmed
        : trimmed;
      const data = await searchPartCatalog(effectiveQuery);
      if (data.results && data.results.length > 0) {
        setResults(data.results);
      } else {
        const maybeCode = normalizeLcscCode(effectiveQuery);
        if (maybeCode && /^C\d+$/i.test(maybeCode)) {
          const single = await fetchLcscComponent(maybeCode).catch(() => null);
          setResults(single ? [single] : []);
        } else {
          setResults([]);
        }
      }
    } catch (err: any) {
      console.error("Part & Datasheet search error:", err);
      setErrorMessage(
        err.message ||
          "Search request failed. Use the manual datasheet URL input below."
      );
      setResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handleApplyPart = async (
    part: LcscComponentInfo,
    mode: "full" | "datasheet_only"
  ) => {
    const key = `${part.lcscPartNumber || part.name}_${mode}`;
    setApplyingPartId(key);
    try {
      await onSelectPart(part, mode);
      onClose();
    } finally {
      setApplyingPartId(null);
    }
  };

  const handleApplyManualUrl = async () => {
    const trimmed = manualPdfUrl.trim();
    if (!trimmed) return;
    setIsApplyingManualUrl(true);
    try {
      await onManualDatasheetUrl(trimmed);
      setManualPdfUrl("");
      onClose();
    } finally {
      setIsApplyingManualUrl(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-3xl flex flex-col max-h-[88vh]"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-white/10">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/25 text-cyan-500">
            <Search className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Live Part & Datasheet Lookup
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Search by MPN, component name, or LCSC code to auto-fill specs, footprint & PDF datasheet
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex size-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Search Bar */}
      <div className="p-5 border-b border-slate-200/80 dark:border-white/10 space-y-3">
        <div className="flex gap-2.5 items-center">
          <Input
            mono
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                performSearch(query);
              }
            }}
            placeholder="ATmega328P, NE555, ESP32-S3, LM358, C2040..."
            wrapperClassName="flex-1"
          />
          <GradientPillButton
            variant="primary"
            size="md"
            onClick={() => performSearch(query)}
            disabled={isSearching || !query.trim()}
          >
            {isSearching ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            <span>Search Catalog</span>
          </GradientPillButton>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
          <span>Quick samples:</span>
          {[
            "ATmega328P",
            "NE555",
            "RP2040",
            "STM32F103C8T6",
            "LM358",
            "2N3904",
          ].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => {
                setQuery(sample);
                performSearch(sample);
              }}
              className="px-2.5 py-0.5 rounded-full border border-slate-200 dark:border-white/10 bg-slate-100/80 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 hover:border-cyan-400/50 hover:text-cyan-400 font-mono text-[11px] transition-colors cursor-pointer"
            >
              {sample}
            </button>
          ))}
        </div>
      </div>

      {/* Results List */}
      <div className="flex-1 overflow-y-auto p-5 space-y-3">
        {isSearching ? (
          <div className="space-y-3" aria-label="Loading component results">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="p-4 rounded-xl border border-slate-200 dark:border-white/8 bg-slate-50/50 dark:bg-white/[0.02] animate-pulse flex gap-4"
              >
                <div className="size-16 rounded-xl bg-slate-200 dark:bg-white/10 shrink-0" />
                <div className="flex-1 space-y-2.5">
                  <div className="h-4 w-44 bg-slate-200 dark:bg-white/10 rounded" />
                  <div className="h-3 w-3/4 bg-slate-200 dark:bg-white/10 rounded" />
                  <div className="h-5 w-32 bg-slate-200 dark:bg-white/10 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        ) : errorMessage ? (
          <div className="p-6 rounded-xl border border-amber-500/30 bg-amber-500/10 text-center space-y-2">
            <p className="text-sm font-semibold text-amber-600 dark:text-amber-300">
              {errorMessage}
            </p>
            <p className="text-xs text-slate-500">
              Paste a direct Datasheet PDF URL in the manual fallback bar below.
            </p>
          </div>
        ) : results.length > 0 ? (
          results.map((item, idx) => {
            const fullKey = `${item.lcscPartNumber || item.name}_full`;
            const pdfKey = `${item.lcscPartNumber || item.name}_datasheet_only`;
            const isApplyingFull = applyingPartId === fullKey;
            const isApplyingPdf = applyingPartId === pdfKey;

            return (
              <div
                key={`${item.lcscPartNumber || item.name}_${idx}`}
                className="p-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-[#080d1a]/80 hover:border-cyan-400/50 transition-all flex flex-col sm:flex-row gap-4 items-start sm:items-center"
              >
                <div className="size-16 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden shrink-0">
                  {item.thumbnail ? (
                    <img
                      src={`/api/proxy-download?url=${encodeURIComponent(
                        item.thumbnail
                      )}`}
                      alt={item.name}
                      className="w-full h-full object-contain p-1"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display =
                          "none";
                      }}
                    />
                  ) : (
                    <Cpu className="w-7 h-7 text-slate-400" />
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold font-mono text-slate-900 dark:text-white text-sm truncate">
                      {item.name}
                    </span>
                    {item.manufacturer && (
                      <TechBadge tone="slate">{item.manufacturer}</TechBadge>
                    )}
                    {item.lcscPartNumber && (
                      <TechBadge tone="emerald" mono>
                        {item.lcscPartNumber}
                      </TechBadge>
                    )}
                    {item.unitPrice !== null && (
                      <span className="text-xs font-mono font-bold text-emerald-500">
                        ${item.unitPrice.toFixed(4)}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {item.category && (
                      <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                        <Layers className="w-3 h-3 text-cyan-500" />
                        {item.category}
                        {item.subcategory ? ` › ${item.subcategory}` : ""}
                      </span>
                    )}
                    {item.package && item.package !== "Standard" && (
                      <TechBadge tone="cyan" mono>
                        <PackageIcon className="w-3 h-3" />
                        <span>{item.package}</span>
                      </TechBadge>
                    )}
                    {item.datasheetUrl && (
                      <a
                        href={item.officialDatasheetUrl || item.datasheetUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-rose-500 hover:underline font-semibold"
                      >
                        <FileText className="w-3 h-3" />
                        <span>Preview PDF</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </div>

                  {item.parameters && item.parameters.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {item.parameters.slice(0, 4).map((param, pIdx) => (
                        <span
                          key={pIdx}
                          className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/8 text-slate-600 dark:text-slate-400"
                        >
                          <strong className="text-slate-800 dark:text-slate-200">
                            {param.name}:
                          </strong>{" "}
                          {param.value}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex sm:flex-col gap-2.5 w-full sm:w-52 shrink-0">
                  <GradientPillButton
                    variant="primary"
                    size="sm"
                    disabled={Boolean(applyingPartId)}
                    onClick={() => handleApplyPart(item, "full")}
                    className="flex-1 sm:w-full whitespace-nowrap"
                  >
                    {isApplyingFull ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>Auto-Fill Part & PDF</span>
                  </GradientPillButton>

                  {item.datasheetUrl && (
                    <GradientPillButton
                      variant="secondary"
                      size="sm"
                      disabled={Boolean(applyingPartId)}
                      onClick={() => handleApplyPart(item, "datasheet_only")}
                      className="flex-1 sm:w-full whitespace-nowrap"
                    >
                      {isApplyingPdf ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Download className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      )}
                      <span>Attach PDF Only</span>
                    </GradientPillButton>
                  )}
                </div>
              </div>
            );
          })
        ) : hasSearched ? (
          <div className="py-12 text-center space-y-2">
            <FileText className="w-10 h-10 text-slate-400 opacity-40 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              No catalog matches found for "{query}"
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Try a base MPN (e.g. "LM358") or paste a direct Datasheet PDF URL below.
            </p>
          </div>
        ) : (
          <div className="py-12 text-center space-y-2 text-slate-400">
            <Search className="w-10 h-10 mx-auto opacity-30" />
            <p className="text-sm">
              Enter a component part number or LCSC C-code above.
            </p>
          </div>
        )}
      </div>

      {/* Manual URL Fallback Footer */}
      <div className="p-4 bg-slate-50/80 dark:bg-[#080d1a]/90 border-t border-slate-200/80 dark:border-white/10">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 shrink-0">
            <Link2 className="w-4 h-4 text-cyan-500" />
            <span>Manual PDF URL:</span>
          </div>
          <div className="flex flex-1 gap-2 items-center">
            <Input
              type="url"
              mono
              value={manualPdfUrl}
              onChange={(e) => setManualPdfUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleApplyManualUrl();
                }
              }}
              placeholder="https://example.com/datasheet.pdf"
              className="h-9 text-xs"
              wrapperClassName="flex-1"
            />
            <GradientPillButton
              variant="secondary"
              size="sm"
              onClick={handleApplyManualUrl}
              disabled={isApplyingManualUrl || !manualPdfUrl.trim()}
            >
              {isApplyingManualUrl ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              )}
              <span>Attach URL</span>
            </GradientPillButton>
          </div>
        </div>
      </div>
    </AnimatedModal>
  );
};
