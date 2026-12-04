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
  PieChart,
  BellRing,
  AlertCircle,
  Loader2,
  Coins,
  Sparkles,
  ArrowUpRight,
} from "lucide-react";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { directus, Component, ComponentPackage, getFileUrl } from "../lib/directus";
import { readItems } from "@directus/sdk";
import { BatchAutoPricingModal } from "../components/BatchAutoPricingModal";
import { BentoGrid } from "../components/ui/bento-grid";
import { CardSpotlight } from "../components/ui/card-spotlight";
import { BackgroundGradient } from "../components/ui/background-gradient";
import {
  GradientPillButton,
  GradientPillLink,
  HoverBorderGradientButton,
} from "../components/ui/gradient-pill-button";
import { TechBadge } from "../components/ui/tech-badge";

export function Dashboard() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    totalSkus: 0,
    totalUnits: 0,
    totalBoxes: 0,
    criticalStock: 0,
    criticalThreshold: 10,
    totalStockValue: 0,
    pricedSkus: 0,
    unpricedSkus: 0,
    pricedPercentage: 0,
  });
  const [recentComponents, setRecentComponents] = useState<Component[]>([]);
  const [allItems, setAllItems] = useState<Component[]>([]);
  const [categoryStats, setCategoryStats] = useState<
    { id?: number; name: string; count: number; percentage: number; barGradient: string }[]
  >([]);
  const [lowStockComponents, setLowStockComponents] = useState<Component[]>([]);
  const [isPricingModalOpen, setIsPricingModalOpen] = useState(false);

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

      const lowStock = components.filter(
        (c) => (c.quantity_available || 0) <= criticalThreshold
      );
      const criticalStock = lowStock.length;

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
        criticalStock,
        criticalThreshold,
        totalStockValue,
        pricedSkus,
        unpricedSkus,
        pricedPercentage,
      });

      setRecentComponents(components.slice(0, 6));
      setLowStockComponents(lowStock.slice(0, 4));

      const typeCounts: Record<string, { count: number; id?: number }> = {};
      components.forEach((c) => {
        const typeObj = typeof c.type === "object" && c.type !== null ? c.type : null;
        const typeName = typeObj ? typeObj.name : "Uncategorized";
        if (!typeCounts[typeName]) {
          typeCounts[typeName] = { count: 0, id: typeObj?.id };
        }
        typeCounts[typeName].count += 1;
      });

      const gradients = [
        "from-cyan-400 to-blue-500",
        "from-indigo-400 to-violet-500",
        "from-emerald-400 to-teal-500",
        "from-amber-400 to-orange-500",
        "from-fuchsia-400 to-pink-500",
      ];

      const stats = Object.entries(typeCounts)
        .map(([name, info], index) => ({
          id: info.id,
          name,
          count: info.count,
          percentage: totalSkus > 0 ? Math.round((info.count / totalSkus) * 100) : 0,
          barGradient: gradients[index % gradients.length],
        }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);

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
          typeof comp.location === "object" && comp.location ? comp.location.name : "";
        const unitPrice =
          comp.price !== null && comp.price !== undefined ? Number(comp.price) : 0;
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
        <Loader2 className="w-8 h-8 animate-spin text-cyan-500" />
        <span className="text-xs font-mono text-slate-400">
          Syncing component telemetry...
        </span>
      </div>
    );
  }

  return (
    <motion.main
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8"
    >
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
          <GradientPillButton
            variant="emerald"
            size="md"
            onClick={() => setIsPricingModalOpen(true)}
            title="Automatically estimate and set prices for unpriced components"
          >
            <Sparkles className="w-4 h-4" />
            <span>Auto-Price Stock</span>
            {metrics.unpricedSkus > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-black/25 font-bold">
                {metrics.unpricedSkus}
              </span>
            )}
          </GradientPillButton>

          <HoverBorderGradientButton onClick={handleExport}>
            <Download className="w-4 h-4 text-cyan-500" />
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
        {/* Featured Stock Valuation Card wrapped in Aceternity BackgroundGradient */}
        <div className="md:col-span-6 lg:col-span-4">
          <BackgroundGradient containerClassName="h-full" className="p-5 sm:p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Total Stock Valuation
                </span>
                <div className="flex size-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <Coins className="w-4 h-4" />
                </div>
              </div>
              <p className="text-3xl sm:text-4xl font-black font-mono tracking-tight text-slate-900 dark:text-white truncate">
                {metrics.totalStockValue.toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{" "}
                <span className="text-emerald-500">€</span>
              </p>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {metrics.pricedSkus}/{metrics.totalSkus} SKUs priced ({metrics.pricedPercentage}%)
                </span>
                {metrics.unpricedSkus > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsPricingModalOpen(true)}
                    className="inline-flex items-center gap-1 font-mono font-bold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>+{metrics.unpricedSkus} to price</span>
                  </button>
                )}
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${metrics.pricedPercentage}%` }}
                  transition={{ duration: 0.7, ease: "easeOut" }}
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400"
                />
              </div>
            </div>
          </BackgroundGradient>
        </div>

        {/* Total SKUs */}
        <CardSpotlight className="md:col-span-3 lg:col-span-2 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-3">
            <span className="text-xs font-semibold">Unique SKUs</span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-500">
              <Layers className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 dark:text-white">
              {metrics.totalSkus.toLocaleString()}
            </p>
            <Link
              to="/inventory"
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-cyan-400 transition-colors"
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
            <div className="flex size-8 items-center justify-center rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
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
            <div className="flex size-8 items-center justify-center rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400">
              <Warehouse className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 dark:text-white">
              {metrics.totalBoxes}
            </p>
            <Link
              to="/boxes"
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-cyan-400 transition-colors"
            >
              <span>Manage bins</span>
              <ArrowUpRight className="w-3 h-3" />
            </Link>
          </div>
        </CardSpotlight>

        {/* Critical Stock */}
        <CardSpotlight
          spotlightColor="rgba(245, 158, 11, 0.2)"
          className="md:col-span-3 lg:col-span-2 p-5 flex flex-col justify-between border-amber-500/30 dark:border-amber-400/25"
        >
          <div className="flex items-center justify-between text-amber-600 dark:text-amber-400 mb-3">
            <span className="text-xs font-bold">Critical Stock</span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-500">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-extrabold font-mono text-amber-600 dark:text-amber-400">
              {metrics.criticalStock}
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

      {/* Main Content Bento Row */}
      <BentoGrid>
        {/* Recent Activity Table (8 cols) */}
        <CardSpotlight className="md:col-span-6 lg:col-span-8 flex flex-col">
          <div className="flex items-center justify-between px-6 py-5 border-b border-slate-200/70 dark:border-white/10">
            <h2 className="text-base sm:text-lg font-bold flex items-center gap-2.5 text-slate-900 dark:text-white">
              <span className="flex size-8 items-center justify-center rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-500">
                <ClipboardList className="w-4 h-4" />
              </span>
              Recent Components
            </h2>
            <Link
              to="/inventory"
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-white/10 px-3 py-1 text-xs font-semibold text-cyan-600 dark:text-cyan-300 hover:border-cyan-400/50 hover:bg-cyan-500/10 transition-colors"
            >
              <span>View All</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/70 dark:border-white/8 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="px-6 py-3.5">Component / Ref</th>
                  <th className="px-4 py-3.5">Category & Footprint</th>
                  <th className="px-4 py-3.5 text-right">Qty</th>
                  <th className="px-6 py-3.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {recentComponents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-6 py-12 text-center text-sm text-slate-500"
                    >
                      No components registered yet.
                    </td>
                  </tr>
                ) : (
                  recentComponents.map((component) => {
                    const qty = component.quantity_available || 0;
                    const pkgName =
                      typeof component.package === "object" && component.package
                        ? (component.package as ComponentPackage).name
                        : null;
                    const catName =
                      typeof component.type === "object" && component.type
                        ? component.type.name
                        : "Uncategorized";

                    return (
                      <tr
                        key={component.id}
                        onClick={() => navigate(`/inventory/${component.id}`)}
                        className="group/row hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
                      >
                        <td className="px-6 py-3.5">
                          <div className="flex items-center gap-3.5">
                            <div className="size-10 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-100 dark:bg-slate-900 overflow-hidden flex items-center justify-center shrink-0">
                              {component.main_image ? (
                                <img
                                  src={getFileUrl(component.main_image)}
                                  alt={component.name}
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <Cpu className="w-4 h-4 text-cyan-500" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 group-hover/row:text-cyan-500 dark:group-hover/row:text-cyan-300 transition-colors line-clamp-1">
                                {component.name}
                              </p>
                              <div className="flex items-center gap-2 mt-0.5 text-[11px] font-mono text-slate-400">
                                <span>#{component.id}</span>
                                {component.packet_reference && (
                                  <>
                                    <span>•</span>
                                    <span className="text-cyan-600 dark:text-cyan-400 font-semibold">
                                      {component.packet_reference}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <TechBadge tone="indigo">{catName}</TechBadge>
                            {pkgName && (
                              <TechBadge tone="slate" mono>
                                {pkgName}
                              </TechBadge>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 text-right font-mono text-sm font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {qty.toLocaleString()}
                        </td>

                        <td className="px-6 py-3.5 text-right">
                          {qty === 0 ? (
                            <TechBadge tone="red" dot>
                              Out of Stock
                            </TechBadge>
                          ) : qty <= metrics.criticalThreshold ? (
                            <TechBadge tone="amber" dot pulseDot>
                              Low Stock
                            </TechBadge>
                          ) : (
                            <TechBadge tone="emerald" dot>
                              Healthy
                            </TechBadge>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardSpotlight>

        {/* Right Side Column: Category Distribution & Low Stock Alerts (4 cols) */}
        <div className="md:col-span-6 lg:col-span-4 flex flex-col gap-5">
          {/* Category Distribution */}
          <CardSpotlight className="p-6">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-base font-bold flex items-center gap-2.5 text-slate-900 dark:text-white">
                <span className="flex size-8 items-center justify-center rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
                  <PieChart className="w-4 h-4" />
                </span>
                Top Categories
              </h3>
              <Link
                to="/categories"
                className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
              >
                All
              </Link>
            </div>

            <div className="space-y-4">
              {categoryStats.length === 0 ? (
                <p className="text-slate-500 text-sm">No category data available.</p>
              ) : (
                categoryStats.map((stat) => (
                  <Link
                    key={stat.name}
                    to={stat.id ? `/inventory?category=${stat.id}` : "/inventory"}
                    className="block group/cat"
                  >
                    <div className="flex justify-between items-baseline text-xs mb-1.5">
                      <span className="font-semibold text-slate-700 dark:text-slate-200 group-hover/cat:text-cyan-400 transition-colors truncate pr-2">
                        {stat.name}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 shrink-0">
                        {stat.count} ({stat.percentage}%)
                      </span>
                    </div>
                    <div className="w-full bg-slate-200/70 dark:bg-white/[0.07] rounded-full h-1.5 overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${stat.percentage}%` }}
                        transition={{ duration: 0.6, ease: "easeOut" }}
                        className={`h-full rounded-full bg-gradient-to-r ${stat.barGradient}`}
                      />
                    </div>
                  </Link>
                ))
              )}
            </div>
          </CardSpotlight>

          {/* Low Stock Alerts */}
          <CardSpotlight
            spotlightColor="rgba(239, 68, 68, 0.16)"
            className="p-6 flex-1"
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
                className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
              >
                View All
              </Link>
            </div>

            <div className="space-y-2.5">
              {lowStockComponents.length === 0 ? (
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4 text-xs text-emerald-600 dark:text-emerald-300">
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
                    <TechBadge tone={component.quantity_available === 0 ? "red" : "amber"} mono>
                      {component.quantity_available} left
                    </TechBadge>
                  </Link>
                ))
              )}
            </div>
          </CardSpotlight>
        </div>
      </BentoGrid>

      <BatchAutoPricingModal
        isOpen={isPricingModalOpen}
        onClose={() => setIsPricingModalOpen(false)}
        onSuccess={() => {
          fetchData();
        }}
        initialComponents={allItems}
      />
    </motion.main>
  );
}
