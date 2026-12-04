import { Link, useNavigate } from "react-router-dom";
import {
  Download,
  Plus,
  Layers,
  Package,
  Warehouse,
  AlertTriangle,
  ClipboardList,
  Cpu,
  BarChart3,
  BellRing,
  AlertCircle,
  Loader2,
  Coins,
  ArrowUpRight,
  Activity,
  MapPin,
} from "lucide-react";
import { useEffect, useState, useMemo } from "react";
import { motion } from "motion/react";
import { directus, Component, ComponentPackage, getFileUrl } from "../lib/directus";
import { readItems } from "@directus/sdk";
import { BentoGrid } from "../components/ui/bento-grid";
import { CardSpotlight } from "../components/ui/card-spotlight";
import {
  GradientPillLink,
  HoverBorderGradientButton,
} from "../components/ui/gradient-pill-button";
import { TechBadge } from "../components/ui/tech-badge";

interface CategoryChartItem {
  id?: number;
  name: string;
  count: number;
  units: number;
  value: number;
  percentage: number;
}

export function Dashboard() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    totalSkus: 0,
    totalUnits: 0,
    totalBoxes: 0,
    criticalStock: 0,
    outOfStock: 0,
    healthyStock: 0,
    criticalThreshold: 10,
    totalStockValue: 0,
    pricedSkus: 0,
    unpricedSkus: 0,
    pricedPercentage: 0,
  });
  const [recentComponents, setRecentComponents] = useState<Component[]>([]);
  const [allItems, setAllItems] = useState<Component[]>([]);
  const [categoryStats, setCategoryStats] = useState<CategoryChartItem[]>([]);
  const [lowStockComponents, setLowStockComponents] = useState<Component[]>([]);
  const [chartMetric, setChartMetric] = useState<"count" | "value">("count");
  const [hoveredCat, setHoveredCat] = useState<string | null>(null);

  const fetchData = async () => {
    try {
      setLoading(true);

      let criticalThreshold = 10;
      try {
        const settingsRes = await fetch("/api/settings");
        if (settingsRes.ok) {
          const settingsData = await settingsRes.json();
          if (settingsData.criticalStockThreshold !== undefined) {
            criticalThreshold = settingsData.criticalStockThreshold;
          }
        }
      } catch (e) {
        console.error("Failed to fetch settings", e);
      }

      const [components, , boxes] = await Promise.all([
        directus.request(
          readItems("components", {
            fields: ["*", "type.*", "package.*", "location.*"] as any,
            limit: -1,
            sort: ["-id"],
          })
        ) as unknown as Promise<Component[]>,
        directus.request(
          readItems("components_types", {
            limit: -1,
          })
        ),
        directus.request(
          readItems("boxes", {
            limit: -1,
            fields: ["id"],
          })
        ),
      ]);

      setAllItems(components as Component[]);

      const totalSkus = components.length;
      const totalUnits = components.reduce(
        (sum, item) => sum + (item.quantity_available || 0),
        0
      );
      const totalBoxes = boxes.length;

      const outOfStockItems = components.filter(
        (c) => (c.quantity_available || 0) === 0
      );
      const lowStock = components.filter(
        (c) => (c.quantity_available || 0) <= criticalThreshold
      );
      const lowOnlyCount = lowStock.length - outOfStockItems.length;
      const healthyStock = Math.max(0, totalSkus - lowStock.length);

      let totalStockValue = 0;
      let pricedSkus = 0;

      components.forEach((c) => {
        const unitPrice = Number(c.price);
        const qty = Number(c.quantity_available) || 0;
        if (
          c.price !== null &&
          c.price !== undefined &&
          !isNaN(unitPrice) &&
          unitPrice > 0
        ) {
          pricedSkus++;
          totalStockValue += unitPrice * qty;
        }
      });

      const unpricedSkus = totalSkus - pricedSkus;
      const pricedPercentage =
        totalSkus > 0 ? Math.round((pricedSkus / totalSkus) * 100) : 0;

      setMetrics({
        totalSkus,
        totalUnits,
        totalBoxes: parseInt(totalBoxes as any, 10) || 0,
        criticalStock: lowOnlyCount,
        outOfStock: outOfStockItems.length,
        healthyStock,
        criticalThreshold,
        totalStockValue,
        pricedSkus,
        unpricedSkus,
        pricedPercentage,
      });

      setRecentComponents(components.slice(0, 6));
      setLowStockComponents(lowStock.slice(0, 4));

      const typeCounts: Record<
        string,
        { count: number; units: number; value: number; id?: number }
      > = {};
      components.forEach((c) => {
        const typeObj =
          typeof c.type === "object" && c.type !== null ? c.type : null;
        const typeName = typeObj ? typeObj.name : "Uncategorized";
        if (!typeCounts[typeName]) {
          typeCounts[typeName] = {
            count: 0,
            units: 0,
            value: 0,
            id: typeObj?.id,
          };
        }
        const qty = Number(c.quantity_available) || 0;
        const price = Number(c.price) || 0;
        typeCounts[typeName].count += 1;
        typeCounts[typeName].units += qty;
        typeCounts[typeName].value += qty * price;
      });

      const stats = Object.entries(typeCounts)
        .map(([name, info]) => ({
          id: info.id,
          name,
          count: info.count,
          units: info.units,
          value: info.value,
          percentage:
            totalSkus > 0 ? Math.round((info.count / totalSkus) * 100) : 0,
        }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 6);

      setCategoryStats(stats);
    } catch (error) {
      console.error("Error fetching dashboard data:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const maxChartVal = useMemo(() => {
    if (categoryStats.length === 0) return 1;
    const max = Math.max(
      ...categoryStats.map((s) => (chartMetric === "value" ? s.value : s.count))
    );
    return max > 0 ? max : 1;
  }, [categoryStats, chartMetric]);

  // Stock health donut SVG geometry
  const donutSegments = useMemo(() => {
    const total = Math.max(1, metrics.totalSkus);
    const radius = 50;
    const circumference = 2 * Math.PI * radius;

    const healthyPct = metrics.healthyStock / total;
    const lowPct = metrics.criticalStock / total;
    const emptyPct = metrics.outOfStock / total;

    const healthyLen = healthyPct * circumference;
    const lowLen = lowPct * circumference;
    const emptyLen = emptyPct * circumference;

    return {
      radius,
      circumference,
      healthyLen,
      lowLen,
      emptyLen,
      healthyOffset: 0,
      lowOffset: -healthyLen,
      emptyOffset: -(healthyLen + lowLen),
    };
  }, [metrics]);

  const handleExport = () => {
    if (allItems.length === 0) return;

    const headers = [
      "ID",
      "Name",
      "Category",
      "Quantity",
      "Unit Price (€)",
      "Total Value (€)",
      "Location",
      "Description",
    ];
    const csvContent = [
      headers.join(","),
      ...allItems.map((comp) => {
        const categoryName =
          typeof comp.type === "object" && comp.type ? comp.type.name : "";
        const locationName =
          typeof comp.location === "object" && comp.location
            ? comp.location.name
            : "";
        const unitPrice =
          comp.price !== null && comp.price !== undefined
            ? Number(comp.price)
            : 0;
        const totalVal = unitPrice * (Number(comp.quantity_available) || 0);

        return [
          comp.id,
          `"${comp.name.replace(/"/g, '""')}"`,
          `"${categoryName.replace(/"/g, '""')}"`,
          comp.quantity_available,
          unitPrice > 0 ? unitPrice.toFixed(4) : "",
          totalVal > 0 ? totalVal.toFixed(2) : "",
          `"${locationName.replace(/"/g, '""')}"`,
          `"${(comp.description || "").replace(/"/g, '""')}"`,
        ].join(",");
      }),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `inventory_export_${new Date().toISOString().split("T")[0]}.csv`
    );
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center min-h-[520px] gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
        <span className="text-xs font-mono text-slate-400">
          Syncing component telemetry...
        </span>
      </div>
    );
  }

  return (
    <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8">
      {/* Header & Action Pills */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-4 mb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Inventory Overview
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Real-time stock levels, component valuation, and storage box telemetry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <HoverBorderGradientButton onClick={handleExport}>
            <Download className="w-4 h-4 text-blue-500" />
            <span>Export CSV</span>
          </HoverBorderGradientButton>

          <GradientPillLink to="/inventory/add" variant="primary" size="md">
            <Plus className="w-4 h-4" />
            <span>New Component</span>
          </GradientPillLink>
        </div>
      </div>

      {/* Top KPI Bento Grid */}
      <BentoGrid className="mb-7">
        {/* Clean Total Stock Valuation Card (No glowing BackgroundGradient) */}
        <CardSpotlight className="md:col-span-6 lg:col-span-4 p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                Total Stock Valuation
              </span>
              <div className="flex size-9 items-center justify-center rounded-xl border border-blue-500/25 bg-blue-500/10 text-blue-500 dark:text-blue-400">
                <Coins className="w-4 h-4" />
              </div>
            </div>
            <p className="text-3xl sm:text-4xl font-black font-mono tracking-tight text-slate-900 dark:text-white truncate">
              {metrics.totalStockValue.toLocaleString("en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}{" "}
              <span className="text-blue-500 dark:text-blue-400">€</span>
            </p>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-slate-500 dark:text-slate-400">
                {metrics.pricedSkus}/{metrics.totalSkus} SKUs priced ({metrics.pricedPercentage}%)
              </span>
              {metrics.unpricedSkus > 0 && (
                <Link
                  to="/settings"
                  className="font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {metrics.unpricedSkus} unpriced →
                </Link>
              )}
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${metrics.pricedPercentage}%` }}
                transition={{ duration: 0.7, ease: "easeOut" }}
                className="h-full rounded-full bg-gradient-to-r from-blue-600 via-blue-500 to-sky-400"
              />
            </div>
          </div>
        </CardSpotlight>

        {/* Total SKUs */}
        <CardSpotlight className="md:col-span-3 lg:col-span-2 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-3">
            <span className="text-xs font-semibold">Unique SKUs</span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-500 dark:text-blue-400">
              <Layers className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 dark:text-white">
              {metrics.totalSkus.toLocaleString()}
            </p>
            <Link
              to="/inventory"
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-blue-400 transition-colors"
            >
              <span>Browse catalog</span>
              <ArrowUpRight className="w-3 h-3" />
            </Link>
          </div>
        </CardSpotlight>

        {/* Total Units */}
        <CardSpotlight className="md:col-span-3 lg:col-span-2 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-3">
            <span className="text-xs font-semibold">Total Units</span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-500 dark:text-blue-400">
              <Package className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 dark:text-white">
              {metrics.totalUnits.toLocaleString()}
            </p>
            <p className="mt-2 text-xs text-slate-400">Individual parts</p>
          </div>
        </CardSpotlight>

        {/* Storage Boxes */}
        <CardSpotlight className="md:col-span-3 lg:col-span-2 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-3">
            <span className="text-xs font-semibold">Storage Boxes</span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-500 dark:text-blue-400">
              <Warehouse className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 dark:text-white">
              {metrics.totalBoxes}
            </p>
            <Link
              to="/boxes"
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-blue-400 transition-colors"
            >
              <span>Manage bins</span>
              <ArrowUpRight className="w-3 h-3" />
            </Link>
          </div>
        </CardSpotlight>

        {/* Critical Stock */}
        <CardSpotlight
          spotlightColor="rgba(245, 158, 11, 0.16)"
          className="md:col-span-3 lg:col-span-2 p-5 flex flex-col justify-between border-amber-500/25 dark:border-amber-400/20"
        >
          <div className="flex items-center justify-between text-amber-600 dark:text-amber-400 mb-3">
            <span className="text-xs font-bold">Low / Empty</span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-500">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-extrabold font-mono text-amber-600 dark:text-amber-400">
              {metrics.criticalStock + metrics.outOfStock}
            </p>
            <Link
              to="/inventory?filter=low_stock"
              className="mt-2 inline-flex items-center gap-1 text-xs font-mono text-amber-600/80 dark:text-amber-400/80 hover:underline"
            >
              <span>≤ {metrics.criticalThreshold} units</span>
              <ArrowUpRight className="w-3 h-3" />
            </Link>
          </div>
        </CardSpotlight>
      </BentoGrid>

      {/* Analytics Charts Bento Row */}
      <BentoGrid className="mb-7">
        {/* Category Distribution Interactive Column Chart (8 cols) */}
        <CardSpotlight className="md:col-span-6 lg:col-span-8 p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-500 dark:text-blue-400">
                <BarChart3 className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Inventory Distribution by Category
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click any bar to filter matching components
                </p>
              </div>
            </div>

            <div className="inline-flex items-center gap-1 rounded-full border border-slate-200/80 dark:border-white/10 bg-slate-100/80 dark:bg-[#090e1c] p-1">
              <button
                type="button"
                onClick={() => setChartMetric("count")}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  chartMetric === "count"
                    ? "bg-gradient-to-r from-blue-600 to-indigo-800 text-white shadow-sm"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                SKU Count
              </button>
              <button
                type="button"
                onClick={() => setChartMetric("value")}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  chartMetric === "value"
                    ? "bg-gradient-to-r from-blue-600 to-indigo-800 text-white shadow-sm"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                Value (€)
              </button>
            </div>
          </div>

          {categoryStats.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-sm text-slate-400">
              No category metrics available.
            </div>
          ) : (
            <div className="grid grid-cols-6 gap-3 sm:gap-5 items-end h-52 pt-6 px-1">
              {categoryStats.map((stat, idx) => {
                const rawVal =
                  chartMetric === "value" ? stat.value : stat.count;
                const heightPct = Math.max(
                  10,
                  Math.round((rawVal / maxChartVal) * 100)
                );
                const isHovered = hoveredCat === stat.name;

                return (
                  <Link
                    key={stat.name}
                    to={stat.id ? `/inventory?category=${stat.id}` : "/inventory"}
                    onMouseEnter={() => setHoveredCat(stat.name)}
                    onMouseLeave={() => setHoveredCat(null)}
                    className="group/bar flex flex-col items-center h-full justify-end gap-2"
                  >
                    {/* Value Label */}
                    <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-blue-300 transition-transform group-hover/bar:-translate-y-0.5 whitespace-nowrap">
                      {chartMetric === "value"
                        ? `€${stat.value.toFixed(0)}`
                        : stat.count}
                    </span>

                    {/* Bar Container */}
                    <div className="w-full max-w-[54px] flex-1 flex items-end justify-center rounded-t-xl bg-slate-100/70 dark:bg-white/[0.03] p-1">
                      <motion.div
                        initial={{ height: 0 }}
                        animate={{ height: `${heightPct}%` }}
                        transition={{
                          duration: 0.55,
                          delay: idx * 0.05,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className={`w-full rounded-lg bg-gradient-to-t from-blue-800 via-blue-600 to-sky-400 transition-all duration-200 ${
                          isHovered
                            ? "brightness-125 shadow-[0_0_20px_-2px_rgba(59,130,246,0.65)]"
                            : "opacity-90"
                        }`}
                      />
                    </div>

                    {/* Category Name */}
                    <span
                      title={stat.name}
                      className="text-[11px] font-medium text-slate-600 dark:text-slate-400 group-hover/bar:text-blue-400 truncate w-full text-center transition-colors"
                    >
                      {stat.name}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </CardSpotlight>

        {/* Stock Health Donut Ring Chart (4 cols) */}
        <CardSpotlight className="md:col-span-6 lg:col-span-4 p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold flex items-center gap-2.5 text-slate-900 dark:text-white">
              <span className="flex size-8 items-center justify-center rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-500 dark:text-blue-400">
                <Activity className="w-4 h-4" />
              </span>
              Stock Health
            </h2>
            <TechBadge tone="cyan" mono>
              {metrics.totalSkus} SKUs
            </TechBadge>
          </div>

          <div className="flex items-center justify-center my-2 relative">
            <svg viewBox="0 0 130 130" className="w-40 h-40 -rotate-90">
              <circle
                cx="65"
                cy="65"
                r={donutSegments.radius}
                fill="none"
                stroke="currentColor"
                strokeWidth="12"
                className="text-slate-200/70 dark:text-white/[0.06]"
              />
              {metrics.healthyStock > 0 && (
                <motion.circle
                  cx="65"
                  cy="65"
                  r={donutSegments.radius}
                  fill="none"
                  stroke="url(#blueHealthGrad)"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={`${donutSegments.healthyLen} ${donutSegments.circumference}`}
                  strokeDashoffset={donutSegments.healthyOffset}
                  initial={{ strokeDasharray: `0 ${donutSegments.circumference}` }}
                  animate={{
                    strokeDasharray: `${donutSegments.healthyLen} ${donutSegments.circumference}`,
                  }}
                  transition={{ duration: 0.7, ease: "easeOut" }}
                />
              )}
              {metrics.criticalStock > 0 && (
                <motion.circle
                  cx="65"
                  cy="65"
                  r={donutSegments.radius}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="12"
                  strokeDasharray={`${donutSegments.lowLen} ${donutSegments.circumference}`}
                  strokeDashoffset={donutSegments.lowOffset}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.5, delay: 0.2 }}
                />
              )}
              {metrics.outOfStock > 0 && (
                <motion.circle
                  cx="65"
                  cy="65"
                  r={donutSegments.radius}
                  fill="none"
                  stroke="#f43f5e"
                  strokeWidth="12"
                  strokeDasharray={`${donutSegments.emptyLen} ${donutSegments.circumference}`}
                  strokeDashoffset={donutSegments.emptyOffset}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.5, delay: 0.3 }}
                />
              )}
              <defs>
                <linearGradient id="blueHealthGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#2563eb" />
                  <stop offset="100%" stopColor="#38bdf8" />
                </linearGradient>
              </defs>
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-2xl font-black font-mono text-slate-900 dark:text-white">
                {metrics.totalSkus > 0
                  ? Math.round((metrics.healthyStock / metrics.totalSkus) * 100)
                  : 0}
                %
              </span>
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Healthy
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-200/70 dark:border-white/10 text-center">
            <Link
              to="/inventory"
              className="p-2 rounded-xl hover:bg-slate-100/70 dark:hover:bg-white/[0.04] transition-colors"
            >
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="size-2 rounded-full bg-blue-500" />
                <span>In Stock</span>
              </div>
              <p className="font-mono font-bold text-sm text-slate-900 dark:text-white mt-0.5">
                {metrics.healthyStock}
              </p>
            </Link>

            <Link
              to="/inventory?filter=low_stock"
              className="p-2 rounded-xl hover:bg-slate-100/70 dark:hover:bg-white/[0.04] transition-colors"
            >
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="size-2 rounded-full bg-amber-500" />
                <span>Low</span>
              </div>
              <p className="font-mono font-bold text-sm text-amber-600 dark:text-amber-400 mt-0.5">
                {metrics.criticalStock}
              </p>
            </Link>

            <Link
              to="/inventory?filter=low_stock"
              className="p-2 rounded-xl hover:bg-slate-100/70 dark:hover:bg-white/[0.04] transition-colors"
            >
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="size-2 rounded-full bg-rose-500" />
                <span>Empty</span>
              </div>
              <p className="font-mono font-bold text-sm text-rose-500 mt-0.5">
                {metrics.outOfStock}
              </p>
            </Link>
          </div>
        </CardSpotlight>
      </BentoGrid>

      {/* Recent Components & Low Stock Alerts Row */}
      <BentoGrid>
        {/* Redesigned Recent Components Feed (8 cols) */}
        <CardSpotlight className="md:col-span-6 lg:col-span-8 flex flex-col">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/70 dark:border-white/10">
            <h2 className="text-base sm:text-lg font-bold flex items-center gap-2.5 text-slate-900 dark:text-white">
              <span className="flex size-8 items-center justify-center rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-500 dark:text-blue-400">
                <ClipboardList className="w-4 h-4" />
              </span>
              Recent Components
            </h2>
            <Link
              to="/inventory"
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-white/10 px-3 py-1 text-xs font-semibold text-blue-600 dark:text-blue-300 hover:border-blue-400/50 hover:bg-blue-500/10 transition-colors"
            >
              <span>View All</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {recentComponents.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-slate-500">
                No components registered yet.
              </div>
            ) : (
              recentComponents.map((component) => {
                const qty = component.quantity_available || 0;
                const unitPrice = Number(component.price);
                const pkgName =
                  typeof component.package === "object" && component.package
                    ? (component.package as ComponentPackage).name
                    : null;
                const catName =
                  typeof component.type === "object" && component.type
                    ? component.type.name
                    : "Uncategorized";
                const locName =
                  typeof component.location === "object" && component.location
                    ? component.location.name
                    : null;

                return (
                  <div
                    key={component.id}
                    onClick={() => navigate(`/inventory/${component.id}`)}
                    className="group/row px-5 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <div className="size-11 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-100 dark:bg-slate-900 overflow-hidden flex items-center justify-center shrink-0">
                        {component.main_image ? (
                          <img
                            src={getFileUrl(component.main_image)}
                            alt={component.name}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <Cpu className="w-4 h-4 text-blue-500" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 group-hover/row:text-blue-500 dark:group-hover/row:text-blue-300 transition-colors truncate">
                            {component.name}
                          </p>
                          {component.packet_reference && (
                            <TechBadge tone="cyan" mono>
                              {component.packet_reference}
                            </TechBadge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1 text-xs text-slate-500 dark:text-slate-400">
                          <span>{catName}</span>
                          {pkgName && (
                            <>
                              <span className="text-slate-300 dark:text-slate-600">•</span>
                              <span className="font-mono text-slate-600 dark:text-slate-300">
                                {pkgName}
                              </span>
                            </>
                          )}
                          {locName && (
                            <>
                              <span className="text-slate-300 dark:text-slate-600">•</span>
                              <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                                <MapPin className="w-3 h-3 text-blue-400" />
                                {locName}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pl-14 sm:pl-0">
                      {unitPrice > 0 && (
                        <div className="text-right hidden md:block">
                          <span className="text-xs font-mono text-slate-400 block">
                            €{unitPrice.toFixed(3)}/u
                          </span>
                          <span className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                            €{(unitPrice * qty).toFixed(2)}
                          </span>
                        </div>
                      )}

                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                          {qty.toLocaleString()}×
                        </span>
                        {qty === 0 ? (
                          <TechBadge tone="red" dot>
                            Empty
                          </TechBadge>
                        ) : qty <= metrics.criticalThreshold ? (
                          <TechBadge tone="amber" dot pulseDot>
                            Low
                          </TechBadge>
                        ) : (
                          <TechBadge tone="cyan" dot>
                            In Stock
                          </TechBadge>
                        )}
                        <ArrowUpRight className="w-4 h-4 text-slate-400 opacity-0 group-hover/row:opacity-100 group-hover/row:text-blue-400 transition-all hidden sm:block" />
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </CardSpotlight>

        {/* Low Stock Alerts (4 cols) */}
        <CardSpotlight
          spotlightColor="rgba(239, 68, 68, 0.14)"
          className="md:col-span-6 lg:col-span-4 p-6 flex flex-col"
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold flex items-center gap-2.5 text-slate-900 dark:text-white">
              <span className="flex size-8 items-center justify-center rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500">
                <BellRing className="w-4 h-4" />
              </span>
              Low Stock Alerts
            </h3>
            <Link
              to="/inventory?filter=low_stock"
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              View All
            </Link>
          </div>

          <div className="space-y-2.5 flex-1">
            {lowStockComponents.length === 0 ? (
              <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-4 text-xs text-blue-600 dark:text-blue-300">
                All components are above the critical threshold ({metrics.criticalThreshold} units).
              </div>
            ) : (
              lowStockComponents.map((component) => (
                <Link
                  key={component.id}
                  to={`/inventory/${component.id}`}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl border border-rose-500/20 bg-gradient-to-r from-rose-500/10 via-rose-500/5 to-transparent hover:border-rose-400/45 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {component.name}
                      </p>
                      {component.packet_reference && (
                        <p className="text-[10px] font-mono text-slate-400 truncate">
                          {component.packet_reference}
                        </p>
                      )}
                    </div>
                  </div>
                  <TechBadge
                    tone={component.quantity_available === 0 ? "red" : "amber"}
                    mono
                  >
                    {component.quantity_available} left
                  </TechBadge>
                </Link>
              ))
            )}
          </div>
        </CardSpotlight>
      </BentoGrid>
    </main>
  );
}
