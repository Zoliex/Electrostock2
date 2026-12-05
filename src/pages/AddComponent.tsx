import React, { useState, useEffect } from "react";
import { motion } from "motion/react";
import {
  Settings,
  FileText,
  Package,
  X,
  AlertTriangle,
  Loader2,
  Sparkles,
  Search,
  Globe,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  RotateCcw,
  PlusCircle,
  ExternalLink,
  FileSpreadsheet
} from "lucide-react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  directus,
  Box,
  ComponentPackage,
  ComponentType,
  Component
} from "../lib/directus";
import { readItems, uploadFiles, createItem, readItem, updateItem } from "@directus/sdk";
import { BarcodeScanner } from "../components/BarcodeScanner";
import {
  inferCategoryValueSpec,
  toHumanValueAndUnit,
  toSiValueAndUnit,
} from "../lib/units";
import {
  fetchLcscComponent,
  normalizeLcscCode,
  formatLcscMarkdown,
  LcscComponentInfo,
  fetchLcscAssetsAsFiles,
  downloadAssetAsFile,
  parseLcscBagScan
} from "../lib/lcsc";
import {
  ComponentFormData,
  ProceduralState,
  StepValidationErrors,
  focusClasses,
  mergeKeywords,
  buildCategoriesPromptInfo,
  matchCategoryAndSubcategory,
  matchPackageOption
} from "../components/add-component/types";
import {
  getResistorSvgString,
  getInductorSvgString,
  getTransistorSvgString,
  getCapacitorSvgString,
  svgStringToBlob
} from "../components/add-component/ProceduralVisuals";
import { StepBasics } from "../components/add-component/StepBasics";
import { StepSpecs } from "../components/add-component/StepSpecs";
import { StepInventory } from "../components/add-component/StepInventory";
import { DatasheetSearchModal } from "../components/add-component/DatasheetSearchModal";
import { LcscOrderImportModal } from "../components/add-component/LcscOrderImportModal";
import { BackgroundGradient } from "../components/ui/background-gradient";
import { CardSpotlight } from "../components/ui/card-spotlight";
import { GradientPillButton } from "../components/ui/gradient-pill-button";
import { Input, Textarea } from "../components/ui/input";
import { Label, LabelInputContainer } from "../components/ui/label";
import { AnimatedModal } from "../components/ui/animated-modal";
import { TechBadge } from "../components/ui/tech-badge";

const DRAFT_STORAGE_KEY = "electrostock_add_component_draft_v1";

const DEFAULT_PROCEDURAL_STATE: ProceduralState = {
  isResistor: false,
  isInductor: false,
  isTransistor: false,
  isCapacitor: false,
  capacitorType: "Ceramic",
  bandCount: 4,
  resistorValue: "",
  inductanceValue: "",
  transistorValue: "",
  capacitorValue: "",
  tolerance: "5%",
  tempCo: "100ppm",
  resistorUnit: "Ω",
  inductorUnit: "µH",
  transistorUnit: "",
  capacitorUnit: "µF",
  isBatchMode: false,
  batchItems: [{ value: "", quantity: 1, unit: "" }]
};

const STEPS = [
  {
    id: 1,
    title: "Identification & Basics",
    shortTitle: "Basics",
    subtitle: "Name, category, package & keywords",
    icon: Settings
  },
  {
    id: 2,
    title: "Specs & Datasheet",
    shortTitle: "Specs & PDF",
    subtitle: "Technical markdown, image & datasheet",
    icon: FileText
  },
  {
    id: 3,
    title: "Inventory & Storage",
    shortTitle: "Inventory",
    subtitle: "Location, quantity & bag barcodes",
    icon: Package
  }
];

export function AddComponent() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const cloneId = searchParams.get("clone");
  const isEditMode = !!id;
  const isCloneMode = !!cloneId;

  // Stepper State
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [stepErrors, setStepErrors] = useState<StepValidationErrors>({});
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);

  // Success Confirmation State
  const [savedSuccessState, setSavedSuccessState] = useState<{
    componentId?: number | string | null;
    name: string;
    count: number;
    categoryLabel: string;
    packageLabel: string;
    locationLabel: string;
    barcodesCount: number;
    hasDatasheet: boolean;
  } | null>(null);

  // Barcodes & Scanner
  const [barcodes, setBarcodes] = useState<string[]>([]);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [showScanner, setShowScanner] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);

  // AI & Lookup Modals
  const [aiProposal, setAiProposal] = useState<{
    category?: string;
    subcategory?: string;
    package?: string;
    isExistingCategoryName?: boolean;
    existingEmptyCategoryId?: number;
    createCategory?: boolean;
    createPackage?: boolean;
  } | null>(null);
  const [isCreatingProposal, setIsCreatingProposal] = useState(false);
  const [lcscAiPromptData, setLcscAiPromptData] = useState<LcscComponentInfo | null>(null);
  const [showDatasheetSearchModal, setShowDatasheetSearchModal] = useState(false);
  const [showLcscOrderImportModal, setShowLcscOrderImportModal] = useState(false);

  // Editor & AI status
  const [previewMode, setPreviewMode] = useState(false);
  const [isAiFilling, setIsAiFilling] = useState(false);
  const [settings, setSettings] = useState({ enableAiSuggestions: true });
  const [isSearchingImages, setIsSearchingImages] = useState(false);

  // Procedural / Batch State
  const [procedural, setProcedural] = useState<ProceduralState>(DEFAULT_PROCEDURAL_STATE);

  // Web Image Search Modal
  const [searchResults, setSearchResults] = useState<{ url: string; title: string }[]>([]);
  const [showImageSearchModal, setShowImageSearchModal] = useState<{
    type: "main" | "additional" | "datasheet";
    query: string;
  } | null>(null);

  // Options State
  const [categories, setCategories] = useState<ComponentType[]>([]);
  const [packages, setPackages] = useState<ComponentPackage[]>([]);
  const [locations, setLocations] = useState<Box[]>([]);
  const [isLoadingOptions, setIsLoadingOptions] = useState(true);

  // Form Data State
  const [formData, setFormData] = useState<ComponentFormData>({
    name: "",
    category: "",
    subcategory: "",
    pkg: "",
    description: "",
    quantity: 0,
    price: "",
    value: "",
    unit: "",
    storageLocation: "",
    packetReference: "",
    referenceUrl: ""
  });

  // Tags State
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");

  // File Upload States
  const [mainImage, setMainImage] = useState<File | null>(null);
  const [datasheet, setDatasheet] = useState<File | null>(null);
  const [linkedDatasheetUrl, setLinkedDatasheetUrl] = useState<string>("");
  const [additionalImages, setAdditionalImages] = useState<File[]>([]);
  const [additionalFiles, setAdditionalFiles] = useState<File[]>([]);

  // Existing Files State (for Edit / Clone Mode)
  const [existingMainImage, setExistingMainImage] = useState<string | null>(null);
  const [existingDatasheet, setExistingDatasheet] = useState<string | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);

  // Category / Package / LCSC Modals
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [showPackageModal, setShowPackageModal] = useState(false);
  const [showLcscModal, setShowLcscModal] = useState(false);
  const [lcscSearchCode, setLcscSearchCode] = useState("");
  const [isLcscLoading, setIsLcscLoading] = useState(false);
  const [lastLcscData, setLastLcscData] = useState<LcscComponentInfo | null>(null);
  const [editingCategory, setEditingCategory] = useState<ComponentType | null>(null);
  const [editingPackage, setEditingPackage] = useState<ComponentPackage | null>(null);

  // Modal Form States
  const [modalName, setModalName] = useState("");
  const [modalSubcategory, setModalSubcategory] = useState("");
  const [isModalSaving, setIsModalSaving] = useState(false);

  // 1. Restore uncommitted draft from sessionStorage in Add Mode
  useEffect(() => {
    if (isEditMode || isCloneMode) {
      setHasRestoredDraft(true);
      return;
    }
    try {
      const rawDraft = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (rawDraft) {
        const parsed = JSON.parse(rawDraft);
        if (parsed.formData) setFormData((prev) => ({ ...prev, ...parsed.formData }));
        if (Array.isArray(parsed.tags)) setTags(parsed.tags);
        if (Array.isArray(parsed.barcodes)) setBarcodes(parsed.barcodes);
        if (parsed.procedural) setProcedural((prev) => ({ ...prev, ...parsed.procedural }));
        if (typeof parsed.currentStep === "number" && parsed.currentStep >= 1 && parsed.currentStep <= 3) {
          setCurrentStep(parsed.currentStep);
        }
        if (parsed.linkedDatasheetUrl) setLinkedDatasheetUrl(parsed.linkedDatasheetUrl);
        if (parsed.lastLcscData) setLastLcscData(parsed.lastLcscData);
      }
    } catch (e) {
      console.warn("Failed to restore component draft from sessionStorage:", e);
    } finally {
      setHasRestoredDraft(true);
    }
  }, [isEditMode, isCloneMode]);

  // 2. Persist uncommitted draft to sessionStorage in Add Mode
  useEffect(() => {
    if (isEditMode || isCloneMode || !hasRestoredDraft || savedSuccessState) return;
    try {
      const payload = {
        formData,
        tags,
        barcodes,
        procedural,
        currentStep,
        linkedDatasheetUrl,
        lastLcscData
      };
      sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {
      console.warn("Failed to save component draft to sessionStorage:", e);
    }
  }, [
    formData,
    tags,
    barcodes,
    procedural,
    currentStep,
    linkedDatasheetUrl,
    lastLcscData,
    isEditMode,
    isCloneMode,
    hasRestoredDraft,
    savedSuccessState
  ]);

  // Global Hardware Barcode Scanner Listener
  useEffect(() => {
    let buffer = "";
    let lastKeyTime = Date.now();

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (showLcscOrderImportModal) return;
      const currentTime = Date.now();
      const char = e.key;

      if (currentTime - lastKeyTime > 100) {
        buffer = "";
      }
      lastKeyTime = currentTime;

      if (char === "Enter") {
        if (buffer.length > 2) {
          const activeTag = document.activeElement?.tagName;
          if (activeTag !== "INPUT" && activeTag !== "TEXTAREA") {
            const parsed = parseLcscBagScan(buffer);
            const newBarcode = parsed.internalBagBarcode || parsed.rawNormalized;
            if (newBarcode && !barcodes.includes(newBarcode)) {
              setBarcodes((prev) => [...prev, newBarcode]);
              toast.success(`Barcode added: ${newBarcode}`);
            }
            if (parsed.lcscPartNumber) {
              setFormData((prev) => ({
                ...prev,
                packetReference: prev.packetReference || parsed.lcscPartNumber || ""
              }));
            }
          }
        }
        buffer = "";
      } else if (char.length === 1) {
        buffer += char;
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [barcodes, showLcscOrderImportModal]);

  // Fetch Directus Options (Categories, Packages, Boxes)
  useEffect(() => {
    const fetchOptions = async () => {
      try {
        const [fetchedCategories, fetchedPackages, fetchedLocations] = await Promise.all([
          directus.request(readItems("components_types")),
          directus.request(readItems("components_packages")),
          directus.request(readItems("boxes"))
        ]);

        setCategories(fetchedCategories);
        setPackages(fetchedPackages);
        setLocations(fetchedLocations);

        if (!isEditMode && !isCloneMode) {
          setFormData((prev) => ({
            ...prev,
            category: prev.category || (fetchedCategories.length > 0 ? fetchedCategories[0].id.toString() : ""),
            pkg: prev.pkg || (fetchedPackages.length > 0 ? fetchedPackages[0].id.toString() : ""),
            storageLocation:
              prev.storageLocation || (fetchedLocations.length > 0 ? fetchedLocations[0].id.toString() : "")
          }));
        }
      } catch (error) {
        console.error("Error fetching options from Directus:", error);
      } finally {
        setIsLoadingOptions(false);
      }
    };

    fetchOptions();
  }, [isEditMode, isCloneMode]);

  // Load App Settings
  useEffect(() => {
    fetch("/api/settings")
      .then((res) => res.json())
      .then((data) => {
        if (data && typeof data.enableAiSuggestions === "boolean") {
          setSettings(data);
        }
      })
      .catch((err) => console.error("Failed to load settings", err));
  }, []);

  // Load Existing Component in Edit or Clone Mode
  useEffect(() => {
    const fetchId = id || cloneId;
    if (!fetchId) return;

    const fetchComponent = async () => {
      try {
        const component = (await directus.request(
          readItem("components", Number(fetchId), {
            fields: ["*", "type.*", "package.*", "location.*"] as any
          })
        )) as unknown as Component;

        const humanValUnit = toHumanValueAndUnit(component.value, component.unit);

        setFormData({
          name: isCloneMode ? `${component.name} (Copy)` : component.name,
          category:
            typeof component.type === "object"
              ? component.type?.id?.toString() || ""
              : String(component.type || ""),
          subcategory: typeof component.type === "object" ? component.type?.subcategory || "" : "",
          pkg:
            typeof component.package === "object"
              ? component.package?.id?.toString() || ""
              : String(component.package || ""),
          description: component.description || "",
          quantity: isCloneMode ? 0 : component.quantity_available || 0,
          price:
            component.price !== null && component.price !== undefined
              ? String(component.price)
              : "",
          value: humanValUnit.value || "",
          unit: humanValUnit.unit || "",
          storageLocation:
            typeof component.location === "object"
              ? component.location?.id?.toString() || ""
              : String(component.location || ""),
          packetReference: component.packet_reference || "",
          referenceUrl: component.url || ""
        });

        setTags(component.keywords || []);
        if (!isCloneMode && component.barcode) {
          setBarcodes(component.barcode.split(";").filter((b) => b.trim() !== ""));
        } else {
          setBarcodes([]);
        }

        setExistingMainImage(component.main_image as string);
        setExistingDatasheet(component.datasheet as string);
      } catch (error) {
        console.error("Error fetching component:", error);
        toast.error("Failed to load component details");
        navigate("/inventory");
      }
    };

    fetchComponent();
  }, [id, cloneId, navigate, isCloneMode]);

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: name === "quantity" ? Number(value) : value
    }));
    if (stepErrors[name]) {
      setStepErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const addSingleTag = (raw: string) => {
    const newTag = raw.trim().toUpperCase();
    if (newTag && !tags.includes(newTag)) {
      setTags((prev) => [...prev, newTag]);
      if (stepErrors.tags) {
        setStepErrors((prev) => {
          const next = { ...prev };
          delete next.tags;
          return next;
        });
      }
    }
  };

  const handleTagKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      if (tagInput.trim()) {
        addSingleTag(tagInput);
        setTagInput("");
      }
    }
  };

  const removeTag = (tagToRemove: string) => {
    setTags(tags.filter((t) => t !== tagToRemove));
  };

  const handleBarcodeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (barcodeInput.trim()) {
        const parsed = parseLcscBagScan(barcodeInput);
        const newBarcode = parsed.internalBagBarcode || parsed.rawNormalized;
        if (newBarcode && !barcodes.includes(newBarcode)) {
          setBarcodes([...barcodes, newBarcode]);
        }
        if (parsed.lcscPartNumber) {
          setFormData((prev) => ({
            ...prev,
            packetReference: prev.packetReference || parsed.lcscPartNumber || ""
          }));
        }
        setBarcodeInput("");
      }
    }
  };

  const removeBarcode = (codeToRemove: string) => {
    setBarcodes(barcodes.filter((b) => b !== codeToRemove));
  };

  const isProcedural =
    procedural.isResistor ||
    procedural.isInductor ||
    procedural.isTransistor ||
    procedural.isCapacitor;

  // Clear mainImage validation error once an image or procedural generator is selected
  useEffect(() => {
    if ((mainImage || existingMainImage || isProcedural) && stepErrors.mainImage) {
      setStepErrors((prev) => {
        const next = { ...prev };
        delete next.mainImage;
        return next;
      });
    }
  }, [mainImage, existingMainImage, isProcedural, stepErrors.mainImage]);

  // Step Validation Logic
  const validateStep = (stepToCheck: number): boolean => {
    const errors: StepValidationErrors = {};

    // Auto-commit any text left in tagInput before checking Step 1
    let effectiveTags = tags;
    if (stepToCheck === 1 && tagInput.trim()) {
      const autoTag = tagInput.trim().toUpperCase();
      if (!tags.includes(autoTag)) {
        effectiveTags = [...tags, autoTag];
        setTags(effectiveTags);
      }
      setTagInput("");
    }

    if (stepToCheck === 1) {
      if (!formData.name.trim()) {
        errors.name = "Component name or part number is required.";
      }
      if (!formData.category) {
        errors.category = "Please select or create a category.";
      }
      if (effectiveTags.length === 0) {
        errors.tags = "Please add at least one keyword/tag (type and press Enter).";
      }
      if (procedural.isBatchMode) {
        const validBatch = procedural.batchItems.filter((i) => i.value.trim());
        if (validBatch.length === 0) {
          errors.batchItems = "Please enter a value for at least one batch item.";
        }
      }
    } else if (stepToCheck === 2) {
      if (!formData.description.trim()) {
        errors.description = "Component description and specifications are required.";
      }
      if (!isProcedural && !mainImage && !existingMainImage) {
        errors.mainImage = "Please upload a main image, search the web, or select a component preset in Step 1.";
      }
    } else if (stepToCheck === 3) {
      if (!formData.storageLocation) {
        errors.storageLocation = "Please select a storage location.";
      }
      if (!procedural.isBatchMode && Number(formData.quantity) < 0) {
        errors.quantity = "Quantity cannot be negative.";
      }
    }

    setStepErrors(errors);

    if (Object.keys(errors).length > 0) {
      const firstError = Object.values(errors)[0];
      toast.error(firstError);
      return false;
    }
    return true;
  };

  const handleNextStep = () => {
    if (validateStep(currentStep)) {
      setCurrentStep((prev) => Math.min(3, prev + 1));
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handlePrevStep = () => {
    setStepErrors({});
    setCurrentStep((prev) => Math.max(1, prev - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleStepClick = (targetStep: number) => {
    if (targetStep === currentStep) return;
    if (targetStep < currentStep) {
      setStepErrors({});
      setCurrentStep(targetStep);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    // Validate intermediate steps before jumping forward
    for (let s = currentStep; s < targetStep; s++) {
      if (!validateStep(s)) {
        setCurrentStep(s);
        return;
      }
    }
    setCurrentStep(targetStep);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleClearDraft = () => {
    sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    setFormData({
      name: "",
      category: categories.length > 0 ? categories[0].id.toString() : "",
      subcategory: "",
      pkg: packages.length > 0 ? packages[0].id.toString() : "",
      description: "",
      quantity: 0,
      price: "",
      value: "",
      unit: "",
      storageLocation: locations.length > 0 ? locations[0].id.toString() : "",
      packetReference: "",
      referenceUrl: ""
    });
    setTags([]);
    setTagInput("");
    setBarcodes([]);
    setBarcodeInput("");
    setMainImage(null);
    setDatasheet(null);
    setLinkedDatasheetUrl("");
    setAdditionalImages([]);
    setAdditionalFiles([]);
    setProcedural(DEFAULT_PROCEDURAL_STATE);
    setLastLcscData(null);
    setStepErrors({});
    setCurrentStep(1);
    setSavedSuccessState(null);
    toast.success("Form reset to a clean state");
  };

  // Category & Package Modals
  const openCategoryModal = (category?: ComponentType) => {
    if (category) {
      setEditingCategory(category);
      setModalName(category.name);
      setModalSubcategory(category.subcategory || "");
    } else {
      setEditingCategory(null);
      setModalName("");
      setModalSubcategory("");
    }
    setShowCategoryModal(true);
  };

  const openPackageModal = (pkg?: ComponentPackage) => {
    if (pkg) {
      setEditingPackage(pkg);
      setModalName(pkg.name);
    } else {
      setEditingPackage(null);
      setModalName("");
    }
    setShowPackageModal(true);
  };

  const handleSaveCategory = async () => {
    const trimmedName = modalName.trim();
    const trimmedSub = modalSubcategory.trim();
    if (!trimmedName) return;

    const duplicate = categories.some((c) => {
      if (editingCategory && c.id === editingCategory.id) return false;
      return (
        c.name.trim().toLowerCase() === trimmedName.toLowerCase() &&
        (c.subcategory || "").trim().toLowerCase() === trimmedSub.toLowerCase()
      );
    });
    if (duplicate) {
      toast.error(
        trimmedSub
          ? `Category "${trimmedName} - ${trimmedSub}" already exists`
          : `Category "${trimmedName}" already exists`
      );
      return;
    }

    setIsModalSaving(true);
    try {
      if (editingCategory) {
        await directus.request(
          updateItem("components_types", editingCategory.id, {
            name: trimmedName,
            subcategory: trimmedSub
          })
        );
        setCategories((prev) =>
          prev.map((c) =>
            c.id === editingCategory.id ? { ...c, name: trimmedName, subcategory: trimmedSub } : c
          )
        );
        toast.success("Category updated");
      } else {
        const newCat = (await directus.request(
          createItem("components_types", {
            name: trimmedName,
            subcategory: trimmedSub
          })
        )) as ComponentType;
        setCategories((prev) => [...prev, newCat]);
        setFormData((prev) => ({ ...prev, category: String(newCat.id), subcategory: trimmedSub }));
        toast.success("Category created");
      }
      setShowCategoryModal(false);
    } catch (e) {
      console.error(e);
      toast.error("Failed to save category");
    } finally {
      setIsModalSaving(false);
    }
  };

  const handleSavePackage = async () => {
    const trimmedName = modalName.trim();
    if (!trimmedName) return;

    const duplicate = packages.some((p) => {
      if (editingPackage && p.id === editingPackage.id) return false;
      return p.name.trim().toLowerCase() === trimmedName.toLowerCase();
    });
    if (duplicate) {
      toast.error(`Package "${trimmedName}" already exists`);
      return;
    }

    setIsModalSaving(true);
    try {
      if (editingPackage) {
        await directus.request(
          updateItem("components_packages", editingPackage.id, {
            name: trimmedName
          })
        );
        setPackages((prev) =>
          prev.map((p) => (p.id === editingPackage.id ? { ...p, name: trimmedName } : p))
        );
        toast.success("Package updated");
      } else {
        const newPkg = (await directus.request(
          createItem("components_packages", {
            name: trimmedName
          })
        )) as ComponentPackage;
        setPackages((prev) => [...prev, newPkg]);
        setFormData((prev) => ({ ...prev, pkg: String(newPkg.id) }));
        toast.success("Package created");
      }
      setShowPackageModal(false);
    } catch (e) {
      console.error(e);
      toast.error("Failed to save package");
    } finally {
      setIsModalSaving(false);
    }
  };

  // AI Research & Classification
  const runAiResearchAndApply = async (options?: {
    componentName?: string;
    lcscData?: LcscComponentInfo;
    onlyClassification?: boolean;
  }) => {
    const targetName = (options?.componentName || options?.lcscData?.name || formData.name).trim();
    if (!targetName) {
      toast.error("Please enter a component name first");
      return;
    }

    setIsAiFilling(true);
    const toastId = toast.loading(
      options?.onlyClassification
        ? `AI is determining keywords, package, and category for ${targetName}...`
        : "AI is researching the component..."
    );

    try {
      const contextParts: string[] = [];
      const lcscInfo = options?.lcscData || lastLcscData;

      if (lcscInfo) {
        contextParts.push(
          `LCSC Part: ${lcscInfo.lcscPartNumber}`,
          `Name: ${lcscInfo.name}`,
          `Manufacturer: ${lcscInfo.manufacturer}`,
          `MPN: ${lcscInfo.manufacturerPartNumber}`,
          `Distributor Category: ${lcscInfo.category} / ${lcscInfo.subcategory}`,
          `Distributor Package/Footprint: ${lcscInfo.package}`,
          `Parameters: ${lcscInfo.parameters.map((p) => `${p.name}=${p.value}`).join(", ")}`
        );
      } else {
        try {
          const searchResponse = await fetch(`/api/search-images?q=${encodeURIComponent(targetName)}`);
          if (searchResponse.ok) {
            const imgResults = await searchResponse.json();
            if (Array.isArray(imgResults) && imgResults.length > 0) {
              contextParts.push(
                imgResults
                  .slice(0, 5)
                  .map((r: any) => r.title)
                  .join("\n")
              );
            }
          }
        } catch (searchErr) {
          console.warn("Optional search context failed, continuing with AI research:", searchErr);
        }
      }

      const categoriesInfo = buildCategoriesPromptInfo(categories);
      const packagesInfo = packages.map((p) => p.name).join(", ");

      const aiResponse = await fetch("/api/ai-research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: targetName,
          context: contextParts.join("\n"),
          categoriesInfo,
          packagesInfo,
          onlyClassification: Boolean(options?.onlyClassification)
        })
      });

      if (!aiResponse.ok) {
        const errJson = await aiResponse.json().catch(() => ({}));
        throw new Error(errJson.error || "Failed to get AI research");
      }
      const data = await aiResponse.json();

      const catMatch = matchCategoryAndSubcategory(categories, data.category, data.subcategory);
      const pkgMatch = matchPackageOption(packages, data.package);

      const aiHuman = toHumanValueAndUnit(data.value, data.unit);

      setFormData((prev) => ({
        ...prev,
        description:
          !options?.onlyClassification && data.description
            ? data.description
            : prev.description || data.description || "",
        category: catMatch.matched ? String(catMatch.matched.id) : prev.category,
        subcategory: catMatch.matched ? catMatch.matched.subcategory || "" : prev.subcategory,
        pkg: pkgMatch.matched ? String(pkgMatch.matched.id) : prev.pkg,
        packetReference: prev.packetReference || data.packet_reference || "",
        value: prev.value || aiHuman.value || "",
        unit: prev.value ? prev.unit : aiHuman.unit || prev.unit || ""
      }));

      if (data.keywords && Array.isArray(data.keywords)) {
        setTags((prev) => mergeKeywords(prev, data.keywords));
      }

      const hasCategoryProposal = Boolean(catMatch.proposedCategory || catMatch.proposedSubcategory);
      const hasPackageProposal = Boolean(pkgMatch.proposedPackage);

      if (hasCategoryProposal || hasPackageProposal) {
        setAiProposal({
          category: catMatch.proposedCategory,
          subcategory: catMatch.proposedSubcategory,
          package: pkgMatch.proposedPackage,
          isExistingCategoryName: catMatch.isExistingCategoryName,
          existingEmptyCategoryId: catMatch.existingEmptyCategoryId,
          createCategory: hasCategoryProposal,
          createPackage: hasPackageProposal
        });
        toast.success(
          "AI determined the classification and suggested new category/package options!",
          { id: toastId, duration: 5000 }
        );
      } else {
        toast.success(
          <div className="flex flex-col gap-2">
            <p>
              {options?.onlyClassification
                ? "AI has set keywords, category, and package!"
                : "AI has filled the fields!"}
            </p>
            {!options?.onlyClassification && (
              <button
                type="button"
                onClick={() => setShowImageSearchModal({ type: "main", query: targetName })}
                className="text-[10px] font-bold uppercase tracking-wider bg-primary text-white px-2 py-1 rounded hover:bg-primary/90 transition-colors w-fit"
              >
                Search for images now
              </button>
            )}
          </div>,
          { id: toastId, duration: 5000 }
        );
      }
    } catch (error: any) {
      console.error("AI Fill Error:", error);
      toast.error(error.message || "AI failed to research the component", { id: toastId });
    } finally {
      setIsAiFilling(false);
    }
  };

  const handleAiFill = async () => {
    if (!settings.enableAiSuggestions) return;
    await runAiResearchAndApply();
  };

  // Shared logic to apply a selected catalog part (from either Live Part Search or LCSC Import)
  const applyCatalogPartToForm = async (
    data: LcscComponentInfo,
    mode: "full" | "datasheet_only" = "full"
  ) => {
    setLastLcscData(data);

    const resolvedPdfUrl = data.officialDatasheetUrl || data.datasheetUrl || "";
    if (resolvedPdfUrl) {
      setLinkedDatasheetUrl(resolvedPdfUrl);
    }

    if (mode === "datasheet_only") {
      const toastId = toast.loading(`Downloading datasheet PDF for ${data.name}...`);
      try {
        const cleanName = (data.name || "component").replace(/[^a-zA-Z0-9_-]/g, "_");
        const pdfFile = await downloadAssetAsFile(
          data.datasheetUrl || resolvedPdfUrl,
          `${cleanName}_datasheet.pdf`,
          "application/pdf"
        );
        if (pdfFile) {
          setDatasheet(pdfFile);
          setFormData((prev) => ({
            ...prev,
            referenceUrl: prev.referenceUrl || resolvedPdfUrl || data.productUrl
          }));
          toast.success(`Attached datasheet PDF for ${data.name}!`, { id: toastId });
        } else {
          setFormData((prev) => ({
            ...prev,
            referenceUrl: resolvedPdfUrl || data.productUrl || prev.referenceUrl
          }));
          toast.info(`Linked datasheet URL for ${data.name} to Reference URL.`, { id: toastId });
        }
      } catch {
        toast.error("Failed to download PDF directly; linked URL saved.", { id: toastId });
      }
      return;
    }

    // Full Part & Datasheet Auto-Fill
    const catMatch = matchCategoryAndSubcategory(categories, data.category, data.subcategory);
    const pkgMatch = matchPackageOption(packages, data.package);

    setFormData((prev) => ({
      ...prev,
      name: data.name || prev.name,
      description: formatLcscMarkdown(data),
      category: catMatch.matched ? String(catMatch.matched.id) : prev.category,
      subcategory: catMatch.matched ? catMatch.matched.subcategory || "" : prev.subcategory,
      pkg: pkgMatch.matched ? String(pkgMatch.matched.id) : prev.pkg,
      price:
        prev.price ||
        (data.unitPrice !== null && data.unitPrice !== undefined ? String(data.unitPrice) : ""),
      packetReference: data.lcscPartNumber || data.manufacturerPartNumber || prev.packetReference,
      referenceUrl: data.productUrl || resolvedPdfUrl || prev.referenceUrl
    }));

    // NOTE: Never automatically fill Barcodes / SKUs on catalog/LCSC import.
    // Physical bags have their own internal SKU/barcode scanned by the user.

    const baseKeywords = [
      data.lcscPartNumber,
      data.name,
      data.manufacturer,
      data.package && data.package !== "Standard" ? data.package : "",
      data.lcscPartNumber ? "LCSC" : ""
    ].filter(Boolean);
    setTags((prev) => mergeKeywords(prev, baseKeywords));

    // Clear any Step 1/2 errors that were just satisfied
    setStepErrors({});

    const assetToastId = toast.loading(
      `Downloading datasheet PDF & product photos for ${data.name}...`
    );
    try {
      const assets = await fetchLcscAssetsAsFiles(data);
      if (assets.mainImage) setMainImage(assets.mainImage);
      if (assets.datasheet) setDatasheet(assets.datasheet);
      if (assets.additionalImages.length > 0) setAdditionalImages(assets.additionalImages);
      if (assets.additionalFiles.length > 0) setAdditionalFiles(assets.additionalFiles);

      toast.success(
        <div className="flex flex-col gap-1">
          <p className="font-bold">Part & Datasheet Auto-Filled!</p>
          <p className="text-xs text-slate-500">
            {data.name} {data.manufacturer ? `(${data.manufacturer})` : ""}
          </p>
          <p className="text-[11px] text-primary">
            Specs, photos, and PDF datasheet attached. Barcodes left blank for bag scanning.
          </p>
        </div>,
        { id: assetToastId, duration: 4000 }
      );
    } catch (assetErr) {
      console.warn("Asset auto-download warning:", assetErr);
      toast.success(`Metadata populated for ${data.name}!`, { id: assetToastId });
    }

    // Prompt user whether to use AI to determine keywords, package, and category
    setLcscAiPromptData(data);
  };

  // Manual Datasheet URL Fallback Handler
  const handleManualDatasheetUrl = async (url: string) => {
    const trimmed = url.trim();
    if (!trimmed) return;

    setLinkedDatasheetUrl(trimmed);
    setFormData((prev) => ({
      ...prev,
      referenceUrl: prev.referenceUrl || trimmed
    }));

    const toastId = toast.loading("Downloading & attaching datasheet from URL...");
    try {
      const cleanName = (formData.name || "component").replace(/[^a-zA-Z0-9_-]/g, "_");
      const file = await downloadAssetAsFile(trimmed, `${cleanName}_datasheet.pdf`, "application/pdf");
      if (file && file.size > 100) {
        setDatasheet(file);
        toast.success("Datasheet PDF downloaded and attached to component!", { id: toastId });
      } else {
        toast.success("Datasheet URL linked to component record!", { id: toastId });
      }
    } catch {
      toast.success("Datasheet URL linked to component record!", { id: toastId });
    }
  };

  const handleLcscImport = async (codeToFetch?: string) => {
    const rawInput = (codeToFetch || lcscSearchCode || formData.name).trim();
    const code = normalizeLcscCode(rawInput);
    if (!code) {
      toast.error("Please enter a valid LCSC part code (e.g. C2040)");
      return;
    }

    setIsLcscLoading(true);
    const toastId = toast.loading(`Fetching full details for ${code} from LCSC...`);

    try {
      const data = await fetchLcscComponent(code);
      if (!data) {
        toast.error(`Component ${code} was not found on LCSC.`, { id: toastId });
        return;
      }
      toast.dismiss(toastId);
      setShowLcscModal(false);
      await applyCatalogPartToForm(data, "full");
    } catch (err: any) {
      console.error("LCSC Import failed:", err);
      toast.error(err.message || "Failed to import component from LCSC", { id: toastId });
    } finally {
      setIsLcscLoading(false);
    }
  };

  const handleAutoFillAssets = async () => {
    const rawCode =
      normalizeLcscCode(formData.name) ||
      normalizeLcscCode(formData.packetReference) ||
      normalizeLcscCode(formData.referenceUrl) ||
      (lastLcscData?.lcscPartNumber ? normalizeLcscCode(lastLcscData.lcscPartNumber) : "") ||
      (barcodes.length > 0 ? normalizeLcscCode(barcodes[0]) : "");

    if (rawCode && rawCode.startsWith("C") && /^C\d+$/.test(rawCode)) {
      setIsLcscLoading(true);
      const toastId = toast.loading(`Auto-filling all assets for ${rawCode}...`);
      try {
        const data = await fetchLcscComponent(rawCode, { includeSvg: true });
        if (data) {
          const assets = await fetchLcscAssetsAsFiles(data);
          let filledCount = 0;
          if (assets.mainImage) {
            setMainImage(assets.mainImage);
            filledCount++;
          }
          if (assets.datasheet) {
            setDatasheet(assets.datasheet);
            filledCount++;
          }
          if (assets.additionalImages.length > 0) {
            setAdditionalImages(assets.additionalImages);
            filledCount += assets.additionalImages.length;
          }
          if (assets.additionalFiles.length > 0) {
            setAdditionalFiles(assets.additionalFiles);
            filledCount += assets.additionalFiles.length;
          }
          toast.success(`Successfully auto-filled ${filledCount} asset file(s) for ${data.name}!`, {
            id: toastId
          });
          return;
        }
      } catch (e: any) {
        console.warn("LCSC asset fill failed, trying web image fallback...", e);
      } finally {
        setIsLcscLoading(false);
      }
    }

    if (formData.name.trim()) {
      const toastId = toast.loading(`Auto-searching web images for "${formData.name}"...`);
      try {
        const res = await fetch(`/api/search-images?q=${encodeURIComponent(formData.name)}`);
        if (res.ok) {
          const results = await res.json();
          if (results && results.length > 0) {
            const imgRes = await fetch(`/api/proxy-download?url=${encodeURIComponent(results[0].url)}`);
            if (imgRes.ok) {
              const blob = await imgRes.blob();
              setMainImage(
                new File([blob], `${formData.name.replace(/\s+/g, "_")}_main.jpg`, {
                  type: blob.type
                })
              );
              toast.success("Main image auto-filled from web!", { id: toastId });
              return;
            }
          }
        }
        toast.info(
          "No automatic web image found. Try 'Lookup Datasheet & Part' to search distributor catalogs.",
          { id: toastId }
        );
      } catch {
        toast.error("Failed to auto-fill assets", { id: toastId });
      }
    } else {
      toast.error("Please enter a component name or LCSC code first.");
    }
  };

  const handleSearchImages = async (query: string) => {
    if (!query.trim()) return;

    setIsSearchingImages(true);
    setSearchResults([]);
    try {
      const response = await fetch(`/api/search-images?q=${encodeURIComponent(query)}`);
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to fetch images");
      }

      const results = await response.json();
      if (results && results.length > 0) {
        setSearchResults(results);
      } else {
        toast.info("No images found for this search");
      }
    } catch (error: any) {
      console.error("Image Search Error:", error);
      toast.error(error.message || "Failed to search for images");
    } finally {
      setIsSearchingImages(false);
    }
  };

  const selectWebImage = async (url: string) => {
    if (!showImageSearchModal) return;

    const toastId = toast.loading("Downloading image...");
    try {
      let response = await fetch(`/api/proxy-download?url=${encodeURIComponent(url)}`);
      if (!response.ok) {
        response = await fetch(url);
      }
      if (!response.ok) throw new Error("Failed to download image");
      const blob = await response.blob();
      const file = new File([blob], "web-image.jpg", { type: blob.type || "image/jpeg" });

      if (showImageSearchModal.type === "main") {
        setMainImage(file);
      } else if (showImageSearchModal.type === "datasheet") {
        setDatasheet(file);
      } else {
        setAdditionalImages((prev) => [...prev, file]);
      }

      setShowImageSearchModal(null);
      toast.success("Image added!", { id: toastId });
    } catch (error) {
      console.error("Image Download Error:", error);
      toast.error("Failed to download image. It might be protected.", { id: toastId });
    }
  };

  // Final Form Submission (Preserves Exact Directus Schema & Relations)
  const handleSave = async () => {
    // Validate all 3 steps before submitting
    if (!validateStep(1)) {
      setCurrentStep(1);
      return;
    }
    if (!validateStep(2)) {
      setCurrentStep(2);
      return;
    }
    if (!validateStep(3)) {
      setCurrentStep(3);
      return;
    }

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
      batchItems
    } = procedural;

    setIsSaving(true);
    const toastId = toast.loading(isEditMode ? "Updating component..." : "Saving component...");
    try {
      const itemsToSave = isBatchMode
        ? batchItems.filter((i) => i.value.trim())
        : [
            {
              value: isResistor
                ? resistorValue
                : isInductor
                ? inductanceValue
                : isTransistor
                ? transistorValue
                : isCapacitor
                ? capacitorValue
                : "",
              quantity: Number(formData.quantity),
              unit: isResistor
                ? resistorUnit
                : isInductor
                ? inductorUnit
                : isTransistor
                ? ""
                : isCapacitor
                ? capacitorUnit
                : "",
              type: isCapacitor ? capacitorType : undefined
            }
          ];

      if (itemsToSave.length === 0) {
        throw new Error("No items to save. Please add at least one value.");
      }

      const total = itemsToSave.length;
      let current = 0;
      setUploadProgress({ current: 0, total });

      let uploadedMainImageId = existingMainImage;
      let uploadedDatasheetId = existingDatasheet;

      // Upload files once if not procedural
      if (!isProcedural) {
        if (mainImage) {
          const mainImageFormData = new FormData();
          mainImageFormData.append("file", mainImage);
          const mainImageRes = await directus.request(uploadFiles(mainImageFormData));
          uploadedMainImageId = (mainImageRes as any).id;
        }
        if (datasheet) {
          const datasheetFormData = new FormData();
          datasheetFormData.append("file", datasheet);
          const datasheetRes = await directus.request(uploadFiles(datasheetFormData));
          uploadedDatasheetId = (datasheetRes as any).id;
        }
      }

      // Upload additional files once
      const uploadedAdditionalImageIds: string[] = [];
      const uploadedAdditionalFileIds: string[] = [];

      if (additionalImages.length > 0) {
        for (const file of additionalImages) {
          const fileData = new FormData();
          fileData.append("file", file);
          const fileRes = await directus.request(uploadFiles(fileData));
          uploadedAdditionalImageIds.push((fileRes as any).id);
        }
      }

      if (additionalFiles.length > 0) {
        for (const file of additionalFiles) {
          const fileData = new FormData();
          fileData.append("file", file);
          const fileRes = await directus.request(uploadFiles(fileData));
          uploadedAdditionalFileIds.push((fileRes as any).id);
        }
      }

      let lastCreatedComponentId: string | number | null = id ? Number(id) : null;

      for (const item of itemsToSave) {
        current++;
        setUploadProgress({ current, total });
        let mainImageId = uploadedMainImageId;
        let datasheetId = uploadedDatasheetId;

        if (isProcedural) {
          const itemUnit =
            (item as any).unit || (isResistor ? resistorUnit : isInductor ? inductorUnit : "");
          const svgString = isResistor
            ? getResistorSvgString(item.value, itemUnit, tolerance, tempCo, bandCount)
            : isInductor
            ? getInductorSvgString(item.value, itemUnit, tolerance)
            : isTransistor
            ? getTransistorSvgString(item.value)
            : getCapacitorSvgString(item.value, itemUnit, (item as any).type || capacitorType);

          const blob = await svgStringToBlob(svgString);
          const file = new File([blob], `${item.value.replace(/[^a-z0-9]/gi, "_")}.png`, {
            type: "image/png"
          });

          const imageFormData = new FormData();
          imageFormData.append("file", file);
          const imageRes = await directus.request(uploadFiles(imageFormData));
          mainImageId = (imageRes as any).id;
          datasheetId = mainImageId;
        }

        const parsedPrice =
          formData.price && formData.price.trim() !== ""
            ? parseFloat(formData.price.replace(",", "."))
            : null;

        const selectedCatObj = categories.find((c) => c.id === Number(formData.category));
        const catHintSi = inferCategoryValueSpec(
          selectedCatObj?.name,
          selectedCatObj?.subcategory
        ).siUnit;

        const rawEntryValue = isBatchMode ? item.value || null : formData.value.trim() || null;
        const rawEntryUnit = isBatchMode
          ? item.unit || null
          : formData.value.trim()
          ? formData.unit.trim() || null
          : null;
        const siStored = toSiValueAndUnit(rawEntryValue, rawEntryUnit, catHintSi);

        const componentData: any = {
          name: isBatchMode
            ? `${formData.name} (${item.value}${item.unit ? " " + item.unit : ""})`
            : formData.name,
          description: formData.description,
          quantity_available: item.quantity,
          price: parsedPrice !== null && !isNaN(parsedPrice) ? parsedPrice : null,
          value: siStored.value,
          unit: siStored.value ? siStored.unit : null,
          location:
            formData.storageLocation && formData.storageLocation !== "0"
              ? formData.storageLocation
              : null,
          url: formData.referenceUrl || linkedDatasheetUrl || null,
          keywords: [
            ...tags,
            ...(isResistor
              ? ["resistor", item.value]
              : isInductor
              ? ["inductor", item.value]
              : isTransistor
              ? ["transistor", item.value]
              : isCapacitor
              ? ["capacitor", item.value]
              : [])
          ],
          packet_reference: formData.packetReference || null,
          package: formData.pkg && formData.pkg !== "0" ? Number(formData.pkg) : null,
          type: formData.category && formData.category !== "0" ? Number(formData.category) : null,
          barcode: isBatchMode
            ? (item as any).barcode || null
            : barcodes.length > 0
            ? barcodes.join(";")
            : null
        };

        if (mainImageId) {
          componentData.main_image = mainImageId;
        }
        if (datasheetId) {
          componentData.datasheet = datasheetId;
        }

        let componentId: string | number | null = id ? Number(id) : null;

        if (isEditMode && id && !isBatchMode) {
          await directus.request(updateItem("components", Number(id), componentData));
          if (componentData.value) {
            fetch(`/api/agent/component/${Number(id)}/resolve`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                value: componentData.value,
                unit: componentData.unit,
              }),
            })
              .then(() => window.dispatchEvent(new Event("agent-proposals-updated")))
              .catch(() => {});
          }
        } else {
          const newComponentRes = await directus.request(createItem("components", componentData));
          componentId = (newComponentRes as any).id;
        }
        lastCreatedComponentId = componentId;

        if (uploadedAdditionalImageIds.length > 0 && componentId) {
          for (const fileId of uploadedAdditionalImageIds) {
            await directus.request(
              createItem("components_files", {
                components_id: Number(componentId),
                directus_files_id: fileId
              })
            );
          }
        }

        if (uploadedAdditionalFileIds.length > 0 && componentId) {
          for (const fileId of uploadedAdditionalFileIds) {
            await directus.request(
              createItem("components_files_1", {
                components_id: Number(componentId),
                directus_files_id: fileId
              })
            );
          }
        }
      }

      // Clear saved draft on success
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);

      const selectedCat = categories.find((c) => String(c.id) === String(formData.category));
      const selectedPkg = packages.find((p) => String(p.id) === String(formData.pkg));
      const selectedLoc = locations.find((l) => String(l.id) === String(formData.storageLocation));

      toast.success(
        isEditMode && !isBatchMode
          ? "Component updated successfully!"
          : `Successfully saved ${itemsToSave.length} component(s)!`,
        { id: toastId }
      );

      setSavedSuccessState({
        componentId: lastCreatedComponentId,
        name: formData.name,
        count: itemsToSave.length,
        categoryLabel: selectedCat
          ? `${selectedCat.name}${selectedCat.subcategory ? ` - ${selectedCat.subcategory}` : ""}`
          : "Uncategorized",
        packageLabel: selectedPkg ? selectedPkg.name : "Standard",
        locationLabel: selectedLoc ? `${selectedLoc.name} (${selectedLoc.unique_id})` : "Assigned",
        barcodesCount: barcodes.length,
        hasDatasheet: Boolean(datasheet || existingDatasheet || linkedDatasheetUrl || isProcedural)
      });
    } catch (error: any) {
      console.error("Error saving component:", error);
      toast.error(error.message || "Failed to save component.", { id: toastId });
    } finally {
      setIsSaving(false);
      setUploadProgress(null);
    }
  };

  return (
    <>
      <main className="flex flex-1 justify-center py-6 sm:py-8 px-4 sm:px-6 lg:px-12 pb-10">
        <div className="layout-content-container flex flex-col max-w-[1060px] flex-1 space-y-7">
          {/* Clean Minimalist Page Header */}
          <div className="flex flex-wrap justify-between items-center gap-3">
            <h1 className="text-slate-900 dark:text-white text-2xl sm:text-3xl font-extrabold tracking-tight">
              {isEditMode
                ? "Edit Component"
                : isCloneMode
                ? "Clone Component"
                : "Add Component"}
            </h1>

            {!savedSuccessState && (
              <div className="flex items-center gap-2 shrink-0">
                {!isEditMode && !isCloneMode && (
                  <GradientPillButton
                    variant="secondary"
                    size="sm"
                    onClick={handleClearDraft}
                    title="Reset all fields"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </GradientPillButton>
                )}
                <GradientPillButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowCancelModal(true)}
                >
                  Cancel
                </GradientPillButton>
              </div>
            )}
          </div>

          {/* Optimistic Success Confirmation Card */}
          {savedSuccessState ? (
            <BackgroundGradient className="p-8 sm:p-10 text-center space-y-6 my-4">
              <div className="size-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>

              <div className="space-y-1.5">
                <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white">
                  {isEditMode
                    ? "Component Updated Successfully!"
                    : "Component Added to Inventory!"}
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {savedSuccessState.count > 1
                    ? `${savedSuccessState.count} batch variants of "${savedSuccessState.name}" have been registered.`
                    : `"${savedSuccessState.name}" is now stored and indexed in Directus.`}
                </p>
              </div>

              <div className="max-w-xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-3 text-left p-4 rounded-2xl bg-slate-50 dark:bg-[#080d1a] border border-slate-200 dark:border-white/10 text-xs">
                <div>
                  <span className="text-slate-400 block font-semibold uppercase text-[10px]">
                    Category
                  </span>
                  <span className="font-bold text-slate-800 dark:text-slate-200 truncate block mt-0.5">
                    {savedSuccessState.categoryLabel}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block font-semibold uppercase text-[10px]">
                    Package
                  </span>
                  <span className="font-mono font-bold text-cyan-600 dark:text-cyan-300 truncate block mt-0.5">
                    {savedSuccessState.packageLabel}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block font-semibold uppercase text-[10px]">
                    Location
                  </span>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-200 truncate block mt-0.5">
                    {savedSuccessState.locationLabel}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block font-semibold uppercase text-[10px]">
                    Datasheet
                  </span>
                  <span className="font-mono font-bold text-emerald-500 block mt-0.5">
                    {savedSuccessState.hasDatasheet ? "Attached" : "None"}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <GradientPillButton
                  variant="primary"
                  size="md"
                  onClick={handleClearDraft}
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>Add Another Component</span>
                </GradientPillButton>
                {savedSuccessState.componentId && savedSuccessState.count === 1 && (
                  <GradientPillButton
                    variant="secondary"
                    size="md"
                    onClick={() =>
                      navigate(`/inventory/${savedSuccessState.componentId}`)
                    }
                  >
                    <ExternalLink className="w-4 h-4 text-cyan-500" />
                    <span>View Component Details</span>
                  </GradientPillButton>
                )}
                <GradientPillButton
                  variant="secondary"
                  size="md"
                  onClick={() => navigate("/inventory")}
                >
                  Go to Inventory
                </GradientPillButton>
              </div>
            </BackgroundGradient>
          ) : (
            <>
              {/* Redesigned Sleek Stepper Progress Bar */}
              <div className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/85 dark:bg-[#0c1222]/85 backdrop-blur-xl p-2 sm:p-2.5 shadow-[0_8px_30px_-12px_rgba(15,23,42,0.12)]">
                <nav aria-label="Component Entry Progress">
                  <div className="grid grid-cols-3 gap-1.5 sm:gap-2 relative">
                    {STEPS.map((step) => {
                      const Icon = step.icon;
                      const isActive = currentStep === step.id;
                      const isCompleted = currentStep > step.id;

                      return (
                        <button
                          key={step.id}
                          type="button"
                          onClick={() => handleStepClick(step.id)}
                          className={`group relative flex flex-col sm:flex-row items-center gap-2 sm:gap-3 px-3 py-2.5 rounded-xl text-center sm:text-left transition-colors cursor-pointer overflow-hidden ${
                            isActive
                              ? "text-white"
                              : isCompleted
                              ? "text-blue-600 dark:text-blue-300 hover:bg-blue-500/5"
                              : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-white/[0.03]"
                          }`}
                        >
                          {isActive && (
                            <motion.div
                              layoutId="wizard-active-step-bg"
                              transition={{ type: "spring", stiffness: 380, damping: 30 }}
                              className="absolute inset-0 rounded-xl bg-gradient-to-r from-blue-600 via-blue-700 to-indigo-800 shadow-[0_6px_20px_-6px_rgba(37,99,235,0.55),inset_0_1px_0_0_rgba(255,255,255,0.25)]"
                            />
                          )}
                          <div
                            className={`relative z-10 size-7 sm:size-8 rounded-full flex items-center justify-center font-mono font-bold text-xs shrink-0 transition-all ${
                              isActive
                                ? "bg-white/20 text-white"
                                : isCompleted
                                ? "bg-blue-500/15 border border-blue-500/30 text-blue-500 dark:text-blue-300"
                                : "bg-slate-200/80 dark:bg-white/8 text-slate-500 dark:text-slate-400"
                            }`}
                          >
                            {isCompleted ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Icon className="w-3.5 h-3.5" />
                            )}
                          </div>
                          <div className="relative z-10 min-w-0 flex-1 w-full">
                            <p className="text-xs sm:text-sm font-bold truncate">
                              <span className="hidden sm:inline">
                                {step.id}. {step.shortTitle}
                              </span>
                              <span className="sm:hidden">{step.shortTitle}</span>
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </nav>
              </div>

              {/* Step 1 */}
              {currentStep === 1 && (
                <StepBasics
                  formData={formData}
                  onInputChange={handleInputChange}
                  categories={categories}
                  packages={packages}
                  isLoadingOptions={isLoadingOptions}
                  openCategoryModal={openCategoryModal}
                  openPackageModal={openPackageModal}
                  tags={tags}
                  tagInput={tagInput}
                  setTagInput={setTagInput}
                  handleTagKeyDown={handleTagKeyDown}
                  removeTag={removeTag}
                  procedural={procedural}
                  setProcedural={setProcedural}
                  isAiFilling={isAiFilling}
                  enableAiSuggestions={settings.enableAiSuggestions}
                  onOpenDatasheetSearch={() => setShowDatasheetSearchModal(true)}
                  onOpenOrderImport={() => setShowLcscOrderImportModal(true)}
                  onAiFill={handleAiFill}
                  errors={stepErrors}
                  onAdvanceStep={handleNextStep}
                />
              )}

              {/* Step 2 */}
              {currentStep === 2 && (
                <StepSpecs
                  formData={formData}
                  onInputChange={handleInputChange}
                  setDescription={(val) => {
                    setFormData((prev) => ({ ...prev, description: val }));
                    if (stepErrors.description) {
                      setStepErrors((prev) => {
                        const next = { ...prev };
                        delete next.description;
                        return next;
                      });
                    }
                  }}
                  previewMode={previewMode}
                  setPreviewMode={setPreviewMode}
                  procedural={procedural}
                  mainImage={mainImage}
                  setMainImage={setMainImage}
                  existingMainImage={existingMainImage}
                  datasheet={datasheet}
                  setDatasheet={setDatasheet}
                  existingDatasheet={existingDatasheet}
                  linkedDatasheetUrl={linkedDatasheetUrl}
                  onAttachDatasheetUrl={handleManualDatasheetUrl}
                  additionalImages={additionalImages}
                  setAdditionalImages={setAdditionalImages}
                  additionalFiles={additionalFiles}
                  setAdditionalFiles={setAdditionalFiles}
                  isLcscLoading={isLcscLoading}
                  isAiFilling={isAiFilling}
                  enableAiSuggestions={settings.enableAiSuggestions}
                  onAutoFillAssets={handleAutoFillAssets}
                  onOpenDatasheetSearch={() => setShowDatasheetSearchModal(true)}
                  onOpenImageSearch={(type, query) =>
                    setShowImageSearchModal({ type, query })
                  }
                  onAiFill={handleAiFill}
                  errors={stepErrors}
                />
              )}

              {/* Step 3 */}
              {currentStep === 3 && (
                <StepInventory
                  formData={formData}
                  onInputChange={handleInputChange}
                  onAdjustQuantity={(delta) =>
                    setFormData((prev) => ({
                      ...prev,
                      quantity: Math.max(0, Number(prev.quantity || 0) + delta),
                    }))
                  }
                  locations={locations}
                  categories={categories}
                  packages={packages}
                  isLoadingOptions={isLoadingOptions}
                  barcodes={barcodes}
                  setBarcodes={setBarcodes}
                  barcodeInput={barcodeInput}
                  setBarcodeInput={setBarcodeInput}
                  handleBarcodeKeyDown={handleBarcodeKeyDown}
                  removeBarcode={removeBarcode}
                  onOpenScanner={() => setShowScanner(true)}
                  procedural={procedural}
                  tags={tags}
                  mainImage={mainImage}
                  existingMainImage={existingMainImage}
                  datasheet={datasheet}
                  existingDatasheet={existingDatasheet}
                  linkedDatasheetUrl={linkedDatasheetUrl}
                  additionalImagesCount={additionalImages.length}
                  additionalFilesCount={additionalFiles.length}
                  onJumpToStep={(step) => setCurrentStep(step)}
                  errors={stepErrors}
                />
              )}

              {/* Sticky In-Flow Wizard Navigation Bar (never overlaps sidebar or covers fields) */}
              <div className="sticky bottom-4 z-30 rounded-2xl bg-white/90 dark:bg-[#0c1222]/95 backdrop-blur-2xl border border-slate-200/80 dark:border-white/12 px-4 sm:px-6 py-3.5 shadow-[0_12px_36px_-10px_rgba(0,0,0,0.55)]">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    {currentStep > 1 ? (
                      <GradientPillButton
                        variant="secondary"
                        size="md"
                        onClick={handlePrevStep}
                      >
                        <ArrowLeft className="w-4 h-4" />
                        <span>Back</span>
                      </GradientPillButton>
                    ) : (
                      <span className="text-xs font-mono text-slate-400 hidden sm:inline">
                        Step 1/3 • Identification & Basics
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    {uploadProgress && (
                      <div className="hidden sm:flex flex-col items-end gap-1 mr-2">
                        <div className="text-[10px] font-mono font-bold text-blue-400 uppercase tracking-wider">
                          Uploading {uploadProgress.current}/{uploadProgress.total}
                        </div>
                        <div className="w-28 h-1.5 bg-slate-200 dark:bg-white/10 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-blue-500 to-indigo-500 transition-all duration-300"
                            style={{
                              width: `${
                                (uploadProgress.current / uploadProgress.total) * 100
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {currentStep < 3 ? (
                      <GradientPillButton
                        variant="primary"
                        size="lg"
                        onClick={handleNextStep}
                      >
                        <span>Next: {STEPS[currentStep].shortTitle}</span>
                        <ArrowRight className="w-4 h-4" />
                      </GradientPillButton>
                    ) : (
                      <GradientPillButton
                        variant="emerald"
                        size="lg"
                        onClick={handleSave}
                        disabled={isSaving}
                      >
                        {isSaving ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>{isEditMode ? "Updating..." : "Saving..."}</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-4 h-4" />
                            <span>
                              {isEditMode ? "Update Component" : "Save Component"}
                            </span>
                          </>
                        )}
                      </GradientPillButton>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </main>

      {/* Live Datasheet & Part Lookup Modal */}
      <DatasheetSearchModal
        isOpen={showDatasheetSearchModal}
        initialQuery={formData.name}
        onClose={() => setShowDatasheetSearchModal(false)}
        onSelectPart={applyCatalogPartToForm}
        onManualDatasheetUrl={handleManualDatasheetUrl}
      />

      {/* Cancel Confirmation Modal */}
      <AnimatedModal
        isOpen={showCancelModal}
        onClose={() => setShowCancelModal(false)}
        showCloseButton
        className="max-w-sm"
      >
        <div className="p-6">
          <div className="flex items-center gap-3 mb-4 text-amber-500">
            <div className="p-2.5 bg-amber-500/15 border border-amber-500/30 rounded-xl">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Discard changes?
            </h3>
          </div>
          <p className="text-slate-500 dark:text-slate-400 text-sm mb-6">
            Leave the component wizard? You can continue editing or discard your uncommitted draft.
          </p>
          <div className="flex gap-2.5 justify-end">
            <GradientPillButton
              variant="secondary"
              size="sm"
              onClick={() => setShowCancelModal(false)}
            >
              Keep Editing
            </GradientPillButton>
            <GradientPillButton
              variant="danger"
              size="sm"
              onClick={() => {
                sessionStorage.removeItem(DRAFT_STORAGE_KEY);
                navigate("/inventory");
              }}
            >
              Discard
            </GradientPillButton>
          </div>
        </div>
      </AnimatedModal>

      {/* LCSC AI Classification Prompt Modal */}
      <AnimatedModal
        isOpen={Boolean(lcscAiPromptData)}
        onClose={() => setLcscAiPromptData(null)}
        showCloseButton
      >
        {lcscAiPromptData && (
          <div className="p-6">
            <div className="flex items-center gap-3 mb-4 text-cyan-500">
              <div className="p-2.5 bg-cyan-500/15 border border-cyan-500/30 rounded-xl">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Classify with Gemini AI?
                </h3>
                <p className="text-xs text-slate-500">
                  Optimize Keywords, Footprint & Category
                </p>
              </div>
            </div>
            <p className="text-slate-600 dark:text-slate-300 text-sm mb-4">
              Let AI refine the <strong>Keywords</strong>,{" "}
              <strong>Package</strong>, and <strong>Category</strong> for{" "}
              <strong className="font-mono">{lcscAiPromptData.name}</strong>
              {lcscAiPromptData.lcscPartNumber
                ? ` (${lcscAiPromptData.lcscPartNumber})`
                : ""}
              ?
            </p>
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#080d1a] text-xs space-y-1.5 mb-6">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">
                  Catalog Category:
                </span>
                <span className="text-slate-900 dark:text-white font-medium text-right">
                  {lcscAiPromptData.category}
                  {lcscAiPromptData.subcategory
                    ? ` › ${lcscAiPromptData.subcategory}`
                    : ""}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">
                  Catalog Footprint:
                </span>
                <span className="text-cyan-500 font-mono font-bold text-right">
                  {lcscAiPromptData.package}
                </span>
              </div>
            </div>
            <div className="flex gap-2.5 justify-end">
              <GradientPillButton
                variant="secondary"
                size="sm"
                onClick={() => setLcscAiPromptData(null)}
              >
                Skip AI
              </GradientPillButton>
              <GradientPillButton
                variant="primary"
                size="sm"
                disabled={isAiFilling}
                onClick={async () => {
                  const dataToClassify = lcscAiPromptData;
                  setLcscAiPromptData(null);
                  await runAiResearchAndApply({
                    componentName: dataToClassify.name,
                    lcscData: dataToClassify,
                    onlyClassification: true,
                  });
                }}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Classify with AI</span>
              </GradientPillButton>
            </div>
          </div>
        )}
      </AnimatedModal>

      {/* AI Proposal Modal */}
      <AnimatedModal
        isOpen={Boolean(aiProposal)}
        onClose={() => !isCreatingProposal && setAiProposal(null)}
        showCloseButton={!isCreatingProposal}
      >
        {aiProposal && (
          <div className="p-6">
            <div className="flex items-center gap-3 mb-4 text-cyan-500">
              <div className="p-2.5 bg-cyan-500/15 border border-cyan-500/30 rounded-xl">
                <Sparkles className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                AI Taxonomy Suggestions
              </h3>
            </div>
            <p className="text-slate-500 dark:text-slate-400 text-xs sm:text-sm mb-5">
              Gemini proposed new taxonomy entries not yet in Directus. Review or edit before creating:
            </p>

            <div className="space-y-4 mb-6">
              {(aiProposal.category !== undefined ||
                aiProposal.subcategory !== undefined) && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#080d1a] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-cyan-500 uppercase tracking-wider">
                      {aiProposal.isExistingCategoryName
                        ? "New Subcategory in Existing Category"
                        : "New Category & Subcategory"}
                    </span>
                    <input
                      type="checkbox"
                      checked={aiProposal.createCategory !== false}
                      onChange={(e) =>
                        setAiProposal((prev) =>
                          prev
                            ? { ...prev, createCategory: e.target.checked }
                            : null
                        )
                      }
                      className="size-4 text-cyan-500 rounded border-slate-300 cursor-pointer"
                    />
                  </div>
                  <LabelInputContainer>
                    <Label>Category Name</Label>
                    <Input
                      value={aiProposal.category || ""}
                      onChange={(e) =>
                        setAiProposal((prev) =>
                          prev ? { ...prev, category: e.target.value } : null
                        )
                      }
                      placeholder="e.g. Passives"
                    />
                  </LabelInputContainer>
                  <LabelInputContainer>
                    <Label>Subcategory</Label>
                    <Input
                      value={aiProposal.subcategory || ""}
                      onChange={(e) =>
                        setAiProposal((prev) =>
                          prev ? { ...prev, subcategory: e.target.value } : null
                        )
                      }
                      placeholder="e.g. Capacitors"
                    />
                  </LabelInputContainer>
                </div>
              )}

              {aiProposal.package !== undefined && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#080d1a] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-cyan-500 uppercase tracking-wider">
                      New Package / Footprint
                    </span>
                    <input
                      type="checkbox"
                      checked={aiProposal.createPackage !== false}
                      onChange={(e) =>
                        setAiProposal((prev) =>
                          prev
                            ? { ...prev, createPackage: e.target.checked }
                            : null
                        )
                      }
                      className="size-4 text-cyan-500 rounded border-slate-300 cursor-pointer"
                    />
                  </div>
                  <Input
                    mono
                    value={aiProposal.package || ""}
                    onChange={(e) =>
                      setAiProposal((prev) =>
                        prev ? { ...prev, package: e.target.value } : null
                      )
                    }
                    placeholder="e.g. QFN-56"
                  />
                </div>
              )}
            </div>

            <div className="flex gap-2.5 justify-end">
              <GradientPillButton
                variant="secondary"
                size="sm"
                onClick={() => setAiProposal(null)}
                disabled={isCreatingProposal}
              >
                Ignore
              </GradientPillButton>
              <GradientPillButton
                variant="primary"
                size="sm"
                disabled={isCreatingProposal}
                onClick={async () => {
                  setIsCreatingProposal(true);
                  try {
                    let newCatId = formData.category;
                    let newPkgId = formData.pkg;
                    let newSubcat = formData.subcategory;

                    if (
                      aiProposal.createCategory !== false &&
                      (aiProposal.category?.trim() ||
                        aiProposal.subcategory?.trim())
                    ) {
                      const fallbackCat =
                        categories.find(
                          (c) => String(c.id) === String(formData.category)
                        )?.name || "General";
                      const targetCatName = (
                        aiProposal.category || fallbackCat
                      ).trim();
                      const targetSubName = (
                        aiProposal.subcategory || ""
                      ).trim();

                      const existingPair = categories.find(
                        (c) =>
                          c.name.trim().toLowerCase() ===
                            targetCatName.toLowerCase() &&
                          (c.subcategory || "").trim().toLowerCase() ===
                            targetSubName.toLowerCase()
                      );

                      if (existingPair) {
                        newCatId = String(existingPair.id);
                        newSubcat = existingPair.subcategory || "";
                      } else if (
                        aiProposal.existingEmptyCategoryId &&
                        targetSubName &&
                        categories.some(
                          (c) =>
                            c.id === aiProposal.existingEmptyCategoryId &&
                            c.name.trim().toLowerCase() ===
                              targetCatName.toLowerCase() &&
                            (!c.subcategory || !c.subcategory.trim())
                        )
                      ) {
                        await directus.request(
                          updateItem(
                            "components_types",
                            aiProposal.existingEmptyCategoryId,
                            {
                              name: targetCatName,
                              subcategory: targetSubName,
                            }
                          )
                        );
                        setCategories((prev) =>
                          prev.map((c) =>
                            c.id === aiProposal.existingEmptyCategoryId
                              ? {
                                  ...c,
                                  name: targetCatName,
                                  subcategory: targetSubName,
                                }
                              : c
                          )
                        );
                        newCatId = String(aiProposal.existingEmptyCategoryId);
                        newSubcat = targetSubName;
                      } else {
                        const catRes = (await directus.request(
                          createItem("components_types", {
                            name: targetCatName,
                            subcategory: targetSubName,
                          })
                        )) as ComponentType;
                        newCatId = String(catRes.id);
                        newSubcat = targetSubName;
                        setCategories((prev) => [...prev, catRes]);
                      }
                    }

                    if (
                      aiProposal.createPackage !== false &&
                      aiProposal.package?.trim()
                    ) {
                      const targetPkgName = aiProposal.package.trim();
                      const existingPkg = packages.find(
                        (p) =>
                          p.name.trim().toLowerCase() ===
                          targetPkgName.toLowerCase()
                      );
                      if (existingPkg) {
                        newPkgId = String(existingPkg.id);
                      } else {
                        const pkgRes = (await directus.request(
                          createItem("components_packages", {
                            name: targetPkgName,
                          })
                        )) as ComponentPackage;
                        newPkgId = String(pkgRes.id);
                        setPackages((prev) => [...prev, pkgRes]);
                      }
                    }

                    setFormData((prev) => ({
                      ...prev,
                      category: newCatId,
                      subcategory: newSubcat,
                      pkg: newPkgId,
                    }));

                    toast.success("Created and applied AI suggestions!");
                    setAiProposal(null);
                  } catch (error) {
                    console.error("Failed to create AI proposals", error);
                    toast.error("Failed to create new options");
                  } finally {
                    setIsCreatingProposal(false);
                  }
                }}
              >
                {isCreatingProposal && (
                  <Loader2 className="w-4 h-4 animate-spin" />
                )}
                <span>Create & Apply</span>
              </GradientPillButton>
            </div>
          </div>
        )}
      </AnimatedModal>

      {/* Category CRUD Modal */}
      <AnimatedModal
        isOpen={showCategoryModal}
        onClose={() => setShowCategoryModal(false)}
        showCloseButton
        className="max-w-sm"
      >
        <div className="p-6">
          <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-5">
            {editingCategory ? "Edit Category" : "New Category"}
          </h3>
          <div className="space-y-4">
            <LabelInputContainer>
              <Label>
                Category Name <span className="text-rose-500">*</span>
              </Label>
              <Input
                value={modalName}
                onChange={(e) => setModalName(e.target.value)}
                placeholder="e.g. Microcontrollers"
              />
            </LabelInputContainer>
            <LabelInputContainer>
              <Label>Subcategory</Label>
              <Textarea
                value={modalSubcategory}
                onChange={(e) => setModalSubcategory(e.target.value)}
                className="min-h-[80px] resize-none"
                placeholder="e.g. SMD, ARM Cortex-M, Through-hole..."
              />
            </LabelInputContainer>
          </div>
          <div className="flex gap-2.5 justify-end mt-6">
            <GradientPillButton
              variant="secondary"
              size="sm"
              onClick={() => setShowCategoryModal(false)}
            >
              Cancel
            </GradientPillButton>
            <GradientPillButton
              variant="primary"
              size="sm"
              onClick={handleSaveCategory}
              disabled={isModalSaving || !modalName.trim()}
            >
              {isModalSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{editingCategory ? "Update" : "Create"}</span>
            </GradientPillButton>
          </div>
        </div>
      </AnimatedModal>

      {/* Direct LCSC Import Modal */}
      <AnimatedModal
        isOpen={showLcscModal}
        onClose={() => setShowLcscModal(false)}
        showCloseButton
      >
        <div className="p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="p-2.5 bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 rounded-xl">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Import from LCSC
              </h3>
              <p className="text-xs text-slate-500">
                Datasheet, footprint, pricing & specs
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <LabelInputContainer>
              <Label>
                LCSC Part Number or URL <span className="text-rose-500">*</span>
              </Label>
              <Input
                mono
                autoFocus
                value={lcscSearchCode}
                onChange={(e) => setLcscSearchCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleLcscImport(lcscSearchCode);
                  }
                }}
                placeholder="e.g. C2040, C25349, or paste LCSC link"
              />
              <div className="flex flex-wrap gap-1.5 pt-1 text-xs text-slate-400">
                <span>Examples:</span>
                {["C2040", "C1525", "C25349"].map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLcscSearchCode(code)}
                    className="font-mono text-cyan-500 hover:underline cursor-pointer"
                  >
                    {code}
                  </button>
                ))}
              </div>
            </LabelInputContainer>

            {lastLcscData && (
              <div className="p-3.5 bg-slate-50 dark:bg-[#080d1a] rounded-xl border border-slate-200 dark:border-white/10 text-xs flex flex-col gap-1">
                <span className="font-bold text-slate-900 dark:text-white">
                  {lastLcscData.name} ({lastLcscData.manufacturer})
                </span>
                <span className="font-mono text-slate-500">
                  Package: {lastLcscData.package} • Stock:{" "}
                  {lastLcscData.stock.toLocaleString()}
                </span>
                {lastLcscData.unitPrice && (
                  <span className="font-mono text-emerald-500 font-bold">
                    ${lastLcscData.unitPrice.toFixed(4)} USD
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex gap-2.5 justify-end mt-6">
            <GradientPillButton
              variant="secondary"
              size="sm"
              onClick={() => setShowLcscModal(false)}
            >
              Cancel
            </GradientPillButton>
            <GradientPillButton
              variant="emerald"
              size="sm"
              onClick={() => handleLcscImport(lcscSearchCode)}
              disabled={isLcscLoading || !lcscSearchCode.trim()}
            >
              {isLcscLoading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Fetch & Auto-Fill</span>
            </GradientPillButton>
          </div>
        </div>
      </AnimatedModal>

      {/* Package CRUD Modal */}
      <AnimatedModal
        isOpen={showPackageModal}
        onClose={() => setShowPackageModal(false)}
        showCloseButton
        className="max-w-sm"
      >
        <div className="p-6">
          <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-5">
            {editingPackage ? "Edit Package" : "New Package"}
          </h3>
          <LabelInputContainer>
            <Label>
              Footprint Name <span className="text-rose-500">*</span>
            </Label>
            <Input
              mono
              value={modalName}
              onChange={(e) => setModalName(e.target.value)}
              placeholder="e.g. DIP-28, QFN-56, SMD 0402"
            />
          </LabelInputContainer>
          <div className="flex gap-2.5 justify-end mt-6">
            <GradientPillButton
              variant="secondary"
              size="sm"
              onClick={() => setShowPackageModal(false)}
            >
              Cancel
            </GradientPillButton>
            <GradientPillButton
              variant="primary"
              size="sm"
              onClick={handleSavePackage}
              disabled={isModalSaving || !modalName.trim()}
            >
              {isModalSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{editingPackage ? "Update" : "Create"}</span>
            </GradientPillButton>
          </div>
        </div>
      </AnimatedModal>

      {/* Web Image Search Modal */}
      <AnimatedModal
        isOpen={Boolean(showImageSearchModal)}
        onClose={() => setShowImageSearchModal(null)}
        showCloseButton
        className="max-w-2xl flex flex-col max-h-[82vh]"
      >
        {showImageSearchModal && (
          <div className="p-6 flex flex-col max-h-[82vh]">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2.5 mb-5">
              <Globe className="w-5 h-5 text-cyan-500" />
              <span>Search Web Component Photos</span>
            </h3>

            <div className="flex gap-2.5 mb-5">
              <Input
                defaultValue={showImageSearchModal.query}
                onKeyDown={(e) => {
                  if (e.key === "Enter")
                    handleSearchImages(e.currentTarget.value);
                }}
                placeholder="Search for images..."
                wrapperClassName="flex-1"
              />
              <GradientPillButton
                variant="primary"
                size="md"
                disabled={isSearchingImages}
                onClick={() => {
                  const input = document.querySelector(
                    'input[placeholder="Search for images..."]'
                  ) as HTMLInputElement;
                  if (input) handleSearchImages(input.value);
                }}
              >
                {isSearchingImages ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                <span>Search</span>
              </GradientPillButton>
            </div>

            <div className="flex-1 overflow-y-auto pr-1">
              {isSearchingImages ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div
                      key={n}
                      className="aspect-square rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse"
                    />
                  ))}
                </div>
              ) : searchResults.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                  {searchResults.map((result, idx) => (
                    <div
                      key={idx}
                      onClick={() => selectWebImage(result.url)}
                      className="group relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-white/10 cursor-pointer hover:border-cyan-400 transition-all"
                    >
                      <img
                        src={result.url}
                        alt={result.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                      />
                      <div className="absolute inset-0 bg-slate-950/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <span className="rounded-full bg-gradient-to-r from-cyan-500 to-indigo-600 text-white text-[11px] font-bold px-3 py-1 shadow-md">
                          Select Photo
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                  <ImageIcon className="w-12 h-12 mb-3 opacity-25" />
                  <p className="text-sm">Enter a part number above to search photos</p>
                </div>
              )}
            </div>
          </div>
        )}
      </AnimatedModal>

      {/* Camera Barcode Scanner Modal */}
      {showScanner && (
        <BarcodeScanner
          onScan={(decodedText) => {
            const parsed = parseLcscBagScan(decodedText);
            const newBarcode =
              parsed.internalBagBarcode || parsed.rawNormalized;
            if (newBarcode && !barcodes.includes(newBarcode)) {
              setBarcodes((prev) => [...prev, newBarcode]);
              toast.success(`Scanned: ${newBarcode}`);
            }
            if (parsed.lcscPartNumber) {
              setFormData((prev) => ({
                ...prev,
                packetReference:
                  prev.packetReference || parsed.lcscPartNumber || "",
              }));
            }
            setShowScanner(false);
          }}
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* LCSC Order CSV Batch Import Modal */}
      <LcscOrderImportModal
        isOpen={showLcscOrderImportModal}
        onClose={() => setShowLcscOrderImportModal(false)}
        categories={categories}
        setCategories={setCategories}
        packages={packages}
        setPackages={setPackages}
        locations={locations}
        defaultLocationId={
          formData.storageLocation ||
          (locations.length > 0 ? String(locations[0].id) : "")
        }
        enableAiSuggestions={settings.enableAiSuggestions}
      />
    </>
  );
}
