import React, { useState, useEffect, useMemo, useCallback } from "react";
import { motion } from "motion/react";
import {
  Download,
  Zap,
  Printer,
  Loader2,
  RefreshCw,
  FileText,
  Bluetooth,
} from "lucide-react";
import BarcodeGenerator from "react-barcode";
import jsPDF from "jspdf";
import { toJpeg } from "html-to-image";
import { directus } from "../lib/directus";
import { readItems } from "@directus/sdk";
import { toast } from "sonner";
import { FicheroBatchMode } from "../components/FicheroBatchMode";
import { GradientPillButton } from "../components/ui/gradient-pill-button";
import { Input, Select } from "../components/ui/input";
import { Label, LabelInputContainer } from "../components/ui/label";
import { AnimatedPillTabs } from "../components/ui/tabs";
import { TechBadge } from "../components/ui/tech-badge";

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  render() {
    if (this.state.hasError)
      return (
        <div style={{ padding: 20, color: "red", background: "black" }}>
          <pre>CRASH: {this.state.error?.message}</pre>
          <pre>{this.state.error?.stack}</pre>
        </div>
      );
    return this.props.children;
  }
}

export function BatchBarcodes() {
  const [printMode, setPrintMode] = useState<"pdf" | "fichero">("pdf");
  const [ficheroCount, setFicheroCount] = useState(1);
  const [labelsPerPage, setLabelsPerPage] = useState(24);
  const [pages, setPages] = useState(1);
  const [showCutLines, setShowCutLines] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [barcodes, setBarcodes] = useState<string[]>([]);
  const [isCheckingDuplicates, setIsCheckingDuplicates] = useState(false);

  const generateRandomBarcode = () => {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let result = "";
    for (let i = 0; i < 8; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  };

  const generateAndCheckBarcodes = useCallback(async () => {
    setIsCheckingDuplicates(true);
    const totalLabels = printMode === "pdf" ? labelsPerPage * pages : ficheroCount;
    let currentBarcodes = Array.from({ length: totalLabels }, () =>
      generateRandomBarcode()
    );
    let hasDuplicates = true;
    let attempts = 0;
    const maxAttempts = 5;

    while (hasDuplicates && attempts < maxAttempts) {
      attempts++;
      try {
        const seen = new Set<string>();
        let hasInternalDuplicates = false;

        const uniqueSet = new Set(currentBarcodes);
        if (uniqueSet.size !== currentBarcodes.length) {
          hasInternalDuplicates = true;
          currentBarcodes = currentBarcodes.map((code) => {
            let newCode = code;
            while (seen.has(newCode)) {
              newCode = generateRandomBarcode();
            }
            seen.add(newCode);
            return newCode;
          });
        }

        const existingItems = await directus.request(
          readItems("components", {
            filter: {
              barcode: {
                _nnull: true,
              },
            },
            fields: ["barcode"],
            limit: -1,
          })
        );

        const allDbBarcodes = new Set<string>();
        existingItems.forEach((item: any) => {
          if (item.barcode) {
            const codes = item.barcode.split(";").map((b: string) => b.trim());
            codes.forEach((c: string) => allDbBarcodes.add(c));
          }
        });

        const existingBarcodes = new Set<string>();
        currentBarcodes.forEach((code) => {
          if (allDbBarcodes.has(code)) {
            existingBarcodes.add(code);
          }
        });

        if (existingBarcodes.size === 0 && !hasInternalDuplicates) {
          hasDuplicates = false;
        } else {
          hasDuplicates = true;
          if (existingBarcodes.size > 0) {
            currentBarcodes = currentBarcodes.map((code) =>
              existingBarcodes.has(code) ? generateRandomBarcode() : code
            );
          }
        }
      } catch (error) {
        console.error("Error checking duplicates:", error);
        toast.error("Failed to check barcode duplicates");
        break;
      }
    }

    if (attempts >= maxAttempts) {
      toast.warning("Could not guarantee unique barcodes after multiple attempts.");
    }

    setBarcodes(currentBarcodes);
    setIsCheckingDuplicates(false);
  }, [labelsPerPage, pages, printMode, ficheroCount]);

  useEffect(() => {
    generateAndCheckBarcodes();
  }, [generateAndCheckBarcodes]);

  const gridConfig = useMemo(() => {
    if (labelsPerPage === 40)
      return { cols: 4, rows: 10, barcodeWidth: 1, barcodeHeight: 25, fontSize: "10px" };
    if (labelsPerPage === 30)
      return { cols: 3, rows: 10, barcodeWidth: 1.3, barcodeHeight: 35, fontSize: "11px" };
    return { cols: 3, rows: 8, barcodeWidth: 1.4, barcodeHeight: 45, fontSize: "12px" };
  }, [labelsPerPage]);

  const chunkedBarcodes = useMemo(() => {
    const chunks = [];
    for (let i = 0; i < barcodes.length; i += labelsPerPage) {
      chunks.push(barcodes.slice(i, i + labelsPerPage));
    }
    return chunks;
  }, [barcodes, labelsPerPage]);

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    setIsGeneratingPdf(true);
    try {
      const pdf = new jsPDF("p", "mm", "a4");
      const pdfWidth = pdf.internal.pageSize.getWidth();

      const pagesElements = document.querySelectorAll(".print-page");

      for (let i = 0; i < pagesElements.length; i++) {
        const element = pagesElements[i] as HTMLElement;
        const imgData = await toJpeg(element, {
          quality: 0.8,
          pixelRatio: 2,
          backgroundColor: "#ffffff",
        });

        const imgProps = pdf.getImageProperties(imgData);
        const imgHeight = (imgProps.height * pdfWidth) / imgProps.width;

        if (i > 0) {
          pdf.addPage();
        }
        pdf.addImage(imgData, "JPEG", 0, 0, pdfWidth, imgHeight);
      }

      pdf.save("electrostock-barcodes.pdf");
    } catch (error) {
      console.error("Error generating PDF:", error);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const modeSwitcher = (
    <div className="space-y-2.5 mb-6">
      <Label>Print Method</Label>
      <div>
        <AnimatedPillTabs<"pdf" | "fichero">
          layoutId="batch-print-mode"
          value={printMode}
          onChange={setPrintMode}
          className="w-full"
          tabClassName="flex-1"
          options={[
            {
              value: "pdf",
              label: "PDF (A4)",
              icon: <FileText className="w-3.5 h-3.5" />,
            },
            {
              value: "fichero",
              label: "Thermal BLE",
              icon: <Bluetooth className="w-3.5 h-3.5" />,
            },
          ]}
        />
      </div>
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pb-10 print-wrapper">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="flex flex-col lg:flex-row rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/60 dark:bg-[#090e1c]/60 backdrop-blur-xl overflow-hidden min-h-[700px] print-main"
      >
        <style>
          {`
            @media print {
              body, html { height: auto !important; overflow: visible !important; background: white !important; }
              header, aside, .no-print { display: none !important; }
              .print-wrapper { max-width: none !important; padding: 0 !important; margin: 0 !important; }
              .print-main, section, #root, .flex-1 { display: block !important; height: auto !important; overflow: visible !important; padding: 0 !important; margin: 0 !important; background: white !important; border: none !important; border-radius: 0 !important; }
              #print-area { width: 100%; background: white !important; }
              .print-page { page-break-after: always; box-shadow: none !important; border: none !important; margin: 0 !important; padding: 0 !important; min-height: auto !important; }
              .print-page:last-child { page-break-after: auto; }
            }
          `}
        </style>

      {printMode === "pdf" ? (
        <React.Fragment>
          {/* Left Configuration Panel */}
          <aside className="w-full lg:w-80 border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-white/10 bg-white/85 dark:bg-[#090e1c]/90 backdrop-blur-xl p-6 overflow-visible lg:overflow-y-auto shrink-0 no-print">
            <div className="mb-6">
              <div className="flex items-center justify-between gap-2">
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                  Batch Labels
                </h1>
                <TechBadge tone="cyan" mono>
                  {barcodes.length} codes
                </TechBadge>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Generate collision-free 8-char SKU sheets
              </p>
            </div>

            {modeSwitcher}

            <div className="space-y-5">
              <LabelInputContainer>
                <Label htmlFor="labels-per-page">Labels Per A4 Sheet</Label>
                <Select
                  id="labels-per-page"
                  mono
                  value={labelsPerPage}
                  onChange={(e) => setLabelsPerPage(Number(e.target.value))}
                >
                  <option value={24}>24 (3 × 8)</option>
                  <option value={30}>30 (3 × 10)</option>
                  <option value={40}>40 (4 × 10)</option>
                </Select>
              </LabelInputContainer>

              <LabelInputContainer>
                <Label htmlFor="num-pages">Number of Pages</Label>
                <Input
                  id="num-pages"
                  mono
                  min="1"
                  type="number"
                  value={pages}
                  onChange={(e) =>
                    setPages(Math.max(1, Number(e.target.value)))
                  }
                />
              </LabelInputContainer>

              <label
                htmlFor="cut-lines"
                className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] hover:border-cyan-400/40 transition-colors cursor-pointer select-none"
              >
                <input
                  type="checkbox"
                  id="cut-lines"
                  checked={showCutLines}
                  onChange={(e) => setShowCutLines(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-cyan-500 focus:ring-cyan-400 accent-cyan-500 cursor-pointer"
                />
                <span className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Show Cut Lines (Dashed)
                </span>
              </label>

              <div className="pt-3 space-y-2.5">
                <GradientPillButton
                  variant="secondary"
                  size="md"
                  onClick={generateAndCheckBarcodes}
                  disabled={isCheckingDuplicates}
                  className="w-full"
                >
                  {isCheckingDuplicates ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>
                    {isCheckingDuplicates ? "Checking..." : "Regenerate Labels"}
                  </span>
                </GradientPillButton>

                <GradientPillButton
                  variant="secondary"
                  size="md"
                  onClick={handlePrint}
                  className="w-full"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Sheet</span>
                </GradientPillButton>

                <GradientPillButton
                  variant="primary"
                  size="lg"
                  onClick={handleDownloadPdf}
                  disabled={isGeneratingPdf}
                  className="w-full"
                >
                  {isGeneratingPdf ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>
                    {isGeneratingPdf ? "Generating PDF..." : "Download PDF"}
                  </span>
                </GradientPillButton>
              </div>
            </div>
          </aside>

          {/* Main Preview Area — White A4 sheet preserved 100% for jsPDF / Print */}
          <section className="flex-1 min-w-0 p-4 lg:p-8 overflow-auto">
            <div className="w-full min-w-max mx-auto flex flex-col items-center">
              <div className="flex items-center justify-between mb-6 no-print w-full max-w-[794px]">
                <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <Zap className="w-4 h-4 text-cyan-500" />
                  <span>Print Preview (A4 Sheet)</span>
                </h3>
                <TechBadge tone="slate" mono>
                  210 × 297 mm
                </TechBadge>
              </div>

              <div
                id="print-area"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "2rem",
                  alignItems: "center",
                }}
              >
                {chunkedBarcodes.map((pageBarcodes, pageIndex) => (
                  <div
                    key={pageIndex}
                    className="print-page"
                    style={{
                      width: "794px",
                      height: "1123px",
                      backgroundColor: "#ffffff",
                      boxShadow: "0 20px 45px -12px rgba(0, 0, 0, 0.35)",
                      boxSizing: "border-box",
                      padding: "38px",
                    }}
                  >
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: `repeat(${gridConfig.cols}, 1fr)`,
                        gridTemplateRows: `repeat(${gridConfig.rows}, 1fr)`,
                        gap: showCutLines ? "0px" : "15px",
                        height: "100%",
                        width: "100%",
                      }}
                    >
                      {pageBarcodes.map((barcode, idx) => (
                        <div
                          key={idx}
                          style={{
                            border: showCutLines
                              ? "0.5px dashed #94a3b8"
                              : "1px solid #cbd5e1",
                            padding: "10px",
                            borderRadius: showCutLines ? "0px" : "8px",
                            display: "flex",
                            flexDirection: "column",
                            justifyContent: "center",
                            backgroundColor: "#ffffff",
                            overflow: "hidden",
                            boxSizing: "border-box",
                            margin: showCutLines ? "-0.25px" : "0px",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "flex-start",
                              marginBottom: "8px",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "4px",
                              }}
                            >
                              <Zap size={12} color="#f97316" />
                              <span
                                style={{
                                  fontSize: "8px",
                                  fontWeight: 900,
                                  textTransform: "uppercase",
                                  letterSpacing: "0.1em",
                                  color: "#94a3b8",
                                }}
                              >
                                ElectroStock
                              </span>
                            </div>
                            <span
                              style={{
                                fontSize: "8px",
                                fontFamily: "monospace",
                                color: "#64748b",
                              }}
                            >
                              v2.4.0
                            </span>
                          </div>
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "center",
                              justifyContent: "center",
                              flex: 1,
                            }}
                          >
                            <div
                              style={{
                                width: "100%",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                backgroundColor: "#ffffff",
                              }}
                            >
                              <BarcodeGenerator
                                value={barcode}
                                height={gridConfig.barcodeHeight}
                                displayValue={false}
                                background="transparent"
                                width={gridConfig.barcodeWidth}
                                margin={0}
                              />
                            </div>
                            <div
                              style={{
                                textAlign: "center",
                                fontSize: gridConfig.fontSize,
                                fontFamily: "monospace",
                                marginTop: "8px",
                                letterSpacing: "0.1em",
                                fontWeight: "bold",
                                color: "#0f172a",
                              }}
                            >
                              {barcode}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </React.Fragment>
      ) : (
        <ErrorBoundary>
          <FicheroBatchMode
            barcodes={barcodes}
            headerComponent={
              <React.Fragment>
                <div className="mb-6">
                  <div className="flex items-center justify-between gap-2">
                    <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                      Batch Labels
                    </h1>
                    <TechBadge tone="cyan" mono>
                      {barcodes.length} codes
                    </TechBadge>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Configure Web Bluetooth thermal tickets
                  </p>
                </div>
                {modeSwitcher}
              </React.Fragment>
            }
            generateControls={
              <div className="space-y-3">
                <LabelInputContainer>
                  <Label htmlFor="fichero-count">
                    Number of labels to generate
                  </Label>
                  <Input
                    id="fichero-count"
                    mono
                    min="1"
                    type="number"
                    value={ficheroCount}
                    onChange={(e) =>
                      setFicheroCount(Math.max(1, Number(e.target.value)))
                    }
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    For exact duplicates, adjust copies in the printer panel instead.
                  </p>
                </LabelInputContainer>

                <GradientPillButton
                  variant="secondary"
                  size="md"
                  onClick={generateAndCheckBarcodes}
                  disabled={isCheckingDuplicates}
                  className="w-full"
                >
                  {isCheckingDuplicates ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>
                    {isCheckingDuplicates
                      ? "Checking..."
                      : "Generate New Identifiers"}
                  </span>
                </GradientPillButton>
              </div>
            }
          />
        </ErrorBoundary>
      )}
      </motion.div>
    </div>
  );
}
