import React, { useState, useEffect, useRef, useCallback } from "react";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import {
  Download,
  Plus,
  Loader2,
  Package,
  Filter,
  ArrowUpDown,
  X,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Layers,
  Camera,
  ChevronDown,
  Minus,
  Trash2,
  Cpu,
  MapPin,
} from "lucide-react";
import {
  directus,
  Component,
  getFileUrl,
  ComponentType,
  Box,
  ComponentPackage,
} from "../lib/directus";
import { readItems, aggregate, updateItem, deleteItem } from "@directus/sdk";
import { BarcodeScanner } from "../components/BarcodeScanner";
import {
  ELECTRONIC_UNIT_GROUPS,
  formatSiValue,
  getSiBaseUnit,
  parseSearchQueryToSiFilters,
} from "../lib/units";
import { CardSpotlight } from "../components/ui/card-spotlight";
import { PlaceholdersAndVanishInput } from "../components/ui/placeholders-and-vanish-input";
import {
  GradientPillButton,
  GradientPillLink,
  HoverBorderGradientButton,
} from "../components/ui/gradient-pill-button";
import { TechBadge, BadgeTone } from "../components/ui/tech-badge";
import { AnimatedModal } from "../components/ui/animated-modal";
import { cn } from "../lib/utils";
import { toast } from "sonner";

const INVENTORY_SEARCH_PLACEHOLDERS = [
  "Search MPN, name, or value (e.g. STM32, 10k, 100nF, 3.3V)...",
  "Search by LCSC code (C2040) or bag barcode (X130138209)...",
  "Filter resistors, capacitors, MOSFETs, LDOs...",
];

const INVENTORY_FILTERS_STORAGE_KEY = "electrostock_inventory_filters_v1";

export function Inventory() {
  const [components, setComponents] = useState<Component[]>([]);
  const [types, setTypes] = useState<ComponentType[]>([]);
  const [locations, setLocations] = useState<Box[]>([]);
  const [packages, setPackages] = useState<ComponentPackage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  // Restore saved filters from localStorage if URL has no query params on initial mount
  useEffect(() => {
    if (window.location.search) return;
    try {
      const saved = localStorage.getItem(INVENTORY_FILTERS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const restored = new URLSearchParams();
        Object.entries(parsed).forEach(([k, v]) => {
          if (typeof v === "string" && v.trim() !== "") restored.set(k, v);
        });
        if (Array.from(restored.keys()).length > 0) {
          setSearchParams(restored, { replace: true });
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const searchQuery = searchParams.get("q") || "";
  const filterParam = searchParams.get("filter");
  const categoryParam = searchParams.get("category");
  const locationParam = searchParams.get("location");
  const packageParam = searchParams.get("package");
  const valueFilter = searchParams.get("val") || "";
  const unitFilter = searchParams.get("unit") || "";
  const sortBy = (searchParams.get("sort") as "name" | "quantity" | "date") || "date";
  const sortOrder = (searchParams.get("dir") as "asc" | "desc") || "desc";
  const itemsPerPage = Number(searchParams.get("limit")) || 20;

  const [isUnitDropdownOpen, setIsUnitDropdownOpen] = useState(false);
  const unitDropdownRef = useRef<HTMLDivElement>(null);
  const [isSortDropdownOpen, setIsSortDropdownOpen] = useState(false);
  const sortDropdownRef = useRef<HTMLDivElement>(null);
  const [isLimitDropdownOpen, setIsLimitDropdownOpen] = useState(false);
  const limitDropdownRef = useRef<HTMLDivElement>(null);

  const setValueFilter = (val: string) => {
    setSearchParams((prev) => {
      if (val) prev.set("val", val);
      else prev.delete("val");
      return prev;
    });
  };

  const setUnitFilter = (unit: string) => {
    setSearchParams((prev) => {
      if (unit) prev.set("unit", unit);
      else prev.delete("unit");
      return prev;
    });
  };

  const setSortBy = (nextSort: "name" | "quantity" | "date") => {
    setSearchParams((prev) => {
      if (nextSort === "date") prev.delete("sort");
      else prev.set("sort", nextSort);
      return prev;
    });
  };

  const setSortOrder = (updater: (prev: "asc" | "desc") => "asc" | "desc") => {
    const next = updater(sortOrder);
    setSearchParams((prev) => {
      if (next === "desc") prev.delete("dir");
      else prev.set("dir", next);
      return prev;
    });
  };

  const setItemsPerPage = (limit: number) => {
    setSearchParams((prev) => {
      if (limit === 20) prev.delete("limit");
      else prev.set("limit", String(limit));
      return prev;
    });
  };

  // Persist active URL filters into localStorage
  useEffect(() => {
    try {
      const obj: Record<string, string> = {};
      searchParams.forEach((v, k) => {
        if (v) obj[k] = v;
      });
      localStorage.setItem(INVENTORY_FILTERS_STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // Ignore storage errors
    }
  }, [searchParams]);

  const [selectedCategories, setSelectedCategories] = useState<number[]>(
    categoryParam ? categoryParam.split(",").map(Number).filter((n) => !isNaN(n)) : []
  );
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);
  const categoryDropdownRef = useRef<HTMLDivElement>(null);

  const [selectedLocations, setSelectedLocations] = useState<string[]>(
    locationParam ? locationParam.split(",") : []
  );
  const [isLocationDropdownOpen, setIsLocationDropdownOpen] = useState(false);
  const locationDropdownRef = useRef<HTMLDivElement>(null);

  const [selectedPackages, setSelectedPackages] = useState<number[]>(
    packageParam ? packageParam.split(",").map(Number).filter((n) => !isNaN(n)) : []
  );
  const [isPackageDropdownOpen, setIsPackageDropdownOpen] = useState(false);
  const packageDropdownRef = useRef<HTMLDivElement>(null);

  const [showFilters, setShowFilters] = useState(false);
  const [showScanner, setShowScanner] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [criticalThreshold, setCriticalThreshold] = useState(10);

  const [selectedItems, setSelectedItems] = useState<number[]>([]);
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await fetch("/api/settings");
        if (res.ok) {
          const data = await res.json();
          if (data.criticalStockThreshold !== undefined) {
            setCriticalThreshold(data.criticalStockThreshold);
          }
        }
      } catch (e) {
        console.error("Failed to fetch settings", e);
      }
    };
    fetchSettings();
  }, []);

  useEffect(() => {
    if (categoryParam) {
      setSelectedCategories(categoryParam.split(",").map(Number).filter((n) => !isNaN(n)));
    } else {
      setSelectedCategories([]);
    }
    if (locationParam) {
      setSelectedLocations(locationParam.split(","));
    } else {
      setSelectedLocations([]);
    }
    if (packageParam) {
      setSelectedPackages(packageParam.split(",").map(Number).filter((n) => !isNaN(n)));
    } else {
      setSelectedPackages([]);
    }
  }, [categoryParam, locationParam, packageParam]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        categoryDropdownRef.current &&
        !categoryDropdownRef.current.contains(event.target as Node)
      ) {
        setIsCategoryDropdownOpen(false);
      }
      if (
        locationDropdownRef.current &&
        !locationDropdownRef.current.contains(event.target as Node)
      ) {
        setIsLocationDropdownOpen(false);
      }
      if (
        packageDropdownRef.current &&
        !packageDropdownRef.current.contains(event.target as Node)
      ) {
        setIsPackageDropdownOpen(false);
      }
      if (
        unitDropdownRef.current &&
        !unitDropdownRef.current.contains(event.target as Node)
      ) {
        setIsUnitDropdownOpen(false);
      }
      if (
        sortDropdownRef.current &&
        !sortDropdownRef.current.contains(event.target as Node)
      ) {
        setIsSortDropdownOpen(false);
      }
      if (
        limitDropdownRef.current &&
        !limitDropdownRef.current.contains(event.target as Node)
      ) {
        setIsLimitDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchQuery,
    selectedCategories,
    selectedLocations,
    selectedPackages,
    filterParam,
    valueFilter,
    unitFilter,
    sortBy,
    sortOrder,
  ]);

  useEffect(() => {
    const fetchOptions = async () => {
      try {
        const [fetchedTypes, fetchedLocations, fetchedPackages] = await Promise.all([
          directus.request(readItems("components_types", { limit: -1, sort: ["name"] })),
          directus.request(readItems("boxes", { limit: -1, sort: ["name"] })),
          directus.request(readItems("components_packages", { limit: -1, sort: ["name"] })),
        ]);

        setTypes(fetchedTypes as ComponentType[]);
        setLocations(fetchedLocations as Box[]);
        setPackages(fetchedPackages as ComponentPackage[]);
      } catch (error) {
        console.error("Error fetching options:", error);
      }
    };

    fetchOptions();
  }, []);

  const buildActiveFilter = useCallback(() => {
    const filter: any = { _and: [] };

    if (searchQuery) {
      const orClauses: any[] = [
        { name: { _icontains: searchQuery } },
        { description: { _icontains: searchQuery } },
        { barcode: { _icontains: searchQuery } },
        { packet_reference: { _icontains: searchQuery } },
        { value: { _icontains: searchQuery } },
        { unit: { _icontains: searchQuery } },
      ];
      const siMatch = parseSearchQueryToSiFilters(searchQuery);
      if (siMatch) {
        orClauses.push({
          _and: [{ value: { _eq: siMatch.siValue } }, { unit: { _eq: siMatch.siUnit } }],
        });
        orClauses.push({
          _and: [{ value: { _eq: siMatch.humanValue } }, { unit: { _eq: siMatch.humanUnit } }],
        });
      }
      filter._and.push({ _or: orClauses });
    }

    if (unitFilter === "__missing__") {
      filter._and.push({
        _or: [{ value: { _null: true } }, { value: { _empty: true } }],
      });
      if (valueFilter.trim()) {
        filter._and.push({ value: { _icontains: valueFilter.trim() } });
      }
    } else if (valueFilter.trim() && unitFilter) {
      const siPair = parseSearchQueryToSiFilters(valueFilter.trim(), unitFilter);
      if (siPair) {
        filter._and.push({
          _or: [
            { _and: [{ value: { _eq: siPair.siValue } }, { unit: { _eq: siPair.siUnit } }] },
            {
              _and: [
                { value: { _icontains: valueFilter.trim() } },
                { unit: { _eq: unitFilter } },
              ],
            },
          ],
        });
      } else {
        filter._and.push({ value: { _icontains: valueFilter.trim() } });
        filter._and.push({ unit: { _eq: unitFilter } });
      }
    } else if (valueFilter.trim()) {
      const siSolo = parseSearchQueryToSiFilters(valueFilter.trim());
      if (siSolo) {
        filter._and.push({
          _or: [
            { value: { _icontains: valueFilter.trim() } },
            { _and: [{ value: { _eq: siSolo.siValue } }, { unit: { _eq: siSolo.siUnit } }] },
            { _and: [{ value: { _eq: siSolo.humanValue } }, { unit: { _eq: siSolo.humanUnit } }] },
          ],
        });
      } else {
        filter._and.push({ value: { _icontains: valueFilter.trim() } });
      }
    } else if (unitFilter) {
      const baseUnit = getSiBaseUnit(unitFilter);
      if (baseUnit && baseUnit !== unitFilter) {
        filter._and.push({ unit: { _in: [unitFilter, baseUnit] } });
      } else {
        filter._and.push({ unit: { _eq: unitFilter } });
      }
    }

    if (selectedCategories.length > 0) {
      filter._and.push({ type: { _in: selectedCategories } });
    }

    if (selectedLocations.length > 0) {
      filter._and.push({ location: { _in: selectedLocations } });
    }

    if (selectedPackages.length > 0) {
      filter._and.push({ package: { _in: selectedPackages } });
    }

    if (filterParam === "low_stock") {
      filter._and.push({ quantity_available: { _lte: criticalThreshold } });
    } else if (filterParam === "out_of_stock") {
      filter._and.push({ quantity_available: { _eq: 0 } });
    } else if (filterParam === "in_stock") {
      filter._and.push({ quantity_available: { _gt: criticalThreshold } });
    }

    return filter._and.length > 0 ? filter : undefined;
  }, [
    searchQuery,
    valueFilter,
    unitFilter,
    selectedCategories,
    selectedLocations,
    selectedPackages,
    filterParam,
    criticalThreshold,
  ]);

  const fetchComponents = useCallback(async () => {
    setIsLoading(true);
    try {
      const activeFilter = buildActiveFilter();

      const queryParams: any = {
        fields: ["*", "type.*", "package.*", "location.*"] as any,
        sort:
          sortBy === "name"
            ? sortOrder === "asc"
              ? "name"
              : "-name"
            : sortBy === "quantity"
            ? sortOrder === "asc"
              ? "quantity_available"
              : "-quantity_available"
            : sortOrder === "asc"
            ? "date_created"
            : "-date_created",
        filter: activeFilter,
        limit: itemsPerPage,
        page: currentPage,
      };

      const [response, countResponse] = (await Promise.all([
        directus.request(readItems("components", queryParams)),
        directus.request(
          aggregate("components", {
            query: { filter: activeFilter },
            aggregate: { count: "*" },
          })
        ),
      ])) as any;

      const data = Array.isArray(response) ? response : response.data || [];
      const totalCount = Number(countResponse[0]?.count || 0);

      setComponents(data as unknown as Component[]);
      setTotalItems(totalCount);

      if (searchQuery && data.length === 1 && currentPage === 1) {
        const item = data[0] as unknown as Component;
        if (item.barcode) {
          const barcodes = item.barcode
            .split(";")
            .map((b) => b.trim().toLowerCase());
          if (barcodes.includes(searchQuery.toLowerCase())) {
            navigate(`/inventory/${item.id}`);
          }
        }
      }
    } catch (error) {
      console.error("Error fetching components:", error);
    } finally {
      setIsLoading(false);
    }
  }, [
    searchQuery,
    selectedCategories,
    selectedLocations,
    selectedPackages,
    filterParam,
    sortBy,
    sortOrder,
    currentPage,
    navigate,
    criticalThreshold,
    itemsPerPage,
  ]);

  useEffect(() => {
    fetchComponents();
  }, [fetchComponents]);

  const getStatus = (
    quantity: number
  ): { label: string; tone: BadgeTone; stockColor: string; pulse: boolean } => {
    if (quantity === 0)
      return {
        label: "Out of Stock",
        tone: "red",
        stockColor: "text-rose-500 font-extrabold",
        pulse: false,
      };
    if (quantity <= criticalThreshold)
      return {
        label: "Low Stock",
        tone: "amber",
        stockColor: "text-amber-500 font-extrabold",
        pulse: true,
      };
    return {
      label: "Healthy",
      tone: "emerald",
      stockColor: "text-slate-800 dark:text-slate-100 font-bold",
      pulse: false,
    };
  };

  const totalPages = Math.ceil(totalItems / itemsPerPage);

  const handleExport = async () => {
    try {
      const exportFilter = buildActiveFilter();
      const allMatching = (await directus.request(
        readItems("components", {
          fields: ["*", "type.*", "package.*", "location.*"] as any,
          filter: exportFilter,
          limit: -1,
          sort: ["-id"],
        })
      )) as unknown as Component[];

      if (!allMatching || allMatching.length === 0) {
        toast.info("No components to export");
        return;
      }

      const headers = [
        "ID",
        "Name",
        "Value",
        "Unit",
        "Category",
        "Package",
        "Quantity",
        "Price (€)",
        "Location",
        "LCSC Ref",
        "Barcode",
        "Description",
      ];
      const csvRows = allMatching.map((comp) => {
        const categoryName =
          typeof comp.type === "object" && comp.type ? comp.type.name : "";
        const pkgName =
          typeof comp.package === "object" && comp.package ? comp.package.name : "";
        const locationName =
          typeof comp.location === "object" && comp.location ? comp.location.name : "";

        return [
          comp.id,
          `"${(comp.name || "").replace(/"/g, '""')}"`,
          `"${(comp.value || "").replace(/"/g, '""')}"`,
          `"${(comp.unit || "").replace(/"/g, '""')}"`,
          `"${categoryName.replace(/"/g, '""')}"`,
          `"${pkgName.replace(/"/g, '""')}"`,
          comp.quantity_available ?? 0,
          comp.price != null ? Number(comp.price) : "",
          `"${locationName.replace(/"/g, '""')}"`,
          `"${(comp.packet_reference || "").replace(/"/g, '""')}"`,
          `"${(comp.barcode || "").replace(/"/g, '""')}"`,
          `"${(comp.description || "").replace(/\r?\n/g, " ").replace(/"/g, '""')}"`,
        ].join(",");
      });

      const csvContent = "\uFEFF" + [headers.join(","), ...csvRows].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `electrostock_export_${new Date().toISOString().split("T")[0]}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(`Exported ${allMatching.length} component(s) to CSV`);
    } catch (err) {
      console.error("Export failed:", err);
      toast.error("Failed to export CSV");
    }
  };

  const clearFilters = () => {
    setSelectedCategories([]);
    setSelectedLocations([]);
    setSelectedPackages([]);
    localStorage.removeItem(INVENTORY_FILTERS_STORAGE_KEY);
    setSearchParams({});
  };

  const toggleCategory = (id: number) => {
    setSelectedCategories((prev) => {
      const next = prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id];
      setSearchParams((params) => {
        if (next.length > 0) params.set("category", next.join(","));
        else params.delete("category");
        return params;
      });
      return next;
    });
  };

  const toggleLocation = (id: string) => {
    setSelectedLocations((prev) => {
      const next = prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id];
      setSearchParams((params) => {
        if (next.length > 0) params.set("location", next.join(","));
        else params.delete("location");
        return params;
      });
      return next;
    });
  };

  const togglePackage = (id: number) => {
    setSelectedPackages((prev) => {
      const next = prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id];
      setSearchParams((params) => {
        if (next.length > 0) params.set("package", next.join(","));
        else params.delete("package");
        return params;
      });
      return next;
    });
  };

  const groupedCategories = types.reduce((acc, type) => {
    if (!acc[type.name]) acc[type.name] = [];
    acc[type.name].push(type);
    return acc;
  }, {} as Record<string, ComponentType[]>);

  const handleQuickStockUpdate = async (
    e: React.MouseEvent,
    id: number,
    currentQty: number,
    adjustment: number
  ) => {
    e.preventDefault();
    e.stopPropagation();

    const newQty = currentQty + adjustment;
    if (newQty < 0) {
      toast.error("Stock cannot be negative");
      return;
    }

    try {
      await directus.request(
        updateItem("components", id, {
          quantity_available: newQty,
        })
      );
      setComponents((prev) =>
        prev.map((c) => (c.id === id ? { ...c, quantity_available: newQty } : c))
      );
      toast.success(`Stock updated to ${newQty}`);
    } catch (error) {
      console.error("Error updating stock:", error);
      toast.error("Failed to update stock");
    }
  };

  const toggleItemSelection = (id: number) => {
    setSelectedItems((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const confirmBulkDelete = async () => {
    setIsBulkUpdating(true);
    try {
      for (const id of selectedItems) {
        await directus.request(deleteItem("components", id));
      }
      setComponents((prev) => prev.filter((c) => !selectedItems.includes(c.id)));
      setSelectedItems([]);
      toast.success("Bulk delete successful");
      setShowBulkDeleteModal(false);
    } catch (error) {
      console.error("Error in bulk delete:", error);
      toast.error("Some items could not be deleted");
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const activeFiltersCount =
    selectedCategories.length +
    selectedLocations.length +
    selectedPackages.length +
    (valueFilter.trim() ? 1 : 0) +
    (unitFilter ? 1 : 0) +
    (filterParam ? 1 : 0);

  return (
    <motion.main
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8"
    >
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-4 mb-7">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Component Inventory
            </h1>
            <TechBadge tone="cyan" mono>
              {totalItems} SKUs
            </TechBadge>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Search, filter, and adjust electronic stock levels in real time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <HoverBorderGradientButton onClick={handleExport}>
            <Download className="w-4 h-4 text-blue-500" />
            <span>Export</span>
          </HoverBorderGradientButton>

          <GradientPillLink to="/inventory/add" variant="primary" size="md">
            <Plus className="w-4 h-4" />
            <span>New Component</span>
          </GradientPillLink>
        </div>
      </div>

      {/* Redesigned Search, Precision Filters & Controls Panel (z-30 so dropdowns sit cleanly above grid cards) */}
      <div className="relative z-30 space-y-3 mb-6">
        <div className="rounded-2xl border border-slate-200/85 dark:border-white/12 bg-white/90 dark:bg-[#0c1222]/90 backdrop-blur-2xl p-3.5 sm:p-4 shadow-[0_12px_36px_-12px_rgba(15,23,42,0.16)] dark:shadow-[0_16px_42px_-14px_rgba(0,0,0,0.75)] space-y-3.5">
          {/* Row 1: Main Search + Sleek Value/Unit Popover + Filters */}
          <div className="flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center">
            <PlaceholdersAndVanishInput
              placeholders={INVENTORY_SEARCH_PLACEHOLDERS}
              value={searchQuery}
              onValueChange={(val) =>
                setSearchParams((prev) => {
                  if (val) prev.set("q", val);
                  else prev.delete("q");
                  return prev;
                })
              }
              className="flex-1"
              rightSlot={
                <button
                  type="button"
                  onClick={() => setShowScanner(true)}
                  className="flex size-7 items-center justify-center rounded-full text-slate-400 hover:bg-blue-500/15 hover:text-blue-400 transition-colors cursor-pointer"
                  title="Scan Barcode with Camera"
                >
                  <Camera className="w-4 h-4" />
                </button>
              }
            />

            {/* Quick Value + Custom Glass Unit Popover */}
            <div
              className={cn(
                "flex items-center h-11 rounded-full border pl-3.5 pr-1.5 gap-2 shrink-0 transition-all",
                valueFilter || unitFilter
                  ? "border-blue-500/50 bg-blue-500/[0.08] dark:bg-blue-500/[0.08] shadow-[0_0_0_2px_rgba(37,99,235,0.12)]"
                  : "border-slate-200/90 dark:border-white/12 bg-slate-50/90 dark:bg-[#080d1a] focus-within:border-blue-500/60"
              )}
            >
              <span className="text-[11px] font-semibold text-slate-400 select-none">
                Value
              </span>
              <input
                type="text"
                value={valueFilter}
                onChange={(e) => setValueFilter(e.target.value)}
                placeholder="10, 4.7..."
                className="w-20 bg-transparent text-xs font-mono font-bold text-slate-900 dark:text-white placeholder:text-slate-400 outline-none"
              />
              {valueFilter && (
                <button
                  type="button"
                  onClick={() => setValueFilter("")}
                  className="text-slate-400 hover:text-white transition-colors cursor-pointer"
                  title="Clear value"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
              <span className="h-4 w-px bg-slate-200 dark:bg-white/10" />

              <div className="relative" ref={unitDropdownRef}>
                <button
                  type="button"
                  onClick={() => setIsUnitDropdownOpen((v) => !v)}
                  className={cn(
                    "h-8 px-3 rounded-full text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer",
                    unitFilter
                      ? "bg-blue-600/20 text-blue-600 dark:text-blue-300"
                      : "hover:bg-slate-200/60 dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-300"
                  )}
                >
                  <span>
                    {unitFilter === "__missing__"
                      ? "No value"
                      : unitFilter || "Unit"}
                  </span>
                  <ChevronDown
                    className={cn(
                      "w-3.5 h-3.5 text-slate-400 transition-transform",
                      isUnitDropdownOpen && "rotate-180"
                    )}
                  />
                </button>

                {isUnitDropdownOpen && (
                  <div className="absolute right-0 top-full mt-2.5 w-64 rounded-2xl border border-slate-200/90 dark:border-white/15 bg-white/95 dark:bg-[#0c1222]/98 backdrop-blur-2xl shadow-[0_20px_50px_-12px_rgba(0,0,0,0.75)] p-2 max-h-80 overflow-y-auto z-[70]">
                    <div className="grid grid-cols-2 gap-1 mb-2">
                      <button
                        type="button"
                        onClick={() => {
                          setUnitFilter("");
                          setIsUnitDropdownOpen(false);
                        }}
                        className={cn(
                          "px-2.5 py-1.5 rounded-xl text-xs font-semibold text-center transition-colors cursor-pointer",
                          !unitFilter
                            ? "bg-gradient-to-r from-blue-600 to-indigo-800 text-white"
                            : "bg-slate-100/80 dark:bg-white/[0.04] hover:bg-blue-500/15"
                        )}
                      >
                        Any unit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUnitFilter("__missing__");
                          setIsUnitDropdownOpen(false);
                        }}
                        className={cn(
                          "px-2.5 py-1.5 rounded-xl text-xs font-semibold text-center transition-colors cursor-pointer",
                          unitFilter === "__missing__"
                            ? "bg-gradient-to-r from-blue-600 to-indigo-800 text-white"
                            : "bg-slate-100/80 dark:bg-white/[0.04] hover:bg-blue-500/15"
                        )}
                      >
                        No value
                      </button>
                    </div>
                    {ELECTRONIC_UNIT_GROUPS.map((grp) => (
                      <div key={grp.label} className="mt-2 first:mt-0">
                        <div className="px-2 py-1 text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                          {grp.label}
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {grp.units.map((u) => (
                            <button
                              key={u.value}
                              type="button"
                              onClick={() => {
                                setUnitFilter(u.value);
                                setIsUnitDropdownOpen(false);
                              }}
                              className={cn(
                                "px-2 py-1.5 rounded-lg text-xs font-mono font-semibold text-center transition-colors cursor-pointer",
                                unitFilter === u.value
                                  ? "bg-gradient-to-r from-blue-600 to-indigo-800 text-white shadow-sm"
                                  : "bg-slate-100/70 dark:bg-white/[0.04] text-slate-700 dark:text-slate-300 hover:bg-blue-500/15"
                              )}
                            >
                              {u.value}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <GradientPillButton
              variant={showFilters || activeFiltersCount > 0 ? "primary" : "secondary"}
              size="md"
              onClick={() => setShowFilters(!showFilters)}
              className="shrink-0"
            >
              <Filter className="w-4 h-4" />
              <span>Filters</span>
              {activeFiltersCount > 0 && (
                <span className="rounded-full bg-black/25 px-1.5 py-0.2 text-[10px] font-mono font-bold">
                  {activeFiltersCount}
                </span>
              )}
            </GradientPillButton>
          </div>

        {/* Expanded Multi-Select Filters */}
        <AnimatePresence>
          {showFilters && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22 }}
              className="overflow-visible"
            >
              <div className="mt-4 pt-4 border-t border-slate-200/70 dark:border-white/10 grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Category Filter */}
                <div className="relative" ref={categoryDropdownRef}>
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5 block">
                    Category
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsCategoryDropdownOpen(!isCategoryDropdownOpen)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-[#080d1a] text-sm outline-none hover:border-cyan-500/40 flex items-center justify-between cursor-pointer"
                  >
                    <span className="truncate">
                      {selectedCategories.length === 0
                        ? "All Categories"
                        : selectedCategories.length === 1
                        ? (() => {
                            const type = types.find((t) => t.id === selectedCategories[0]);
                            return type
                              ? type.subcategory
                                ? `${type.name} - ${type.subcategory}`
                                : type.name
                              : "1 selected";
                          })()
                        : `${selectedCategories.length} selected`}
                    </span>
                    <ChevronDown
                      className={cn(
                        "w-4 h-4 transition-transform",
                        isCategoryDropdownOpen && "rotate-180"
                      )}
                    />
                  </button>

                  {isCategoryDropdownOpen && (
                    <div className="absolute z-50 top-full left-0 right-0 mt-1.5 bg-white dark:bg-[#0c1222] border border-slate-200 dark:border-white/15 rounded-xl shadow-2xl max-h-64 overflow-y-auto p-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCategories([]);
                          setSearchParams((p) => {
                            p.delete("category");
                            return p;
                          });
                          setIsCategoryDropdownOpen(false);
                        }}
                        className={cn(
                          "w-full text-left px-3 py-2 rounded-lg text-xs font-semibold transition-colors mb-1 cursor-pointer",
                          selectedCategories.length === 0
                            ? "bg-cyan-500/15 text-cyan-600 dark:text-cyan-300"
                            : "hover:bg-slate-100 dark:hover:bg-white/5"
                        )}
                      >
                        All Categories
                      </button>
                      {Object.entries(groupedCategories).map(([name, subTypes]) => (
                        <div key={name} className="mb-2">
                          <div className="px-3 py-1 text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 bg-slate-50 dark:bg-white/[0.04] rounded-md mb-1">
                            {name}
                          </div>
                          {subTypes.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => toggleCategory(t.id)}
                              className={cn(
                                "w-full text-left px-3 py-2 rounded-lg text-xs transition-colors flex items-center justify-between cursor-pointer",
                                selectedCategories.includes(t.id)
                                  ? "bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 font-bold"
                                  : "hover:bg-slate-100 dark:hover:bg-white/5"
                              )}
                            >
                              <span>
                                {t.subcategory ? `${name} › ${t.subcategory}` : name}
                              </span>
                              {selectedCategories.includes(t.id) && (
                                <span className="size-2 rounded-full bg-cyan-400" />
                              )}
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Location Filter */}
                <div className="relative" ref={locationDropdownRef}>
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5 block">
                    Storage Box
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsLocationDropdownOpen(!isLocationDropdownOpen)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-[#080d1a] text-sm outline-none hover:border-cyan-500/40 flex items-center justify-between cursor-pointer"
                  >
                    <span className="truncate">
                      {selectedLocations.length === 0
                        ? "All Storage Boxes"
                        : selectedLocations.length === 1
                        ? locations.find((l) => l.id === selectedLocations[0])?.name ||
                          "1 selected"
                        : `${selectedLocations.length} selected`}
                    </span>
                    <ChevronDown
                      className={cn(
                        "w-4 h-4 transition-transform",
                        isLocationDropdownOpen && "rotate-180"
                      )}
                    />
                  </button>

                  {isLocationDropdownOpen && (
                    <div className="absolute z-50 top-full left-0 right-0 mt-1.5 bg-white dark:bg-[#0c1222] border border-slate-200 dark:border-white/15 rounded-xl shadow-2xl max-h-64 overflow-y-auto p-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLocations([]);
                          setSearchParams((p) => {
                            p.delete("location");
                            return p;
                          });
                          setIsLocationDropdownOpen(false);
                        }}
                        className={cn(
                          "w-full text-left px-3 py-2 rounded-lg text-xs font-semibold transition-colors mb-1 cursor-pointer",
                          selectedLocations.length === 0
                            ? "bg-cyan-500/15 text-cyan-600 dark:text-cyan-300"
                            : "hover:bg-slate-100 dark:hover:bg-white/5"
                        )}
                      >
                        All Storage Boxes
                      </button>
                      {locations.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => toggleLocation(l.id)}
                          className={cn(
                            "w-full text-left px-3 py-2 rounded-lg text-xs transition-colors flex items-center justify-between cursor-pointer",
                            selectedLocations.includes(l.id)
                              ? "bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 font-bold"
                              : "hover:bg-slate-100 dark:hover:bg-white/5"
                          )}
                        >
                          <span className="truncate">
                            {l.name}{" "}
                            {l.unique_id && (
                              <span className="font-mono text-[11px] text-slate-400">
                                ({l.unique_id})
                              </span>
                            )}
                          </span>
                          {selectedLocations.includes(l.id) && (
                            <span className="size-2 rounded-full bg-cyan-400" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Package Filter */}
                <div className="relative" ref={packageDropdownRef}>
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5 block">
                    Package / Footprint
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsPackageDropdownOpen(!isPackageDropdownOpen)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-[#080d1a] text-sm font-mono outline-none hover:border-cyan-500/40 flex items-center justify-between cursor-pointer"
                  >
                    <span className="truncate">
                      {selectedPackages.length === 0
                        ? "All Packages"
                        : selectedPackages.length === 1
                        ? packages.find((p) => p.id === selectedPackages[0])?.name ||
                          "1 selected"
                        : `${selectedPackages.length} selected`}
                    </span>
                    <ChevronDown
                      className={cn(
                        "w-4 h-4 transition-transform",
                        isPackageDropdownOpen && "rotate-180"
                      )}
                    />
                  </button>

                  {isPackageDropdownOpen && (
                    <div className="absolute z-50 top-full left-0 right-0 mt-1.5 bg-white dark:bg-[#0c1222] border border-slate-200 dark:border-white/15 rounded-xl shadow-2xl max-h-64 overflow-y-auto p-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPackages([]);
                          setSearchParams((p) => {
                            p.delete("package");
                            return p;
                          });
                          setIsPackageDropdownOpen(false);
                        }}
                        className={cn(
                          "w-full text-left px-3 py-2 rounded-lg text-xs font-semibold transition-colors mb-1 cursor-pointer",
                          selectedPackages.length === 0
                            ? "bg-cyan-500/15 text-cyan-600 dark:text-cyan-300"
                            : "hover:bg-slate-100 dark:hover:bg-white/5"
                        )}
                      >
                        All Packages
                      </button>
                      {packages.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => togglePackage(p.id)}
                          className={cn(
                            "w-full text-left px-3 py-2 rounded-lg text-xs font-mono transition-colors flex items-center justify-between cursor-pointer",
                            selectedPackages.includes(p.id)
                              ? "bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 font-bold"
                              : "hover:bg-slate-100 dark:hover:bg-white/5"
                          )}
                        >
                          <span>{p.name}</span>
                          {selectedPackages.includes(p.id) && (
                            <span className="size-2 rounded-full bg-cyan-400" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="md:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
                  {/* Stock Health Filter Pills */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mr-1">
                      Stock:
                    </span>
                    {[
                      { value: "", label: "All" },
                      { value: "in_stock", label: "In Stock" },
                      { value: "low_stock", label: "Low Stock" },
                      { value: "out_of_stock", label: "Empty" },
                    ].map((opt) => {
                      const active = (filterParam || "") === opt.value;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => {
                            const next = new URLSearchParams(searchParams);
                            if (opt.value) next.set("filter", opt.value);
                            else next.delete("filter");
                            setSearchParams(next);
                          }}
                          className={cn(
                            "px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer border",
                            active
                              ? "bg-gradient-to-r from-blue-600 to-indigo-800 text-white border-blue-400/30 shadow-sm"
                              : "bg-slate-100/80 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-white/10 hover:border-blue-500/40"
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={clearFilters}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-500/25 bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-500 hover:bg-rose-500/20 transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    <span>Reset all filters</span>
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Low Stock Active Banner */}
        {filterParam === "low_stock" && (
          <div className="mt-1 flex items-center justify-between rounded-xl border border-amber-500/30 bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-transparent px-4 py-2.5 text-xs sm:text-sm text-amber-700 dark:text-amber-300">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="font-semibold">
                Filtering Low Stock (<span className="font-mono">≤ {criticalThreshold}</span> units)
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                const newParams = new URLSearchParams(searchParams);
                newParams.delete("filter");
                setSearchParams(newParams);
              }}
              className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold hover:bg-amber-500/30 transition-colors cursor-pointer"
            >
              <span>Clear</span>
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
        </div>
      </div>

      {/* Clean Results Toolbar (z-20 so popovers sit above grid z-10) */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 mb-5 px-1">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono">
            Showing{" "}
            <strong className="text-slate-900 dark:text-white">
              {totalItems === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1}–
              {Math.min(currentPage * itemsPerPage, totalItems)}
            </strong>{" "}
            of <strong className="text-slate-900 dark:text-white">{totalItems}</strong> SKUs
          </span>
          {(valueFilter || unitFilter) && (
            <TechBadge tone="cyan" mono>
              {valueFilter || "*"} {unitFilter === "__missing__" ? "(no value)" : unitFilter}
            </TechBadge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Custom Sort Popover */}
          <div className="flex items-center gap-1.5">
            <div className="relative" ref={sortDropdownRef}>
              <button
                type="button"
                onClick={() => setIsSortDropdownOpen((v) => !v)}
                className="h-8 px-3 rounded-full border border-slate-200/80 dark:border-white/12 bg-white/85 dark:bg-[#0c1222]/85 hover:border-blue-500/45 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>
                  {sortBy === "date"
                    ? "Date Added"
                    : sortBy === "name"
                    ? "Name"
                    : "Quantity"}
                </span>
                <ChevronDown
                  className={cn(
                    "w-3.5 h-3.5 text-slate-400 transition-transform",
                    isSortDropdownOpen && "rotate-180"
                  )}
                />
              </button>

              {isSortDropdownOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-36 rounded-xl border border-slate-200/90 dark:border-white/15 bg-white/95 dark:bg-[#0c1222]/98 backdrop-blur-2xl shadow-2xl p-1 z-50">
                  {(
                    [
                      { value: "date", label: "Date Added" },
                      { value: "name", label: "Name" },
                      { value: "quantity", label: "Quantity" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setSortBy(opt.value);
                        setIsSortDropdownOpen(false);
                      }}
                      className={cn(
                        "w-full text-left px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                        sortBy === opt.value
                          ? "bg-blue-600/20 text-blue-600 dark:text-blue-300"
                          : "hover:bg-slate-100 dark:hover:bg-white/[0.05]"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"))}
              title="Toggle sort direction"
              className="flex size-8 items-center justify-center rounded-full border border-slate-200/80 dark:border-white/12 bg-white/85 dark:bg-[#0c1222]/85 hover:border-blue-500/50 transition-colors cursor-pointer"
            >
              <ArrowUpDown
                className={cn(
                  "w-3.5 h-3.5 transition-transform duration-200",
                  sortOrder === "asc" && "rotate-180 text-blue-500"
                )}
              />
            </button>
          </div>

          {/* Custom Per-Page Popover */}
          <div className="relative" ref={limitDropdownRef}>
            <button
              type="button"
              onClick={() => setIsLimitDropdownOpen((v) => !v)}
              className="h-8 px-3 rounded-full border border-slate-200/80 dark:border-white/12 bg-white/85 dark:bg-[#0c1222]/85 hover:border-blue-500/45 text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>{itemsPerPage} / pg</span>
              <ChevronDown
                className={cn(
                  "w-3.5 h-3.5 text-slate-400 transition-transform",
                  isLimitDropdownOpen && "rotate-180"
                )}
              />
            </button>

            {isLimitDropdownOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-28 rounded-xl border border-slate-200/90 dark:border-white/15 bg-white/95 dark:bg-[#0c1222]/98 backdrop-blur-2xl shadow-2xl p-1 z-50">
                {[10, 20, 50, 100].map((lim) => (
                  <button
                    key={lim}
                    type="button"
                    onClick={() => {
                      setItemsPerPage(lim);
                      setCurrentPage(1);
                      setIsLimitDropdownOpen(false);
                    }}
                    className={cn(
                      "w-full text-left px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer",
                      itemsPerPage === lim
                        ? "bg-blue-600/20 text-blue-600 dark:text-blue-300"
                        : "hover:bg-slate-100 dark:hover:bg-white/[0.05]"
                    )}
                  >
                    {lim} / pg
                  </button>
                ))}
              </div>
            )}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1 rounded-full border border-slate-200/80 dark:border-white/10 bg-white/80 dark:bg-[#0c1222]/80 px-1 py-0.5">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                className="p-1 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-30 transition-colors cursor-pointer"
                title="Previous Page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono font-semibold px-1.5 text-slate-600 dark:text-slate-300">
                {currentPage}/{totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                className="p-1 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-30 transition-colors cursor-pointer"
                title="Next Page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Component Spotlight Grid (z-10 so Search & Filter popovers float cleanly above) */}
      <div
        className="relative z-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-5"
        id="inventory-grid"
      >
        {isLoading ? (
          <div className="col-span-full flex flex-col items-center justify-center py-24 text-slate-400 gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-cyan-500" />
            <p className="text-xs font-mono">Querying Directus inventory...</p>
          </div>
        ) : components.length === 0 ? (
          <CardSpotlight className="col-span-full flex flex-col items-center justify-center py-20 text-center px-6">
            <div className="mb-4 flex size-14 items-center justify-center rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 text-slate-400">
              <Package className="w-7 h-7" />
            </div>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              {searchQuery
                ? `No components match "${searchQuery}"`
                : "Your inventory is currently empty."}
            </p>
            {activeFiltersCount > 0 || searchQuery ? (
              <GradientPillButton
                variant="secondary"
                size="sm"
                onClick={clearFilters}
                className="mt-4"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear search & filters</span>
              </GradientPillButton>
            ) : (
              <GradientPillLink to="/inventory/add" size="sm" className="mt-4">
                <Plus className="w-4 h-4" />
                <span>Add First Component</span>
              </GradientPillLink>
            )}
          </CardSpotlight>
        ) : (
          components.map((comp, idx) => {
            const status = getStatus(comp.quantity_available);
            const categoryName = (comp.type as ComponentType)?.name || "Uncategorized";
            const subcategoryName = (comp.type as ComponentType)?.subcategory || "";
            const pkgName = (comp.package as ComponentPackage)?.name || "";
            const locObj = typeof comp.location === "object" ? (comp.location as Box) : null;
            const isSelected = selectedItems.includes(comp.id);

            return (
              <motion.div
                key={comp.id}
                initial={{ opacity: 0, y: 18, scale: 0.97 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: true, amount: 0.1 }}
                transition={{
                  duration: 0.32,
                  delay: Math.min((idx % 8) * 0.035, 0.22),
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="h-full"
              >
              <CardSpotlight
                radius={220}
                className={cn(
                  "group relative flex flex-col h-full transition-all",
                  isSelected &&
                    "border-blue-400 dark:border-blue-400 ring-2 ring-blue-400/25"
                )}
              >
                {/* Selection Checkbox */}
                <div
                  className={cn(
                    "absolute top-3 left-3 z-20 transition-opacity",
                    isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                  )}
                >
                  <input
                    type="checkbox"
                    aria-label={`Select ${comp.name}`}
                    checked={isSelected}
                    onChange={() => toggleItemSelection(comp.id)}
                    className="size-4.5 rounded border-white/30 bg-slate-900/80 text-cyan-500 focus:ring-cyan-400 cursor-pointer"
                  />
                </div>

                <Link to={`/inventory/${comp.id}`} className="flex flex-col h-full">
                  {/* Image Header — full-bleed cover image, no grey frame */}
                  <div
                    className={cn(
                      "aspect-[4/3] w-full relative overflow-hidden border-b border-slate-200/70 dark:border-white/[0.06]",
                      comp.main_image
                        ? "bg-white"
                        : "bg-slate-100/90 dark:bg-[#070b15]"
                    )}
                  >
                    {comp.main_image ? (
                      <img
                        src={getFileUrl(comp.main_image)}
                        alt={comp.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-slate-300 dark:text-slate-700">
                        <Cpu className="w-10 h-10" />
                      </div>
                    )}

                    <div className="absolute top-2.5 right-2.5 z-10">
                      <TechBadge
                        tone={status.tone}
                        dot
                        pulseDot={status.pulse}
                        className="!bg-none !bg-slate-950/90 !text-white !border-white/20 shadow-md backdrop-blur-md"
                      >
                        {status.label}
                      </TechBadge>
                    </div>

                    {pkgName && (
                      <div className="absolute bottom-2 left-2.5 z-10">
                        <span className="rounded-md border border-white/20 bg-slate-950/88 px-2 py-0.5 text-[10px] font-mono font-bold text-white shadow-sm backdrop-blur-md">
                          {pkgName}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Metadata Body */}
                  <div className="p-4 flex flex-col flex-1 justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-1.5 mb-1">
                        <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 truncate">
                          {categoryName}
                          {subcategoryName ? ` › ${subcategoryName}` : ""}
                        </p>
                        {comp.value ? (
                          <TechBadge
                            tone="cyan"
                            mono
                            title={`SI stored: ${comp.value}${comp.unit ? ` ${comp.unit}` : ""}`}
                          >
                            {formatSiValue(comp.value, comp.unit)}
                          </TechBadge>
                        ) : (
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            #{comp.id}
                          </span>
                        )}
                      </div>

                      <h3
                        className="font-bold text-sm text-slate-900 dark:text-slate-100 group-hover:text-cyan-500 dark:group-hover:text-cyan-300 transition-colors line-clamp-1"
                        title={comp.name}
                      >
                        {comp.name}
                      </h3>

                      {(comp.packet_reference || locObj) && (
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                          <span className="truncate">
                            {comp.packet_reference || "—"}
                          </span>
                          {locObj && (
                            <span
                              className="inline-flex items-center gap-0.5 truncate text-slate-500 dark:text-slate-400"
                              title={locObj.name}
                            >
                              <MapPin className="w-3 h-3 shrink-0 text-indigo-400" />
                              {locObj.unique_id || locObj.name}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Footer Strip: Stock Stepper & Unit Price */}
                    <div className="pt-2.5 border-t border-slate-200/70 dark:border-white/[0.07] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className={cn("text-sm font-mono", status.stockColor)}>
                          {comp.quantity_available}
                        </span>
                        <span className="text-[10px] text-slate-400">pcs</span>
                        <div className="flex items-center gap-1 ml-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={(e) =>
                              handleQuickStockUpdate(
                                e,
                                comp.id,
                                comp.quantity_available,
                                -1
                              )
                            }
                            aria-label="Decrease stock by 1"
                            className="flex size-6 items-center justify-center rounded-full border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 text-slate-500 hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-500 transition-colors cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) =>
                              handleQuickStockUpdate(
                                e,
                                comp.id,
                                comp.quantity_available,
                                1
                              )
                            }
                            aria-label="Increase stock by 1"
                            className="flex size-6 items-center justify-center rounded-full border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 text-slate-500 hover:border-emerald-500/40 hover:bg-emerald-500/15 hover:text-emerald-500 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div>
                        {comp.price != null && Number(comp.price) > 0 ? (
                          <TechBadge
                            tone="emerald"
                            mono
                            title={`Unit price: ${Number(comp.price).toFixed(4)} €`}
                          >
                            {Number(comp.price) < 0.1
                              ? Number(comp.price).toFixed(3)
                              : Number(comp.price).toFixed(2)}{" "}
                            €
                          </TechBadge>
                        ) : (
                          <span className="text-[10px] font-mono text-slate-400">
                            — €
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </Link>
              </CardSpotlight>
              </motion.div>
            );
          })
        )}

        {/* Quick Add Card */}
        {!searchQuery && !isLoading && (
          <Link
            to="/inventory/add"
            className="group rounded-2xl border border-dashed border-slate-300 dark:border-white/15 bg-white/40 dark:bg-white/[0.02] flex flex-col items-center justify-center p-8 hover:border-cyan-400 hover:bg-cyan-500/[0.05] transition-all cursor-pointer min-h-[260px]"
          >
            <div className="size-12 rounded-full bg-gradient-to-br from-cyan-500/15 to-indigo-500/15 border border-cyan-500/30 flex items-center justify-center mb-3 text-cyan-500 group-hover:scale-110 transition-transform">
              <Plus className="w-5 h-5" />
            </div>
            <p className="text-sm font-bold text-slate-600 dark:text-slate-300 group-hover:text-cyan-400 transition-colors">
              Add Component
            </p>
            <p className="text-xs text-slate-400 mt-1 font-mono">LCSC / AI / Manual</p>
          </Link>
        )}
      </div>

      {/* Bottom Pagination Pills */}
      {totalPages > 1 && (
        <div className="mt-10 flex flex-wrap items-center justify-center gap-2">
          <GradientPillButton
            variant="secondary"
            size="sm"
            disabled={currentPage === 1}
            onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Previous</span>
          </GradientPillButton>

          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
              let pageNum = currentPage;
              if (currentPage <= 3) pageNum = i + 1;
              else if (currentPage >= totalPages - 2) pageNum = totalPages - 4 + i;
              else pageNum = currentPage - 2 + i;

              if (pageNum < 1 || pageNum > totalPages) return null;

              const active = currentPage === pageNum;
              return (
                <button
                  key={pageNum}
                  type="button"
                  onClick={() => setCurrentPage(pageNum)}
                  className={cn(
                    "size-9 rounded-full flex items-center justify-center text-xs font-mono font-bold transition-all cursor-pointer",
                    active
                      ? "bg-gradient-to-r from-blue-600 to-indigo-800 text-white shadow-[0_6px_18px_-4px_rgba(37,99,235,0.55),inset_0_1px_0_0_rgba(255,255,255,0.3)]"
                      : "border border-slate-200 dark:border-white/10 bg-white/80 dark:bg-white/[0.03] hover:border-blue-500/40"
                  )}
                >
                  {pageNum}
                </button>
              );
            })}
          </div>

          <GradientPillButton
            variant="secondary"
            size="sm"
            disabled={currentPage === totalPages || totalPages === 0}
            onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="w-4 h-4" />
          </GradientPillButton>
        </div>
      )}

      {/* Bulk Delete Confirmation Modal */}
      <AnimatedModal
        isOpen={showBulkDeleteModal}
        onClose={() => !isBulkUpdating && setShowBulkDeleteModal(false)}
        showCloseButton={!isBulkUpdating}
      >
        <div className="p-6">
          <div className="size-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mb-4 text-rose-500">
            <Trash2 className="w-6 h-6" />
          </div>
          <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">
            Confirm Bulk Deletion
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
            Delete{" "}
            <span className="font-mono font-bold text-rose-500">
              {selectedItems.length}
            </span>{" "}
            selected component(s)? This action cannot be undone.
          </p>
          <div className="flex justify-end gap-2.5">
            <GradientPillButton
              variant="secondary"
              disabled={isBulkUpdating}
              onClick={() => setShowBulkDeleteModal(false)}
            >
              Cancel
            </GradientPillButton>
            <GradientPillButton
              variant="danger"
              disabled={isBulkUpdating}
              onClick={confirmBulkDelete}
            >
              {isBulkUpdating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Deleting...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Items</span>
                </>
              )}
            </GradientPillButton>
          </div>
        </div>
      </AnimatedModal>

      {/* Camera Barcode Scanner Modal */}
      {showScanner && (
        <BarcodeScanner
          onScan={(decodedText) => {
            setSearchParams((prev) => {
              prev.set("q", decodedText);
              return prev;
            });
            setShowScanner(false);
          }}
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* Floating Bulk Actions Pill Dock */}
      <AnimatePresence>
        {selectedItems.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className="fixed bottom-20 md:bottom-7 left-1/2 -translate-x-1/2 z-50 rounded-full border border-white/15 bg-slate-950/95 text-white px-5 py-2.5 shadow-[0_20px_50px_-10px_rgba(0,0,0,0.8)] backdrop-blur-2xl flex items-center gap-5"
          >
            <div className="flex items-center gap-2.5 pr-4 border-r border-white/15">
              <span className="flex size-7 items-center justify-center rounded-full bg-gradient-to-r from-cyan-500 to-indigo-600 font-mono text-xs font-bold">
                {selectedItems.length}
              </span>
              <span className="text-xs font-semibold whitespace-nowrap">
                Selected
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedItems([])}
                className="text-xs font-semibold text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                Clear
              </button>
              <GradientPillButton
                variant="danger"
                size="sm"
                disabled={isBulkUpdating}
                onClick={() => setShowBulkDeleteModal(true)}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </GradientPillButton>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.main>
  );
}
