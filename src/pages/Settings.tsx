import { useState, useEffect, useRef } from "react";
import { motion } from "motion/react";
import {
  Save,
  Server,
  AlertTriangle,
  Loader2,
  Settings as SettingsIcon,
  Database,
  Bot,
  Moon,
  Sun,
  Palette,
  Coins,
  Sparkles,
  Archive,
  Download,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { directus, Component } from "../lib/directus";
import { readItems } from "@directus/sdk";
import { BatchAutoPricingModal } from "../components/BatchAutoPricingModal";
import { CardSpotlight } from "../components/ui/card-spotlight";
import { GradientPillButton } from "../components/ui/gradient-pill-button";
import { Input, Select } from "../components/ui/input";
import { Label, LabelInputContainer } from "../components/ui/label";
import { AnimatedPillTabs } from "../components/ui/tabs";
import { TechBadge } from "../components/ui/tech-badge";

export function Settings() {
  const [settings, setSettings] = useState({
    directusUrl: "",
    criticalStockThreshold: 10,
    enableAiSuggestions: true,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [theme, setTheme] = useState(
    () => localStorage.getItem("electrostock-theme") || "modern"
  );
  const [colorMode, setColorMode] = useState<"dark" | "light">(() =>
    document.documentElement.classList.contains("dark") ? "dark" : "light"
  );
  const [isPricingModalOpen, setIsPricingModalOpen] = useState(false);
  const [pricingComponents, setPricingComponents] = useState<Component[]>([]);
  const [isLoadingPricingData, setIsLoadingPricingData] = useState(false);

  // Full ZIP Backup Export/Import State
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isImportingBackup, setIsImportingBackup] = useState(false);
  const [importMode, setImportMode] = useState<"replace" | "merge">("replace");
  const [exportProgress, setExportProgress] = useState<{
    status: "running" | "done" | "error";
    message: string;
    processedFiles: number;
    totalFiles: number;
    percent: number;
    bytes: number;
  } | null>(null);
  const [importProgress, setImportProgress] = useState<{
    status: "running" | "done" | "error";
    message: string;
    processedFiles: number;
    totalFiles: number;
    percent: number;
  } | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);
  const exportPollRef = useRef<number | null>(null);
  const importPollRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (exportPollRef.current !== null) window.clearInterval(exportPollRef.current);
      if (importPollRef.current !== null) window.clearInterval(importPollRef.current);
    };
  }, []);

  const formatBytes = (bytes: number) => {
    if (!bytes || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    let size = bytes;
    let idx = 0;
    while (size >= 1024 && idx < units.length - 1) {
      size /= 1024;
      idx++;
    }
    return `${size.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
  };

  const handleExportBackup = async () => {
    if (exportPollRef.current !== null) {
      window.clearInterval(exportPollRef.current);
      exportPollRef.current = null;
    }
    setIsExportingBackup(true);
    setExportProgress({
      status: "running",
      message: "Starting backup export...",
      processedFiles: 0,
      totalFiles: 0,
      percent: 0,
      bytes: 0,
    });

    try {
      const startRes = await fetch("/api/backup/export/start", { method: "POST" });
      const startData = await startRes.json().catch(() => ({}));
      if (!startRes.ok || !startData.jobId) {
        throw new Error(startData.error || `Export failed (${startRes.status})`);
      }

      const jobId: string = startData.jobId;

      await new Promise<void>((resolve, reject) => {
        const poll = async () => {
          try {
            const statusRes = await fetch(`/api/backup/export/${encodeURIComponent(jobId)}/status`);
            const data = await statusRes.json().catch(() => ({}));
            if (!statusRes.ok) {
              throw new Error(data.error || `Status check failed (${statusRes.status})`);
            }

            setExportProgress({
              status: data.status,
              message: data.message || "Working...",
              processedFiles: Number(data.processedFiles || 0),
              totalFiles: Number(data.totalFiles || 0),
              percent: Number(data.percent || 0),
              bytes: Number(data.bytes || 0),
            });

            if (data.status === "done") {
              if (exportPollRef.current !== null) {
                window.clearInterval(exportPollRef.current);
                exportPollRef.current = null;
              }
              const a = document.createElement("a");
              const dateStr = new Date().toISOString().slice(0, 10);
              a.href = `/api/backup/export/${encodeURIComponent(jobId)}/download`;
              a.download = `electrostock-backup-${dateStr}.zip`;
              document.body.appendChild(a);
              a.click();
              a.remove();

              const c = data.counts;
              if (c) {
                toast.success(
                  `Backup exported: ${c.components} components, ${c.boxes} boxes, ${c.files} files/images (${formatBytes(data.bytes || 0)})`
                );
              } else {
                toast.success("Full backup (.zip) downloaded successfully");
              }
              resolve();
            } else if (data.status === "error") {
              if (exportPollRef.current !== null) {
                window.clearInterval(exportPollRef.current);
                exportPollRef.current = null;
              }
              reject(new Error(data.error || data.message || "Failed to export backup"));
            }
          } catch (err) {
            if (exportPollRef.current !== null) {
              window.clearInterval(exportPollRef.current);
              exportPollRef.current = null;
            }
            reject(err);
          }
        };

        void poll();
        exportPollRef.current = window.setInterval(poll, 400);
      });
    } catch (err: any) {
      console.error("Backup export failed:", err);
      setExportProgress((prev) =>
        prev ? { ...prev, status: "error", message: err.message || "Failed to export backup" } : null
      );
      toast.error(err.message || "Failed to export backup");
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleImportFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (
      importMode === "replace" &&
      !window.confirm(
        "Replace mode will delete all existing components, categories, packages, boxes, and files before restoring from this .zip backup. Continue?"
      )
    ) {
      return;
    }

    if (importPollRef.current !== null) {
      window.clearInterval(importPollRef.current);
      importPollRef.current = null;
    }

    setIsImportingBackup(true);
    setImportProgress({
      status: "running",
      message: `Uploading ${file.name} (${formatBytes(file.size)})...`,
      processedFiles: 0,
      totalFiles: 0,
      percent: 1,
    });

    try {
      const formData = new FormData();
      formData.append("mode", importMode);
      formData.append("backup", file);

      const startRes = await fetch("/api/backup/import/start", {
        method: "POST",
        body: formData,
      });
      const startData = await startRes.json().catch(() => ({}));
      if (!startRes.ok || !startData.jobId) {
        throw new Error(startData.error || `Import failed (${startRes.status})`);
      }

      const jobId: string = startData.jobId;

      await new Promise<void>((resolve, reject) => {
        const poll = async () => {
          try {
            const statusRes = await fetch(`/api/backup/import/${encodeURIComponent(jobId)}/status`);
            const data = await statusRes.json().catch(() => ({}));
            if (!statusRes.ok) {
              throw new Error(data.error || `Status check failed (${statusRes.status})`);
            }

            setImportProgress({
              status: data.status,
              message: data.message || "Restoring...",
              processedFiles: Number(data.processedFiles || 0),
              totalFiles: Number(data.totalFiles || 0),
              percent: Number(data.percent || 0),
            });

            if (data.status === "done") {
              if (importPollRef.current !== null) {
                window.clearInterval(importPollRef.current);
                importPollRef.current = null;
              }
              const c = data.counts || {};
              toast.success(
                `Backup restored (${data.mode}): ${c.components ?? 0} components, ${c.boxes ?? 0} boxes, ${c.files ?? 0} files/images`
              );
              if (Array.isArray(data.warnings) && data.warnings.length > 0) {
                toast.warning(
                  `${data.warnings.length} warning(s) during import. Check server logs for details.`
                );
              }
              resolve();
            } else if (data.status === "error") {
              if (importPollRef.current !== null) {
                window.clearInterval(importPollRef.current);
                importPollRef.current = null;
              }
              reject(new Error(data.error || data.message || "Failed to import backup"));
            }
          } catch (err) {
            if (importPollRef.current !== null) {
              window.clearInterval(importPollRef.current);
              importPollRef.current = null;
            }
            reject(err);
          }
        };

        void poll();
        importPollRef.current = window.setInterval(poll, 400);
      });
    } catch (err: any) {
      console.error("Backup import failed:", err);
      setImportProgress((prev) =>
        prev ? { ...prev, status: "error", message: err.message || "Failed to import backup" } : null
      );
      toast.error(err.message || "Failed to import backup");
    } finally {
      setIsImportingBackup(false);
    }
  };

  const handleOpenAutoPricing = async () => {
    try {
      setIsLoadingPricingData(true);
      const data = await directus.request(
        readItems("components", {
          fields: ["*", "type.*", "package.*", "location.*"] as any,
          limit: -1,
          sort: ["-id"],
        })
      );
      setPricingComponents(data as unknown as Component[]);
      setIsPricingModalOpen(true);
    } catch (err) {
      console.error("Failed to fetch components for auto-pricing:", err);
      toast.error("Failed to load components for auto-pricing");
    } finally {
      setIsLoadingPricingData(false);
    }
  };

  useEffect(() => {
    fetch("/api/settings")
      .then((res) => res.json())
      .then((data) => {
        setSettings(data);
        setIsLoading(false);
      })
      .catch((err) => {
        console.error(err);
        toast.error("Failed to load settings");
        setIsLoading(false);
      });
  }, []);

  const handleColorModeChange = (nextMode: "dark" | "light") => {
    setColorMode(nextMode);
    localStorage.setItem("electrostock-color-mode", nextMode);
    document.documentElement.classList.toggle("dark", nextMode === "dark");
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      if (!res.ok) throw new Error("Failed to save");
      toast.success("Settings saved successfully. Restarting app...");

      // Call restart endpoint
      await fetch("/api/restart", { method: "POST" });
    } catch (error) {
      console.error(error);
      toast.error("Failed to save settings");
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center py-24">
        <Loader2 className="w-8 h-8 animate-spin text-cyan-500" />
      </div>
    );
  }

  return (
    <motion.main
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="flex-1 max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-3">
            <span className="size-10 rounded-xl bg-gradient-to-br from-cyan-500/20 to-indigo-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-600 dark:text-cyan-300">
              <SettingsIcon className="w-5 h-5" />
            </span>
            <span>System Settings</span>
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">
            Configure workspace appearance, Directus backend connection, stock thresholds, and Gemini AI enrichment.
          </p>
        </div>

        <TechBadge tone="cyan" mono dot>
          ElectroStock v2.4
        </TechBadge>
      </div>

      <div className="space-y-5">
        {/* Appearance Settings */}
        <CardSpotlight className="p-0">
          <div className="px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="size-9 rounded-xl bg-indigo-500/15 border border-indigo-400/25 flex items-center justify-center text-indigo-500 dark:text-indigo-300">
                <Palette className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Appearance & Color Mode
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Switch between Hardware Lab Dark and Clean Daylight surfaces.
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
            <LabelInputContainer>
              <Label>Interface Color Mode</Label>
              <div className="pt-1">
                <AnimatedPillTabs<"dark" | "light">
                  layoutId="settings-color-mode"
                  value={colorMode}
                  onChange={handleColorModeChange}
                  options={[
                    {
                      value: "dark",
                      label: "Dark Lab",
                      icon: <Moon className="w-3.5 h-3.5" />,
                    },
                    {
                      value: "light",
                      label: "Light Daylight",
                      icon: <Sun className="w-3.5 h-3.5" />,
                    },
                  ]}
                />
              </div>
            </LabelInputContainer>

            <LabelInputContainer>
              <Label htmlFor="accent-theme">Accent Profile</Label>
              <Select
                id="accent-theme"
                value={theme}
                onChange={(e) => {
                  const newTheme = e.target.value;
                  setTheme(newTheme);
                  localStorage.setItem("electrostock-theme", newTheme);
                  document.documentElement.setAttribute("data-theme", newTheme);
                }}
              >
                <option value="modern">Modern Precision (Default)</option>
                <option value="neon">Neon Cyber</option>
                <option value="retro">Retro Amber</option>
              </Select>
            </LabelInputContainer>
          </div>
        </CardSpotlight>

        {/* Database Settings */}
        <CardSpotlight className="p-0">
          <div className="px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex items-center gap-3">
            <div className="size-9 rounded-xl bg-cyan-500/15 border border-cyan-400/25 flex items-center justify-center text-cyan-600 dark:text-cyan-300">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Directus Database Endpoint
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Primary API endpoint used by the proxy and SDK client.
              </p>
            </div>
          </div>

          <div className="p-6 space-y-3">
            <LabelInputContainer>
              <Label htmlFor="directus-url">Directus Instance URL</Label>
              <Input
                id="directus-url"
                type="url"
                mono
                value={settings.directusUrl}
                onChange={(e) =>
                  setSettings({ ...settings, directusUrl: e.target.value })
                }
                placeholder="https://your-directus-instance.com"
              />
            </LabelInputContainer>

            <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                Updating the Directus URL restarts the Express proxy and reloads connection state.
              </span>
            </div>
          </div>
        </CardSpotlight>

        {/* Inventory Settings */}
        <CardSpotlight className="p-0">
          <div className="px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex items-center gap-3">
            <div className="size-9 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-600 dark:text-emerald-300">
              <Server className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Inventory Thresholds
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Control low-stock alerts on Dashboard and Inventory cards.
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="max-w-sm">
              <LabelInputContainer>
                <Label htmlFor="critical-threshold">
                  Critical Stock Threshold
                </Label>
                <Input
                  id="critical-threshold"
                  type="number"
                  min="0"
                  mono
                  value={settings.criticalStockThreshold}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      criticalStockThreshold: Number(e.target.value),
                    })
                  }
                />
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Components strictly below this quantity trigger Low Stock badges.
                </p>
              </LabelInputContainer>
            </div>
          </div>
        </CardSpotlight>

        {/* AI Settings */}
        <CardSpotlight className="p-0">
          <div className="px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex items-center gap-3">
            <div className="size-9 rounded-xl bg-purple-500/15 border border-purple-400/25 flex items-center justify-center text-purple-600 dark:text-purple-300">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Gemini AI Assistant
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Automated datasheet parsing, category matching, and keyword enrichment.
              </p>
            </div>
          </div>

          <div className="p-6">
            <label className="flex items-start gap-3.5 p-4 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] hover:border-cyan-400/40 transition-colors cursor-pointer select-none">
              <input
                type="checkbox"
                checked={settings.enableAiSuggestions}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    enableAiSuggestions: e.target.checked,
                  })
                }
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-cyan-500 focus:ring-cyan-400 accent-cyan-500"
              />
              <div>
                <span className="text-sm font-bold text-slate-900 dark:text-white block">
                  Enable AI Component Suggestions
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 block">
                  Allow Gemini AI to extract specifications from PDF datasheets, propose categories/footprints, and enrich LCSC imports.
                </span>
              </div>
            </label>
          </div>
        </CardSpotlight>

        {/* Stock Valuation & Auto-Pricing Tool */}
        <CardSpotlight className="p-0">
          <div className="px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="size-9 rounded-xl bg-blue-500/15 border border-blue-400/25 flex items-center justify-center text-blue-500 dark:text-blue-300">
                <Coins className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Stock Valuation & Auto-Pricing
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Batch-estimate unit prices for components missing pricing data using LCSC and Gemini AI.
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-xl">
              Scans your inventory for unpriced SKUs, queries distributor pricing tiers, and updates Directus in bulk.
            </p>
            <GradientPillButton
              variant="secondary"
              size="md"
              onClick={handleOpenAutoPricing}
              disabled={isLoadingPricingData}
              className="shrink-0"
            >
              {isLoadingPricingData ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4 text-blue-500" />
              )}
              <span>
                {isLoadingPricingData ? "Loading SKUs..." : "Launch Auto-Price Stock"}
              </span>
            </GradientPillButton>
          </div>
        </CardSpotlight>

        {/* Full Database & Files Backup (.zip) */}
        <CardSpotlight className="p-0">
          <div className="px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="size-9 rounded-xl bg-amber-500/15 border border-amber-400/25 flex items-center justify-center text-amber-600 dark:text-amber-300">
                <Archive className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Full Database & Files Backup (.zip)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Export or restore all components, boxes, categories, packages, images, datasheets, and attachments.
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <div className="pb-5 border-b border-slate-200/70 dark:border-white/10 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Export Complete Archive
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl">
                    Packages the entire database (tables & relations) together with every stored image, PDF datasheet, and attachment into a single portable .zip file.
                  </p>
                </div>
                <GradientPillButton
                  variant="secondary"
                  size="md"
                  onClick={handleExportBackup}
                  disabled={isExportingBackup || isImportingBackup}
                  className="shrink-0"
                >
                  {isExportingBackup ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4 text-cyan-500" />
                  )}
                  <span>
                    {isExportingBackup
                      ? `Exporting ${exportProgress?.percent ?? 0}%...`
                      : "Export Full Backup (.zip)"}
                  </span>
                </GradientPillButton>
              </div>

              {exportProgress && (
                <div className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span
                      className={
                        exportProgress.status === "error"
                          ? "font-medium text-rose-600 dark:text-rose-400 truncate"
                          : "font-medium text-slate-700 dark:text-slate-200 truncate"
                      }
                    >
                      {exportProgress.message}
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                      {exportProgress.totalFiles > 0 && (
                        <span className="mr-2">
                          {exportProgress.processedFiles}/{exportProgress.totalFiles} files
                        </span>
                      )}
                      {exportProgress.bytes > 0 && (
                        <span className="mr-2">{formatBytes(exportProgress.bytes)}</span>
                      )}
                      <span className="font-bold text-cyan-600 dark:text-cyan-400">
                        {exportProgress.percent}%
                      </span>
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden">
                    <div
                      className={
                        exportProgress.status === "error"
                          ? "h-full rounded-full bg-rose-500 transition-all duration-300"
                          : exportProgress.status === "done"
                          ? "h-full rounded-full bg-emerald-500 transition-all duration-300"
                          : "h-full rounded-full bg-gradient-to-r from-cyan-500 to-blue-500 transition-all duration-300"
                      }
                      style={{ width: `${Math.min(100, Math.max(2, exportProgress.percent))}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Import / Restore Archive
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl">
                    Restore a previously exported .zip archive including all records and media files.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="radio"
                        name="backup-import-mode"
                        value="replace"
                        checked={importMode === "replace"}
                        onChange={() => setImportMode("replace")}
                        className="accent-cyan-500"
                      />
                      <span>Replace existing database (clean restore)</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="radio"
                        name="backup-import-mode"
                        value="merge"
                        checked={importMode === "merge"}
                        onChange={() => setImportMode("merge")}
                        className="accent-cyan-500"
                      />
                      <span>Merge with existing records</span>
                    </label>
                  </div>
                </div>

                <input
                  ref={backupFileInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  onChange={handleImportFileSelected}
                  className="hidden"
                />
                <GradientPillButton
                  variant="primary"
                  size="md"
                  onClick={() => backupFileInputRef.current?.click()}
                  disabled={isImportingBackup || isExportingBackup}
                  className="shrink-0"
                >
                  {isImportingBackup ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>
                    {isImportingBackup
                      ? `Importing ${importProgress?.percent ?? 0}%...`
                      : "Import Backup (.zip)"}
                  </span>
                </GradientPillButton>
              </div>

              {importProgress && (
                <div className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span
                      className={
                        importProgress.status === "error"
                          ? "font-medium text-rose-600 dark:text-rose-400 truncate"
                          : "font-medium text-slate-700 dark:text-slate-200 truncate"
                      }
                    >
                      {importProgress.message}
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                      {importProgress.totalFiles > 0 && (
                        <span className="mr-2">
                          {importProgress.processedFiles}/{importProgress.totalFiles} files
                        </span>
                      )}
                      <span className="font-bold text-blue-600 dark:text-blue-400">
                        {importProgress.percent}%
                      </span>
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden">
                    <div
                      className={
                        importProgress.status === "error"
                          ? "h-full rounded-full bg-rose-500 transition-all duration-300"
                          : importProgress.status === "done"
                          ? "h-full rounded-full bg-emerald-500 transition-all duration-300"
                          : "h-full rounded-full bg-gradient-to-r from-blue-500 to-indigo-500 transition-all duration-300"
                      }
                      style={{ width: `${Math.min(100, Math.max(2, importProgress.percent))}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </CardSpotlight>

        {/* Save Bar */}
        <div className="flex justify-end pt-2">
          <GradientPillButton
            variant="primary"
            size="lg"
            onClick={handleSave}
            disabled={isSaving}
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>{isSaving ? "Saving..." : "Save Settings"}</span>
          </GradientPillButton>
        </div>
      </div>

      <BatchAutoPricingModal
        isOpen={isPricingModalOpen}
        onClose={() => setIsPricingModalOpen(false)}
        initialComponents={pricingComponents}
      />
    </motion.main>
  );
}
