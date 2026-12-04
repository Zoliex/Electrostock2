import { useState, useEffect } from "react";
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
} from "lucide-react";
import { toast } from "sonner";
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
    </motion.main>
  );
}
