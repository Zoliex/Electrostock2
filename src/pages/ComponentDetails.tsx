import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import Viewer from "viewerjs";
import "viewerjs/dist/viewer.css";
import {
  Edit2,
  PlusSquare,
  ChevronRight,
  ChevronLeft,
  Cpu,
  Package,
  MapPin,
  Tag,
  QrCode,
  FileText,
  ShoppingCart,
  Share2,
  Copy,
  Trash2,
  Loader2,
  Printer,
  Zap,
  X,
  Check,
  File,
  Download,
  Paperclip,
  Maximize2,
  Sparkles,
  Coins,
} from "lucide-react";
import { Link, useParams, useNavigate } from "react-router-dom";
import {
  directus,
  Component,
  getFileUrl,
  ComponentType,
  Box,
  ComponentPackage,
} from "../lib/directus";
import { readItem, readItems, deleteItem, updateItem } from "@directus/sdk";
import MDEditor from "@uiw/react-md-editor";
import BarcodeGenerator from "react-barcode";
import { toast } from "sonner";
import { FicheroBatchMode } from "../components/FicheroBatchMode";
import { CardSpotlight } from "../components/ui/card-spotlight";
import { BackgroundGradient } from "../components/ui/background-gradient";
import {
  GradientPillButton,
  GradientPillLink,
  HoverBorderGradientButton,
} from "../components/ui/gradient-pill-button";
import { TechBadge } from "../components/ui/tech-badge";
import { AnimatedModal } from "../components/ui/animated-modal";
import { AnimatedPillTabs } from "../components/ui/tabs";
import {
  ELECTRONIC_UNIT_GROUPS,
  formatSiValue,
  toHumanValueAndUnit,
  toSiValueAndUnit,
} from "../lib/units";

export function ComponentDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [component, setComponent] = useState<Component | null>(null);
  const [relatedComponents, setRelatedComponents] = useState<Component[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showStockModal, setShowStockModal] = useState(false);
  const [stockAdjustment, setStockAdjustment] = useState<number>(0);
  const [isUpdating, setIsUpdating] = useState(false);
  const [criticalThreshold, setCriticalThreshold] = useState(10);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [lowResImageIds, setLowResImageIds] = useState<string[]>([]);
  const [printModalBarcode, setPrintModalBarcode] = useState<string | null>(null);
  const [printMode, setPrintMode] = useState<"pdf" | "fichero">("pdf");
  const [aiProposal, setAiProposal] = useState<{
    id: string;
    confidence: number;
    reason: string;
    proposedValue: string | null;
    proposedUnit: string | null;
  } | null>(null);
  const [aiEditValue, setAiEditValue] = useState("");
  const [aiEditUnit, setAiEditUnit] = useState("");
  const [resolvingAiProposal, setResolvingAiProposal] = useState(false);
  const viewerRef = useRef<HTMLDivElement>(null);
  const viewerInstance = useRef<Viewer | null>(null);

  useEffect(() => {
    if (!id) return;
    setAiProposal(null);
    fetch(`/api/agent/component/${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.proposal) {
          const p = data.proposal;
          const human = toHumanValueAndUnit(p.proposedValue, p.proposedUnit);
          setAiProposal(p);
          setAiEditValue(human.value || "");
          setAiEditUnit(human.unit || "");
        }
      })
      .catch(() => {});
  }, [id]);

  const handleApproveAiProposal = async () => {
    if (!aiProposal) return;
    setResolvingAiProposal(true);
    try {
      const res = await fetch(`/api/agent/proposals/${aiProposal.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: aiEditValue, unit: aiEditUnit }),
      });
      if (!res.ok) throw new Error("Failed to apply AI value");
      const data = await res.json();
      const siFallback = toSiValueAndUnit(aiEditValue, aiEditUnit);
      setComponent((prev) =>
        prev
          ? {
              ...prev,
              value: data?.proposal?.proposedValue ?? siFallback.value,
              unit: data?.proposal?.proposedUnit ?? siFallback.unit,
            }
          : prev
      );
      setAiProposal(null);
      window.dispatchEvent(new Event("agent-proposals-updated"));
      toast.success("AI suggested value saved to component");
    } catch (err: any) {
      toast.error(err.message || "Failed to save AI value");
    } finally {
      setResolvingAiProposal(false);
    }
  };

  const handleDismissAiProposal = async () => {
    if (!aiProposal) return;
    setResolvingAiProposal(true);
    try {
      await fetch(`/api/agent/proposals/${aiProposal.id}/dismiss`, { method: "POST" });
      setAiProposal(null);
      window.dispatchEvent(new Event("agent-proposals-updated"));
    } catch {
      toast.error("Failed to dismiss proposal");
    } finally {
      setResolvingAiProposal(false);
    }
  };

  const openViewer = (index: number) => {
    if (viewerInstance.current) {
      viewerInstance.current.view(index);
    }
  };

  useEffect(() => {
    setActiveImageIndex(0);
    setLowResImageIds([]);
  }, [id]);

  const getFileData = (
    f: any
  ): {
    id: string | null;
    title: string | null;
    width?: number | null;
    height?: number | null;
  } => {
    if (!f) return { id: null, title: null };
    const fileObj = f.directus_files_id || f;
    if (typeof fileObj === "object" && fileObj !== null) {
      return {
        id: fileObj.id || null,
        title: fileObj.title || fileObj.filename_download || null,
        width: fileObj.width ?? null,
        height: fileObj.height ?? null,
      };
    }
    return { id: typeof fileObj === "string" ? fileObj : null, title: null };
  };

  const allImages = component
    ? [
        {
          id:
            typeof component.main_image === "object" && component.main_image
              ? (component.main_image as any).id
              : component.main_image,
          title: "Main Image",
          width: null,
          height: null,
        },
        ...((component as any).other_images?.map(getFileData) || []),
        ...((component as any).components_files?.map(getFileData) || []),
      ].filter((val, index, self) => {
        if (!val.id) return false;
        if (self.findIndex((v) => v.id === val.id) !== index) return false;
        if (index > 0) {
          if (lowResImageIds.includes(val.id)) return false;
          if (
            (val.width && Number(val.width) > 0 && Number(val.width) < 250) ||
            (val.height && Number(val.height) > 0 && Number(val.height) < 250)
          ) {
            return false;
          }
        }
        return true;
      })
    : [];

  useEffect(() => {
    if (activeImageIndex >= allImages.length && allImages.length > 0) {
      setActiveImageIndex(0);
    }
  }, [allImages.length, activeImageIndex]);

  const allFiles = component
    ? [
        ...((component as any).other_files || []),
        ...((component as any).components_files_1 || []),
      ]
        .map(getFileData)
        .filter((f) => f.id !== null)
    : [];

  useEffect(() => {
    if (viewerRef.current && allImages.length > 0) {
      if (viewerInstance.current) {
        viewerInstance.current.destroy();
      }
      viewerInstance.current = new Viewer(viewerRef.current, {
        url: "src",
        toolbar: {
          zoomIn: 4,
          zoomOut: 4,
          oneToOne: 4,
          reset: 4,
          prev: 4,
          play: {
            show: 4,
            size: "large",
          },
          next: 4,
          rotateLeft: 4,
          rotateRight: 4,
          flipHorizontal: 4,
          flipVertical: 4,
        },
      });
    }
    return () => {
      if (viewerInstance.current) {
        viewerInstance.current.destroy();
        viewerInstance.current = null;
      }
    };
  }, [allImages]);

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

  const fetchComponent = async () => {
    if (!id) return;
    try {
      const fetchedComponent = await directus.request(
        readItem("components", Number(id), {
          fields: [
            "*",
            "type.*",
            "package.*",
            "location.*",
            "other_images.directus_files_id.*",
            "other_files.directus_files_id.*",
            "components_files.directus_files_id.*",
            "components_files_1.directus_files_id.*",
          ] as any,
        })
      );
      setComponent(fetchedComponent as unknown as Component);

      if (fetchedComponent.type) {
        const relatedRes = await directus.request(
          readItems("components", {
            filter: {
              type: { _eq: (fetchedComponent.type as any).id },
              id: { _neq: Number(id) },
            },
            limit: 4,
            fields: [
              "id",
              "name",
              "main_image",
              "quantity_available",
              "packet_reference",
              "type.*",
              "package.*",
            ] as any,
          })
        );
        setRelatedComponents(relatedRes as unknown as Component[]);
      }
    } catch (error) {
      console.error("Error fetching component details:", error);
      toast.error("Failed to load component details");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchComponent();
  }, [id]);

  const handleDelete = async () => {
    if (!id) return;
    try {
      await directus.request(deleteItem("components", Number(id)));
      toast.success("Component deleted successfully");
      navigate("/inventory");
    } catch (error) {
      console.error("Error deleting component:", error);
      toast.error("Failed to delete component");
    }
  };

  const handleShare = () => {
    navigator.clipboard.writeText(window.location.href);
    toast.success("Link copied to clipboard");
  };

  const handleUpdateStock = async () => {
    if (!component || !id) return;

    if (stockAdjustment === 0) {
      setShowStockModal(false);
      return;
    }

    const currentQuantity = Number(component.quantity_available) || 0;
    const newQuantity = currentQuantity + stockAdjustment;

    if (newQuantity < 0) {
      toast.error("Cannot reduce stock below zero");
      return;
    }

    setIsUpdating(true);
    try {
      await directus.request(
        updateItem("components", Number(id), {
          quantity_available: newQuantity,
        })
      );

      setComponent((prev) =>
        prev ? { ...prev, quantity_available: newQuantity } : null
      );
      toast.success("Stock updated successfully");
      setShowStockModal(false);
      setStockAdjustment(0);
    } catch (error) {
      console.error("Error updating stock:", error);
      toast.error("Failed to update stock");
    } finally {
      setIsUpdating(false);
    }
  };

  const [isEstimatingPrice, setIsEstimatingPrice] = useState(false);

  const handleAutoEstimatePrice = async () => {
    if (!component) return;
    setIsEstimatingPrice(true);
    const toastId = toast.loading(
      "Looking up price (Supplier link, Market, LCSC, AI)..."
    );

    try {
      const categoryName = (component.type as ComponentType)?.name || "";
      const packageName = (component.package as ComponentPackage)?.name || "";

      const res = await fetch("/api/auto-price", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          component: {
            id: component.id,
            name: component.name,
            packet_reference: component.packet_reference,
            barcode: component.barcode,
            category: categoryName,
            package: packageName,
            description: component.description,
            url: component.url,
          },
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data && typeof data.price === "number") {
          await directus.request(
            updateItem("components", Number(component.id), { price: data.price })
          );
          setComponent((prev) => (prev ? { ...prev, price: data.price } : null));
          toast.success(
            `Price applied: ${data.price.toFixed(4)} € (${data.sourceLabel})`,
            { id: toastId }
          );
        } else {
          toast.error("Invalid price format returned", { id: toastId });
        }
      } else {
        toast.error("Could not automatically price this component", {
          id: toastId,
        });
      }
    } catch (err: any) {
      toast.error(`Error: ${err.message}`, { id: toastId });
    } finally {
      setIsEstimatingPrice(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-24 text-slate-400 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-cyan-500" />
        <p className="text-xs font-mono">Loading component specifications...</p>
      </div>
    );
  }

  if (!component) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-24 text-slate-400 gap-3">
        <Package className="w-12 h-12 opacity-25" />
        <p className="text-sm font-semibold">Component not found.</p>
        <GradientPillLink to="/inventory" variant="secondary" size="sm">
          Return to Inventory
        </GradientPillLink>
      </div>
    );
  }

  const categoryName = (component.type as ComponentType)?.name || "Uncategorized";
  const subcategoryName = (component.type as ComponentType)?.subcategory || "";
  const locationName = (component.location as Box)?.name || "Unassigned";
  const locationId = (component.location as Box)?.unique_id || "N/A";
  const packageName =
    (component.package as ComponentPackage)?.name || "Standard";

  const keywordList = component.keywords
    ? Array.isArray(component.keywords)
      ? component.keywords
      : typeof component.keywords === "string"
      ? (component.keywords as string).split(",")
      : []
    : [];

  return (
    <motion.main
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8 relative"
    >
      <style>
        {`
          @media print {
            body * { visibility: hidden !important; }
            #modal-print-container, #modal-print-container * {
              visibility: visible !important;
            }
            #modal-print-container {
              position: fixed;
              left: 50%;
              top: 50%;
              transform: translate(-50%, -50%);
              width: 100vw;
              height: 100vh;
              display: flex;
              align-items: center;
              justify-content: center;
              padding: 0 !important;
              margin: 0 !important;
              background: white !important;
              border: none !important;
              box-shadow: none !important;
            }
            @page { size: A4; margin: 0; }
          }
        `}
      </style>

      {/* Breadcrumb Strip */}
      <nav className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-4">
        <Link to="/inventory" className="hover:text-cyan-400 transition-colors">
          Inventory
        </Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <Link
          to={`/inventory?category=${(component.type as ComponentType)?.id || ""}`}
          className="hover:text-cyan-400 transition-colors"
        >
          {categoryName}
          {subcategoryName ? ` › ${subcategoryName}` : ""}
        </Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <span className="font-mono text-slate-900 dark:text-slate-100 font-semibold">
          #{component.id}
        </span>
      </nav>

      {/* Title & Primary Pills */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4 mb-7">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              {component.name}
            </h1>
            {component.packet_reference && (
              <TechBadge tone="cyan" mono size="sm">
                {component.packet_reference}
              </TechBadge>
            )}
            {packageName && (
              <TechBadge tone="indigo" mono size="sm">
                {packageName}
              </TechBadge>
            )}
            {component.value && (
              <TechBadge
                tone="cyan"
                mono
                size="sm"
                title={`Stored SI: ${component.value}${component.unit ? ` ${component.unit}` : ""}`}
              >
                {formatSiValue(component.value, component.unit)}
              </TechBadge>
            )}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Technical datasheet, electrical parameters, and storage telemetry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <GradientPillLink
            to={`/inventory/edit/${component.id}`}
            variant="secondary"
            size="md"
          >
            <Edit2 className="w-4 h-4" />
            <span>Edit</span>
          </GradientPillLink>
          <GradientPillButton
            variant="primary"
            size="md"
            onClick={() => setShowStockModal(true)}
          >
            <PlusSquare className="w-4 h-4" />
            <span>Update Stock</span>
          </GradientPillButton>
        </div>
      </div>

      {/* AI Value Proposal Banner (if Qwen proposed a missing value for this component) */}
      {aiProposal && (
        <div className="mb-6 rounded-2xl border border-blue-500/35 bg-blue-500/[0.08] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="size-10 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  AI Value Suggestion
                </span>
                <TechBadge tone="cyan" mono size="sm">
                  {aiProposal.confidence}% conf
                </TechBadge>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-300">
                {aiProposal.reason}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              type="text"
              value={aiEditValue}
              disabled={resolvingAiProposal}
              onChange={(e) => setAiEditValue(e.target.value)}
              placeholder="Value"
              className="w-24 h-9 px-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
            <select
              value={aiEditUnit}
              disabled={resolvingAiProposal}
              onChange={(e) => setAiEditUnit(e.target.value)}
              className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-blue-500"
            >
              <option value="">—</option>
              {ELECTRONIC_UNIT_GROUPS.map((grp) => (
                <optgroup key={grp.label} label={grp.label}>
                  {grp.units.map((u) => (
                    <option key={u.value} value={u.value}>
                      {u.value}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <GradientPillButton
              variant="primary"
              size="sm"
              disabled={resolvingAiProposal}
              onClick={handleApproveAiProposal}
            >
              {resolvingAiProposal ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>Approve</span>
            </GradientPillButton>
            <GradientPillButton
              variant="ghost"
              size="sm"
              disabled={resolvingAiProposal}
              onClick={handleDismissAiProposal}
              className="border border-slate-200 dark:border-white/10"
            >
              <X className="w-3.5 h-3.5" />
              <span>Dismiss</span>
            </GradientPillButton>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7">
        {/* Left Column (8 cols): Gallery, Markdown Specs, Parametric Tiles, Files */}
        <div className="lg:col-span-8 space-y-6">
          {/* Gallery & Markdown Card */}
          <CardSpotlight className="overflow-hidden">
            <div
              ref={viewerRef}
              className="aspect-video w-full relative bg-slate-100/90 dark:bg-[#070b15] overflow-hidden group/carousel border-b border-slate-200/70 dark:border-white/10"
            >
              {/* Hidden list of all images for ViewerJS lightbox */}
              <div className="hidden">
                {allImages.map((img, idx) => (
                  <img
                    key={img.id || idx}
                    src={getFileUrl(img.id!)}
                    alt={img.title || `${component.name} - ${idx}`}
                    onLoad={(e) => {
                      if (idx > 0 && img.id) {
                        const { naturalWidth, naturalHeight } = e.currentTarget;
                        if (
                          (naturalWidth > 0 && naturalWidth < 250) ||
                          (naturalHeight > 0 && naturalHeight < 250)
                        ) {
                          setLowResImageIds((prev) =>
                            prev.includes(img.id!) ? prev : [...prev, img.id!]
                          );
                        }
                      }
                    }}
                  />
                ))}
              </div>

              <AnimatePresence mode="wait">
                <motion.img
                  key={allImages[activeImageIndex]?.id}
                  initial={{ opacity: 0, x: 18 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -18 }}
                  transition={{ duration: 0.25 }}
                  drag="x"
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.2}
                  onDragEnd={(_, info) => {
                    if (allImages.length <= 1) return;
                    const threshold = 50;
                    if (info.offset.x > threshold) {
                      setActiveImageIndex(
                        (prev) => (prev - 1 + allImages.length) % allImages.length
                      );
                    } else if (info.offset.x < -threshold) {
                      setActiveImageIndex(
                        (prev) => (prev + 1) % allImages.length
                      );
                    }
                  }}
                  alt={component.name}
                  className="absolute inset-0 w-full h-full object-contain p-4 cursor-grab active:cursor-grabbing"
                  src={
                    allImages.length > 0
                      ? getFileUrl(allImages[activeImageIndex].id!)
                      : "https://via.placeholder.com/800x400?text=No+Image"
                  }
                  referrerPolicy="no-referrer"
                  onClick={() => openViewer(activeImageIndex)}
                />
              </AnimatePresence>

              <div className="absolute top-4 left-4 z-10">
                <div className="px-3 py-1 rounded-full bg-white/85 dark:bg-slate-950/80 backdrop-blur-md border border-slate-200/80 dark:border-white/15 shadow-sm">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    {allImages[activeImageIndex]?.title ||
                      `Image ${activeImageIndex + 1}`}
                  </span>
                  <span className="text-[11px] ml-2 text-cyan-500 font-mono">
                    {activeImageIndex + 1}/{allImages.length || 1}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => openViewer(activeImageIndex)}
                className="absolute top-4 right-4 size-9 rounded-full bg-white/85 dark:bg-slate-950/80 backdrop-blur-md border border-slate-200/80 dark:border-white/15 flex items-center justify-center text-slate-900 dark:text-white shadow-md opacity-0 group-hover/carousel:opacity-100 transition-opacity z-10 cursor-pointer"
                title="Enlarge Image"
              >
                <Maximize2 className="w-4 h-4" />
              </button>

              {allImages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveImageIndex(
                        (prev) => (prev - 1 + allImages.length) % allImages.length
                      )
                    }
                    className="absolute left-4 top-1/2 -translate-y-1/2 size-9 rounded-full bg-white/85 dark:bg-slate-950/80 backdrop-blur-md border border-white/15 flex items-center justify-center text-slate-900 dark:text-white shadow-lg opacity-0 group-hover/carousel:opacity-100 transition-opacity cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveImageIndex(
                        (prev) => (prev + 1) % allImages.length
                      )
                    }
                    className="absolute right-4 top-1/2 -translate-y-1/2 size-9 rounded-full bg-white/85 dark:bg-slate-950/80 backdrop-blur-md border border-white/15 flex items-center justify-center text-slate-900 dark:text-white shadow-lg opacity-0 group-hover/carousel:opacity-100 transition-opacity cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}

              <div className="absolute bottom-4 right-4 flex gap-2 z-10">
                {component.quantity_available === 0 ? (
                  <TechBadge
                    tone="red"
                    dot
                    size="sm"
                    className="bg-white/90 dark:bg-slate-950/85"
                  >
                    OUT OF STOCK
                  </TechBadge>
                ) : component.quantity_available <= criticalThreshold ? (
                  <TechBadge
                    tone="amber"
                    dot
                    pulseDot
                    size="sm"
                    className="bg-white/90 dark:bg-slate-950/85"
                  >
                    LOW STOCK
                  </TechBadge>
                ) : (
                  <TechBadge
                    tone="emerald"
                    dot
                    size="sm"
                    className="bg-white/90 dark:bg-slate-950/85"
                  >
                    IN STOCK
                  </TechBadge>
                )}
              </div>
            </div>

            {/* Thumbnail Strip */}
            {allImages.length > 0 && (
              <div className="px-6 py-3.5 bg-slate-50/70 dark:bg-[#080d1a]/70 border-b border-slate-200/70 dark:border-white/10 flex items-center gap-3 overflow-x-auto">
                {allImages.map((img, idx) => {
                  const isSelected = activeImageIndex === idx;
                  return (
                    <button
                      key={img.id || idx}
                      type="button"
                      onClick={() => setActiveImageIndex(idx)}
                      onDoubleClick={() => openViewer(idx)}
                      title={
                        img.title ||
                        `Image ${idx + 1} (click to view, double-click to zoom)`
                      }
                      className={`relative shrink-0 size-16 rounded-xl overflow-hidden border transition-all cursor-pointer bg-white dark:bg-slate-900 p-0.5 ${
                        isSelected
                          ? "border-cyan-400 ring-2 ring-cyan-400/30 scale-[1.03]"
                          : "border-slate-200 dark:border-white/10 opacity-65 hover:opacity-100"
                      }`}
                    >
                      <img
                        src={getFileUrl(img.id!)}
                        alt={img.title || `${component.name} - ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain rounded-lg"
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {/* Markdown Description & Parametric Table */}
            <div className="p-6 sm:p-8">
              <div className="prose dark:prose-invert max-w-none text-slate-600 dark:text-slate-300 text-sm sm:text-base leading-relaxed space-y-4 [&_code]:font-mono [&_table]:w-full [&_table]:border-collapse [&_table]:rounded-xl [&_table]:overflow-hidden [&_th]:bg-slate-100 dark:[&_th]:bg-white/[0.05] [&_th]:text-slate-800 dark:[&_th]:text-slate-200 [&_th]:px-4 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-xs [&_th]:uppercase [&_th]:tracking-wider [&_td]:px-4 [&_td]:py-2.5 [&_td]:font-mono [&_td]:text-xs sm:[&_td]:text-sm [&_td]:border-t [&_td]:border-slate-200 dark:[&_td]:border-white/10 [&_tr]:bg-transparent!">
                <MDEditor.Markdown
                  source={(() => {
                    const raw = (
                      component.description || "*No description provided.*"
                    ).trim();
                    const lines = raw.split(/\r?\n/);
                    const cleaned: string[] = [];
                    let inTechSpecs = false;
                    let techSpecTableStarted = false;

                    for (let i = 0; i < lines.length; i++) {
                      const line = lines[i].trim();

                      if (
                        i === 0 &&
                        /^#{1,3}\s+/.test(line) &&
                        line
                          .replace(/^#{1,3}\s+/, "")
                          .trim()
                          .toLowerCase() ===
                          (component.name || "").trim().toLowerCase()
                      ) {
                        cleaned.push("### Component Overview");
                        continue;
                      }

                      if (/^###\s+Technical Specifications/i.test(line)) {
                        inTechSpecs = true;
                        techSpecTableStarted = false;
                        cleaned.push(lines[i]);
                        continue;
                      } else if (/^#{1,4}\s+/.test(line)) {
                        inTechSpecs = false;
                      }

                      if (
                        inTechSpecs &&
                        /^-\s+\*\*([^*]+)\*\*\s*:\s*(.+)$/.test(line)
                      ) {
                        const match = line.match(
                          /^-\s+\*\*([^*]+)\*\*\s*:\s*(.+)$/
                        );
                        if (match) {
                          if (!techSpecTableStarted) {
                            cleaned.push("| Parameter | Specification |");
                            cleaned.push("| :--- | :--- |");
                            techSpecTableStarted = true;
                          }
                          cleaned.push(
                            `| **${match[1].trim()}** | ${match[2]
                              .trim()
                              .replace(/、/g, ", ")} |`
                          );
                          continue;
                        }
                      }

                      if (/^\*\*[^*]+\*\*\s*:/.test(line)) {
                        cleaned.push(`- ${line}`);
                      } else {
                        cleaned.push(lines[i]);
                      }
                    }

                    return cleaned.join("\n").trim() || "*No description provided.*";
                  })()}
                  style={{ backgroundColor: "transparent", color: "inherit" }}
                />
              </div>
            </div>
          </CardSpotlight>

          {/* Technical Metadata Bento Tiles */}
          <CardSpotlight className="p-6 sm:p-8">
            <h3 className="text-lg font-bold mb-5 flex items-center gap-2.5 text-slate-900 dark:text-white">
              <span className="flex size-8 items-center justify-center rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-500">
                <Cpu className="w-4 h-4" />
              </span>
              Classification & Keywords
            </h3>

            <div
              className={`grid grid-cols-1 ${
                component.value ? "sm:grid-cols-4" : "sm:grid-cols-3"
              } gap-3.5 mb-5`}
            >
              {component.value && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1a] border border-cyan-500/25">
                  <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                    Nominal Value (SI)
                  </p>
                  <p className="font-mono font-bold text-sm text-cyan-600 dark:text-cyan-300">
                    {formatSiValue(component.value, component.unit)}
                  </p>
                  <p className="font-mono text-[10px] text-slate-400 mt-0.5">
                    SI: {component.value}
                    {component.unit ? ` ${component.unit}` : ""}
                  </p>
                </div>
              )}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1a] border border-slate-200/70 dark:border-white/8">
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                  Package / Footprint
                </p>
                <p className="font-mono font-bold text-sm text-cyan-600 dark:text-cyan-300">
                  {packageName}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1a] border border-slate-200/70 dark:border-white/8">
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                  Category
                </p>
                <p className="font-bold text-sm text-slate-900 dark:text-slate-100">
                  {categoryName}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1a] border border-slate-200/70 dark:border-white/8">
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                  Subcategory
                </p>
                <p className="font-bold text-sm text-slate-900 dark:text-slate-100">
                  {subcategoryName || "—"}
                </p>
              </div>
            </div>

            {keywordList.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {keywordList.map((keyword, idx) => (
                  <TechBadge key={idx} tone="slate" mono size="sm">
                    {typeof keyword === "string" ? keyword.trim() : keyword}
                  </TechBadge>
                ))}
              </div>
            )}
          </CardSpotlight>

          {/* Additional Documents & Files */}
          {allFiles.length > 0 && (
            <CardSpotlight className="p-6 sm:p-8">
              <h3 className="text-lg font-bold mb-5 flex items-center gap-2.5 text-slate-900 dark:text-white">
                <span className="flex size-8 items-center justify-center rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
                  <Paperclip className="w-4 h-4" />
                </span>
                Additional Documents & CAD Assets
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {allFiles.map((file: any, idx: number) => {
                  if (!file.id) return null;
                  return (
                    <a
                      key={idx}
                      href={getFileUrl(file.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-[#080d1a] border border-slate-200/80 dark:border-white/10 hover:border-cyan-400/50 transition-all group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="size-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-white/10 flex items-center justify-center text-slate-400 group-hover:text-cyan-400 transition-colors shrink-0">
                          <File className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate block">
                            {file.title || `Document ${idx + 1}`}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 uppercase">
                            ASSET FILE
                          </span>
                        </div>
                      </div>
                      <Download className="w-4 h-4 text-slate-400 group-hover:text-cyan-400 shrink-0 ml-2" />
                    </a>
                  );
                })}
              </div>
            </CardSpotlight>
          )}
        </div>

        {/* Right Column (4 cols): Stock Telemetry, Pricing, Barcodes & Quick Actions */}
        <div className="lg:col-span-4 space-y-6">
          <BackgroundGradient className="p-6">
            <h3 className="text-base font-bold mb-4 text-slate-900 dark:text-white">
              Inventory Telemetry
            </h3>

            {/* Total Available Units */}
            <div className="rounded-2xl p-4 mb-4 flex items-center justify-between border border-cyan-500/25 bg-gradient-to-r from-cyan-500/12 via-sky-500/8 to-indigo-500/10">
              <div>
                <p className="text-[11px] text-cyan-600 dark:text-cyan-300 font-bold uppercase tracking-wider mb-0.5">
                  Available Stock
                </p>
                <p className="text-3xl sm:text-4xl font-black font-mono text-slate-900 dark:text-white">
                  {component.quantity_available}{" "}
                  <span className="text-xs font-sans font-semibold text-slate-400">
                    units
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowStockModal(true)}
                title="Adjust stock"
                className="size-11 rounded-2xl bg-gradient-to-br from-cyan-500 to-indigo-600 text-white flex items-center justify-center shadow-lg shadow-cyan-500/25 hover:scale-105 transition-transform cursor-pointer"
              >
                <Package className="w-5 h-5" />
              </button>
            </div>

            {/* Unit Price & Total Stock Value */}
            <div className="grid grid-cols-2 gap-3 mb-6">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#080d1a] border border-slate-200/80 dark:border-white/10 flex flex-col justify-between min-h-[78px]">
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Unit Price
                  </span>
                  <button
                    type="button"
                    onClick={handleAutoEstimatePrice}
                    disabled={isEstimatingPrice}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold text-cyan-600 dark:text-cyan-300 bg-cyan-500/15 border border-cyan-500/25 hover:bg-cyan-500/25 transition-all cursor-pointer disabled:opacity-50"
                    title="Auto-estimate price via supplier URL, LCSC, or AI"
                  >
                    {isEstimatingPrice ? (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-2.5 h-2.5" />
                    )}
                    <span>{component.price ? "Sync" : "Price"}</span>
                  </button>
                </div>
                <p className="text-base sm:text-lg font-black font-mono text-slate-900 dark:text-white truncate">
                  {component.price !== null &&
                  component.price !== undefined &&
                  !isNaN(Number(component.price))
                    ? `€${
                        Number(component.price) < 1 && Number(component.price) > 0
                          ? Number(component.price)
                              .toFixed(4)
                              .replace(/0+$/, "")
                              .replace(/\.$/, ".00")
                          : Number(component.price).toFixed(2)
                      }`
                    : "—"}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-500/8 dark:bg-emerald-500/10 border border-emerald-500/25 flex flex-col justify-between min-h-[78px]">
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Total Value
                  </span>
                  <Coins className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                </div>
                <p className="text-base sm:text-lg font-black font-mono text-emerald-600 dark:text-emerald-400 truncate">
                  {component.price !== null &&
                  component.price !== undefined &&
                  !isNaN(Number(component.price))
                    ? `€${(
                        Number(component.price) *
                        (Number(component.quantity_available) || 0)
                      ).toFixed(2)}`
                    : "—"}
                </p>
              </div>
            </div>

            {/* Technical Logistics References */}
            <div className="space-y-3.5 mb-6 text-sm">
              <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50/80 dark:bg-[#080d1a]/80 border border-slate-200/70 dark:border-white/8">
                <MapPin className="w-4 h-4 text-indigo-400 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-400">Storage Location</p>
                  <p className="text-xs sm:text-sm font-bold font-mono text-slate-900 dark:text-slate-100 truncate">
                    {locationName}{" "}
                    <span className="text-cyan-500">({locationId})</span>
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50/80 dark:bg-[#080d1a]/80 border border-slate-200/70 dark:border-white/8">
                <Tag className="w-4 h-4 text-cyan-400 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-400">
                    Packet Reference (LCSC / MPN)
                  </p>
                  <p className="text-xs sm:text-sm font-bold font-mono text-slate-900 dark:text-slate-100 truncate">
                    {component.packet_reference || "N/A"}
                  </p>
                </div>
              </div>

              {/* Scannable Barcodes Section */}
              <div className="pt-1">
                <div className="flex items-center gap-2 mb-2.5">
                  <QrCode className="w-4 h-4 text-slate-400" />
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Bag Barcodes / SKUs
                  </span>
                </div>

                {component.barcode ? (
                  <div className="space-y-3">
                    {(typeof component.barcode === "string"
                      ? component.barcode
                      : String(component.barcode)
                    )
                      .split(";")
                      .filter((b) => b.trim())
                      .map((code, idx) => (
                        <div
                          key={idx}
                          className="group relative rounded-xl border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-[#080d1a] p-3"
                        >
                          <div className="flex justify-between items-center mb-2">
                            <div className="flex items-center gap-1.5">
                              <Zap className="w-3.5 h-3.5 text-amber-500" />
                              <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-slate-400">
                                ElectroStock
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setPrintModalBarcode(code)}
                              className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-white/15 bg-white dark:bg-slate-900 px-2.5 py-1 text-[10px] font-semibold text-slate-600 dark:text-slate-200 hover:border-cyan-400 hover:text-cyan-400 transition-colors cursor-pointer"
                              title="Print Label"
                            >
                              <Printer className="w-3 h-3" />
                              <span>Print</span>
                            </button>
                          </div>

                          {/* Pure white ticket surface for physical scanner contrast */}
                          <div className="w-full flex flex-col items-center justify-center bg-white rounded-lg p-3 border border-slate-200">
                            <BarcodeGenerator
                              value={code}
                              height={38}
                              displayValue={false}
                              background="transparent"
                              width={1.45}
                              margin={0}
                            />
                            <div className="text-center text-[11px] font-mono mt-1.5 tracking-[0.2em] font-bold text-slate-900">
                              {code}
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="text-xs font-mono text-slate-400">
                    No barcode assigned
                  </p>
                )}
              </div>
            </div>

            {/* Datasheet & Source Links */}
            <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 flex flex-col gap-2.5">
              {component.datasheet && (
                <a
                  href={getFileUrl(
                    typeof component.datasheet === "object" && component.datasheet
                      ? (component.datasheet as any).id
                      : component.datasheet
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-11 rounded-full bg-gradient-to-r from-cyan-500 via-sky-500 to-indigo-600 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-[0_8px_24px_-6px_rgba(14,165,233,0.5),inset_0_1px_0_0_rgba(255,255,255,0.4)] hover:brightness-110 transition-all"
                >
                  <FileText className="w-4 h-4" />
                  <span>Open Datasheet PDF</span>
                </a>
              )}
              {component.url && (
                <a
                  href={
                    component.url.startsWith("http")
                      ? component.url
                      : `https://${component.url}`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-10 rounded-full border border-slate-200 dark:border-white/15 bg-white/80 dark:bg-white/[0.04] text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 hover:border-cyan-400/50 transition-colors"
                >
                  <ShoppingCart className="w-4 h-4 text-cyan-500" />
                  <span>Supplier Page</span>
                </a>
              )}
            </div>
          </BackgroundGradient>

          {/* Quick Actions Card */}
          <CardSpotlight className="p-6">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-400 mb-4">
              Quick Actions
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <Link
                to={`/inventory/edit/${component.id}`}
                className="flex items-center justify-center gap-2 h-10 rounded-full border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] hover:border-cyan-400/50 text-xs font-semibold transition-colors"
              >
                <Edit2 className="w-3.5 h-3.5 text-cyan-500" />
                <span>Edit</span>
              </Link>
              <button
                type="button"
                onClick={handleShare}
                className="flex items-center justify-center gap-2 h-10 rounded-full border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] hover:border-cyan-400/50 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-indigo-400" />
                <span>Copy Link</span>
              </button>
              <button
                type="button"
                onClick={() => navigate(`/inventory/add?clone=${component.id}`)}
                className="flex items-center justify-center gap-2 h-10 rounded-full border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] hover:border-cyan-400/50 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-emerald-400" />
                <span>Clone</span>
              </button>
              <button
                type="button"
                onClick={() => setShowDeleteModal(true)}
                className="flex items-center justify-center gap-2 h-10 rounded-full border border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </CardSpotlight>
        </div>
      </div>

      {/* Similar Components Section */}
      {relatedComponents.length > 0 && (
        <div className="mt-12">
          <h3 className="text-lg font-bold mb-5 flex items-center gap-2.5 text-slate-900 dark:text-white">
            <span className="flex size-8 items-center justify-center rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-500">
              <Package className="w-4 h-4" />
            </span>
            Similar Components
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {relatedComponents.map((item) => (
              <CardSpotlight key={item.id} className="group">
                <Link to={`/inventory/${item.id}`} className="block p-4">
                  <div className="aspect-[4/3] rounded-xl bg-slate-100 dark:bg-[#070b15] mb-3 overflow-hidden relative border border-slate-200/70 dark:border-white/8">
                    {item.main_image ? (
                      <img
                        src={getFileUrl(item.main_image)}
                        alt={item.name}
                        className="w-full h-full object-contain p-2 group-hover:scale-105 transition-transform duration-500"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-slate-600">
                        <Cpu className="w-8 h-8" />
                      </div>
                    )}
                    <div className="absolute top-2 right-2">
                      <TechBadge
                        tone={item.quantity_available > 0 ? "emerald" : "red"}
                        mono
                      >
                        {item.quantity_available} pcs
                      </TechBadge>
                    </div>
                  </div>
                  <h4 className="font-bold text-slate-900 dark:text-white text-sm truncate group-hover:text-cyan-400 transition-colors">
                    {item.name}
                  </h4>
                  <p className="text-xs font-mono text-slate-400 mt-0.5 truncate">
                    {item.packet_reference || `#${item.id}`}
                  </p>
                </Link>
              </CardSpotlight>
            ))}
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <AnimatedModal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        showCloseButton
      >
        <div className="p-6">
          <div className="size-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mb-4 text-rose-500">
            <Trash2 className="w-6 h-6" />
          </div>
          <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">
            Delete Component?
          </h3>
          <p className="text-slate-500 dark:text-slate-400 text-sm mb-6">
            Permanently remove <strong>{component.name}</strong> from Directus?
            This action cannot be undone.
          </p>
          <div className="flex gap-2.5 justify-end">
            <GradientPillButton
              variant="secondary"
              onClick={() => setShowDeleteModal(false)}
            >
              Cancel
            </GradientPillButton>
            <GradientPillButton variant="danger" onClick={handleDelete}>
              <Trash2 className="w-4 h-4" />
              <span>Delete</span>
            </GradientPillButton>
          </div>
        </div>
      </AnimatedModal>

      {/* Stock Update Modal */}
      <AnimatedModal
        isOpen={showStockModal}
        onClose={() => setShowStockModal(false)}
        showCloseButton
        className="max-w-sm"
      >
        <div className="p-6">
          <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-5">
            Adjust Stock Quantity
          </h3>

          <div className="flex items-center justify-center gap-5 mb-5">
            <button
              type="button"
              onClick={() => setStockAdjustment((prev) => prev - 1)}
              className="size-11 rounded-full border border-slate-200 dark:border-white/15 bg-slate-100 dark:bg-white/5 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:border-rose-400 hover:text-rose-400 font-mono font-bold text-xl transition-colors cursor-pointer"
            >
              -
            </button>
            <div className="flex flex-col items-center w-28">
              <span className="text-4xl font-black font-mono text-slate-900 dark:text-white">
                {(Number(component.quantity_available) || 0) + stockAdjustment}
              </span>
              <span
                className={`text-xs font-mono font-bold mt-0.5 ${
                  stockAdjustment > 0
                    ? "text-emerald-400"
                    : stockAdjustment < 0
                    ? "text-rose-400"
                    : "text-slate-400"
                }`}
              >
                {stockAdjustment > 0 ? `+${stockAdjustment}` : stockAdjustment}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setStockAdjustment((prev) => prev + 1)}
              className="size-11 rounded-full border border-slate-200 dark:border-white/15 bg-slate-100 dark:bg-white/5 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:border-emerald-400 hover:text-emerald-400 font-mono font-bold text-xl transition-colors cursor-pointer"
            >
              +
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2 mb-6">
            {[-5, +5, +10, +50].map((delta) => (
              <button
                key={delta}
                type="button"
                onClick={() => setStockAdjustment((prev) => prev + delta)}
                className="py-1.5 rounded-full border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] hover:border-cyan-400/50 text-xs font-mono font-bold text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
              >
                {delta > 0 ? `+${delta}` : delta}
              </button>
            ))}
          </div>

          <GradientPillButton
            variant="primary"
            onClick={handleUpdateStock}
            disabled={isUpdating}
            className="w-full"
          >
            {isUpdating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>Confirm Update</span>
          </GradientPillButton>
        </div>
      </AnimatedModal>

      {/* Unified Print Selection Modal */}
      <AnimatedModal
        isOpen={Boolean(printModalBarcode)}
        onClose={() => setPrintModalBarcode(null)}
        className="w-[92vw] h-[90vh] max-w-6xl flex flex-col"
      >
        {printModalBarcode && (
          <>
            <div className="flex flex-wrap gap-3 justify-between items-center px-6 py-4 border-b border-slate-200 dark:border-white/10 shrink-0">
              <div className="flex flex-wrap items-center gap-4">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Print Barcode Label
                </h3>
                <AnimatedPillTabs<"pdf" | "fichero">
                  layoutId="component-print-mode-tabs"
                  value={printMode}
                  onChange={setPrintMode}
                  options={[
                    { value: "pdf", label: "PDF (A4)" },
                    { value: "fichero", label: "Thermal BLE" },
                  ]}
                />
              </div>
              <button
                type="button"
                onClick={() => setPrintModalBarcode(null)}
                className="flex size-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 w-full h-[calc(100%-69px)] relative bg-slate-100 dark:bg-[#080c17] flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
              {printMode === "fichero" ? (
                <FicheroBatchMode barcodes={[printModalBarcode]} />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 overflow-y-auto relative">
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mb-6 max-w-sm text-center">
                    The label will automatically center on an A4 sheet during physical printing.
                  </p>
                  <div
                    id="modal-print-container"
                    className="bg-white p-12 border border-slate-300 rounded-2xl flex flex-col items-center justify-center relative min-w-[300px] min-h-[150px] shadow-xl print:shadow-none print:border-none"
                  >
                    <div className="flex justify-between items-start mb-4 w-[250px]">
                      <div className="flex items-center gap-1.5">
                        <Zap className="w-4 h-4 text-orange-500" />
                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                          ElectroStock
                        </span>
                      </div>
                      <span className="text-[9px] font-mono text-slate-500">
                        v2.5
                      </span>
                    </div>
                    <div className="flex flex-col items-center justify-center w-[250px]">
                      <BarcodeGenerator
                        value={printModalBarcode}
                        height={50}
                        displayValue={false}
                        background="transparent"
                        width={1.8}
                        margin={0}
                      />
                      <div className="text-center text-xs font-mono mt-2 tracking-[0.2em] font-bold text-slate-900">
                        {printModalBarcode}
                      </div>
                    </div>
                  </div>
                  <div className="mt-8 no-print">
                    <GradientPillButton
                      variant="primary"
                      size="lg"
                      onClick={() => window.print()}
                    >
                      <Printer className="w-4 h-4" />
                      <span>Print A4 Label</span>
                    </GradientPillButton>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </AnimatedModal>
    </motion.main>
  );
}
