import {
  Plus,
  Layers,
  ArrowRight,
  PlusCircle,
  Loader2,
  Edit2,
  Trash2,
  Save,
  AlertTriangle,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useState, useEffect } from "react";
import { motion } from "motion/react";
import { directus, Component, ComponentType, getFileUrl } from "../lib/directus";
import { readItems, createItem, updateItem, deleteItem } from "@directus/sdk";
import { toast } from "sonner";
import { CardSpotlight } from "../components/ui/card-spotlight";
import { GradientPillButton } from "../components/ui/gradient-pill-button";
import { TechBadge } from "../components/ui/tech-badge";
import { PlaceholdersAndVanishInput } from "../components/ui/placeholders-and-vanish-input";
import { AnimatedModal } from "../components/ui/animated-modal";
import { Input } from "../components/ui/input";
import { Label, LabelInputContainer } from "../components/ui/label";

export function Categories() {
  const [categories, setCategories] = useState<
    {
      id: number;
      title: string;
      subcategory: string;
      count: number;
      image: string | null;
    }[]
  >([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ComponentType | null>(null);

  const [formData, setFormData] = useState({
    name: "",
    subcategory: "",
  });

  const [deletingCategory, setDeletingCategory] = useState<{
    id: number;
    title: string;
  } | null>(null);

  const fetchData = async () => {
    try {
      setIsLoading(true);
      const [fetchedComponents, fetchedTypes] = await Promise.all([
        directus.request(
          readItems("components", {
            fields: ["type", "main_image"],
            limit: -1,
          })
        ),
        directus.request(
          readItems("components_types", {
            limit: -1,
            sort: ["name"],
          })
        ),
      ]);

      const components = fetchedComponents as Component[];
      const types = fetchedTypes as ComponentType[];

      const stats = types.map((type) => {
        const typeComponents = components.filter((c) => {
          const tid = typeof c.type === "object" && c.type !== null ? c.type.id : c.type;
          return tid !== null && tid !== undefined && Number(tid) === Number(type.id);
        });

        const firstImageComp = typeComponents.find((c) => c.main_image);

        return {
          id: type.id,
          title: type.name,
          subcategory: type.subcategory || "",
          count: typeComponents.length,
          image: firstImageComp ? getFileUrl(firstImageComp.main_image) : null,
        };
      });

      setCategories(stats);
    } catch (error) {
      console.error("Error fetching categories:", error);
      toast.error("Failed to load categories");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleOpenModal = (category?: { id: number; title: string; subcategory: string }) => {
    if (category) {
      setEditingCategory({
        id: category.id,
        name: category.title,
        subcategory: category.subcategory,
      });
      setFormData({
        name: category.title,
        subcategory: category.subcategory || "",
      });
    } else {
      setEditingCategory(null);
      setFormData({
        name: "",
        subcategory: "",
      });
    }
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingCategory(null);
    setFormData({ name: "", subcategory: "" });
  };

  const handleSave = async () => {
    const trimmedName = formData.name.trim();
    const trimmedSub = formData.subcategory.trim();
    if (!trimmedName) {
      toast.error("Category name is required");
      return;
    }

    const duplicate = categories.some((c) => {
      if (editingCategory && c.id === editingCategory.id) return false;
      return (
        c.title.trim().toLowerCase() === trimmedName.toLowerCase() &&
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

    try {
      setIsSaving(true);
      const payload = { name: trimmedName, subcategory: trimmedSub };

      if (editingCategory) {
        await directus.request(updateItem("components_types", editingCategory.id, payload));
        toast.success("Category updated successfully");
      } else {
        await directus.request(createItem("components_types", payload));
        toast.success("Category created successfully");
      }

      await fetchData();
      handleCloseModal();
    } catch (error) {
      console.error("Error saving category:", error);
      toast.error("Failed to save category");
    } finally {
      setIsSaving(false);
    }
  };

  const confirmDelete = (category: { id: number; title: string }) => {
    setDeletingCategory(category);
  };

  const handleDelete = async () => {
    if (!deletingCategory) return;

    try {
      await directus.request(deleteItem("components_types", deletingCategory.id));
      toast.success("Category deleted successfully");
      await fetchData();
      setDeletingCategory(null);
    } catch (error) {
      console.error("Error deleting category:", error);
      toast.error("Failed to delete category");
    }
  };

  const [searchQuery, setSearchQuery] = useState("");

  const filteredCategories = categories.filter(
    (cat) =>
      cat.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      cat.subcategory.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <motion.main
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-6"
    >
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Component Categories
            </h1>
            {!isLoading && (
              <TechBadge tone="cyan" mono>
                {categories.length}
              </TechBadge>
            )}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Organize your electronics inventory by component family and sub-classification.
          </p>
        </div>

        <GradientPillButton
          variant="primary"
          size="md"
          onClick={() => handleOpenModal()}
        >
          <Plus className="w-4 h-4" />
          <span>New Category</span>
        </GradientPillButton>
      </div>

      {/* Aceternity Search Bar */}
      <div className="max-w-xl">
        <PlaceholdersAndVanishInput
          value={searchQuery}
          onValueChange={setSearchQuery}
          placeholders={[
            "Filter categories (Resistors, Microcontrollers, Connectors)...",
            "Search by subcategory (SMD, Through-Hole, Power)...",
            "Find passive, sensor, or IC families...",
          ]}
        />
      </div>

      {/* Categories Grid */}
      {isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Loader2 className="w-8 h-8 animate-spin text-cyan-500" />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {filteredCategories.map((cat, idx) => (
            <motion.div
              key={cat.id}
              initial={{ opacity: 0, y: 20, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={{ once: true, amount: 0.12 }}
              transition={{
                duration: 0.35,
                delay: Math.min((idx % 8) * 0.04, 0.24),
                ease: [0.22, 1, 0.36, 1],
              }}
            >
            <CardSpotlight className="p-4 flex flex-col h-full">
              <div className="flex flex-col h-full">
                {/* Visual Preview Tile — full-bleed cover image, no grey frame */}
                <div
                  className={`aspect-[16/10] w-full rounded-xl overflow-hidden mb-4 relative ${
                    cat.image
                      ? "bg-white border border-slate-200/70 dark:border-white/10"
                      : "bg-slate-100/90 dark:bg-slate-900/90 border border-slate-200/70 dark:border-white/8 bg-grid-pattern"
                  }`}
                >
                  {cat.image ? (
                    <img
                      alt={cat.title}
                      src={cat.image}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover/spotlight:scale-105 relative z-10"
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center text-blue-500/40 group-hover/spotlight:scale-110 transition-transform duration-300 z-10">
                      <Layers className="w-12 h-12" />
                    </div>
                  )}

                  {/* Solid high-contrast count pill top-left */}
                  <div className="absolute top-2.5 left-2.5 z-20">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-950/88 text-white border border-white/20 px-2.5 py-0.5 text-[11px] font-mono font-semibold shadow-md backdrop-blur-md">
                      {cat.count} {cat.count === 1 ? "part" : "parts"}
                    </span>
                  </div>

                  {/* Actions Overlay top-right */}
                  <div className="absolute top-2 right-2 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover/spotlight:opacity-100 transition-opacity z-20">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        handleOpenModal(cat);
                      }}
                      title="Edit category"
                      className="size-8 flex items-center justify-center rounded-full bg-white/90 dark:bg-slate-950/85 border border-slate-200/80 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:text-cyan-500 dark:hover:text-cyan-300 transition-colors shadow-sm cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        confirmDelete(cat);
                      }}
                      title="Delete category"
                      className="size-8 flex items-center justify-center rounded-full bg-white/90 dark:bg-slate-950/85 border border-slate-200/80 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:text-rose-500 dark:hover:text-rose-400 transition-colors shadow-sm cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Title & Subcategory */}
                <div className="flex-1 space-y-2">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {cat.title}
                  </h3>
                  {cat.subcategory ? (
                    <div>
                      <TechBadge tone="indigo">{cat.subcategory}</TechBadge>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 dark:text-slate-500">
                      Primary family
                    </p>
                  )}
                </div>

                {/* Footer Link */}
                <div className="mt-5 pt-3.5 border-t border-slate-200/70 dark:border-white/8 flex items-center justify-between">
                  <Link
                    to={`/inventory?category=${cat.id}`}
                    className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:text-cyan-500 inline-flex items-center gap-1.5 group/link"
                  >
                    <span>View Components</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover/link:translate-x-0.5" />
                  </Link>
                </div>
              </div>
            </CardSpotlight>
            </motion.div>
          ))}

          {/* Add New Category Card */}
          <button
            type="button"
            onClick={() => handleOpenModal()}
            className="group flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 dark:border-cyan-500/25 bg-white/50 dark:bg-[#0c1222]/40 hover:bg-cyan-500/5 hover:border-cyan-400/60 p-6 transition-all cursor-pointer min-h-[270px] backdrop-blur-sm"
          >
            <div className="size-14 rounded-full bg-gradient-to-br from-cyan-500/15 to-indigo-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-600 dark:text-cyan-300 mb-3.5 group-hover:scale-105 transition-transform">
              <PlusCircle className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Create New Category
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 text-center mt-1.5 max-w-[210px]">
              Add a new component type or sub-family to structure your stock.
            </p>
          </button>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <AnimatedModal
        isOpen={Boolean(deletingCategory)}
        onClose={() => setDeletingCategory(null)}
        showCloseButton
      >
        <div className="p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-500 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Delete Category?
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                This action cannot be undone.
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Are you sure you want to delete{" "}
            <strong className="text-slate-900 dark:text-white">
              {deletingCategory?.title}
            </strong>
            ? Associated components may lose their categorization.
          </p>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <GradientPillButton
              variant="secondary"
              size="sm"
              onClick={() => setDeletingCategory(null)}
            >
              Cancel
            </GradientPillButton>
            <GradientPillButton
              variant="danger"
              size="sm"
              onClick={handleDelete}
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete</span>
            </GradientPillButton>
          </div>
        </div>
      </AnimatedModal>

      {/* Create / Edit Category Modal */}
      <AnimatedModal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        showCloseButton
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
        >
          <div className="px-6 py-5 border-b border-slate-200/80 dark:border-white/10">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {editingCategory ? "Edit Category" : "New Category"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Define a primary component family and optional sub-classification.
            </p>
          </div>

          <div className="p-6 space-y-4">
            <LabelInputContainer>
              <Label htmlFor="cat-name">
                Category Name <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="cat-name"
                autoFocus
                value={formData.name}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, name: e.target.value }))
                }
                placeholder="e.g. Resistors, Microcontrollers, Capacitors"
              />
            </LabelInputContainer>

            <LabelInputContainer>
              <Label htmlFor="cat-sub">Subcategory</Label>
              <Input
                id="cat-sub"
                value={formData.subcategory}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    subcategory: e.target.value,
                  }))
                }
                placeholder="e.g. SMD, Through-Hole, MLCC, LDO"
              />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Used to group related categories inside inventory filters.
              </p>
            </LabelInputContainer>
          </div>

          <div className="px-6 py-4 border-t border-slate-200/80 dark:border-white/10 bg-slate-50/60 dark:bg-white/[0.02] flex justify-end gap-2.5">
            <GradientPillButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleCloseModal}
            >
              Cancel
            </GradientPillButton>
            <GradientPillButton
              type="submit"
              variant="primary"
              size="sm"
              disabled={isSaving}
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>
                {editingCategory ? "Update Category" : "Create Category"}
              </span>
            </GradientPillButton>
          </div>
        </form>
      </AnimatedModal>
    </motion.main>
  );
}
