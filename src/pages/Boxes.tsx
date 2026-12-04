import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import {
  Plus,
  Edit2,
  Trash2,
  Loader2,
  Warehouse,
  Save,
  AlertTriangle,
  ArrowRight,
} from "lucide-react";
import { toast } from "sonner";
import { directus, Box, Component, getFileUrl } from "../lib/directus";
import { readItems, createItem, updateItem, deleteItem } from "@directus/sdk";
import { CardSpotlight } from "../components/ui/card-spotlight";
import { GradientPillButton } from "../components/ui/gradient-pill-button";
import { TechBadge } from "../components/ui/tech-badge";
import { PlaceholdersAndVanishInput } from "../components/ui/placeholders-and-vanish-input";
import { AnimatedModal } from "../components/ui/animated-modal";
import { Input, Textarea } from "../components/ui/input";
import { Label, LabelInputContainer } from "../components/ui/label";

export function Boxes() {
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [boxStats, setBoxStats] = useState<
    Record<string, { count: number; images: string[] }>
  >({});
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editingBox, setEditingBox] = useState<Box | null>(null);
  const [deletingBox, setDeletingBox] = useState<Box | null>(null);

  const [formData, setFormData] = useState({
    name: "",
    description: "",
    unique_id: "",
  });

  const fetchBoxes = async () => {
    try {
      setIsLoading(true);
      const [boxesData, componentsData] = await Promise.all([
        directus.request(
          readItems("boxes", {
            sort: ["name"],
            limit: -1,
          })
        ),
        directus.request(
          readItems("components", {
            fields: ["id", "location", "main_image"],
            limit: -1,
            sort: ["-id"],
          })
        ),
      ]);

      const statsMap: Record<string, { count: number; images: string[] }> = {};
      (componentsData as Component[]).forEach((c) => {
        const locId =
          typeof c.location === "object" && c.location !== null
            ? String((c.location as Box).id)
            : c.location
            ? String(c.location)
            : null;
        if (!locId) return;
        if (!statsMap[locId]) {
          statsMap[locId] = { count: 0, images: [] };
        }
        statsMap[locId].count += 1;
        if (c.main_image && statsMap[locId].images.length < 4) {
          statsMap[locId].images.push(getFileUrl(c.main_image));
        }
      });

      setBoxStats(statsMap);
      setBoxes(boxesData as Box[]);
    } catch (error) {
      console.error("Error fetching boxes:", error);
      toast.error("Failed to load boxes");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchBoxes();
  }, []);

  const handleOpenModal = (box?: Box) => {
    if (box) {
      setEditingBox(box);
      setFormData({
        name: box.name,
        description: box.description || "",
        unique_id: box.unique_id || "",
      });
    } else {
      setEditingBox(null);
      setFormData({
        name: "",
        description: "",
        unique_id: "",
      });
    }
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingBox(null);
    setFormData({ name: "", description: "", unique_id: "" });
  };

  const handleSave = async () => {
    if (!formData.name.trim()) {
      toast.error("Name is required");
      return;
    }

    try {
      setIsSaving(true);

      if (editingBox) {
        await directus.request(updateItem("boxes", editingBox.id, formData));
        toast.success("Box updated successfully");
      } else {
        await directus.request(createItem("boxes", formData));
        toast.success("Box created successfully");
      }

      await fetchBoxes();
      handleCloseModal();
    } catch (error) {
      console.error("Error saving box:", error);
      toast.error("Failed to save box");
    } finally {
      setIsSaving(false);
    }
  };

  const confirmDelete = (box: Box) => {
    setDeletingBox(box);
  };

  const handleDelete = async () => {
    if (!deletingBox) return;

    try {
      await directus.request(deleteItem("boxes", deletingBox.id));
      toast.success("Box deleted successfully");
      await fetchBoxes();
      setDeletingBox(null);
    } catch (error) {
      console.error("Error deleting box:", error);
      toast.error("Failed to delete box");
    }
  };

  const filteredBoxes = boxes.filter(
    (box) =>
      box.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (box.description &&
        box.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (box.unique_id &&
        box.unique_id.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  return (
    <motion.main
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Storage Boxes
            </h1>
            {!isLoading && (
              <TechBadge tone="emerald" mono>
                {boxes.length}
              </TechBadge>
            )}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Manage physical drawers, SMD binders, ESD bins, and shelf locations.
          </p>
        </div>

        <GradientPillButton
          variant="primary"
          size="md"
          onClick={() => handleOpenModal()}
        >
          <Plus className="w-4 h-4" />
          <span>New Box</span>
        </GradientPillButton>
      </div>

      {/* Aceternity Search */}
      <div className="max-w-xl">
        <PlaceholdersAndVanishInput
          value={searchQuery}
          onValueChange={setSearchQuery}
          mono
          placeholders={[
            "Search boxes by name or unique ID (BOX-001, BIN-A4)...",
            "Filter SMD binders, ESD cabinets, or drawers...",
            "Search physical location descriptions...",
          ]}
        />
      </div>

      {/* Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {isLoading ? (
          <div className="col-span-full flex justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-cyan-500" />
          </div>
        ) : filteredBoxes.length === 0 ? (
          <div className="col-span-full rounded-2xl border border-dashed border-slate-300 dark:border-white/12 bg-white/50 dark:bg-[#0c1222]/50 py-16 text-center">
            <Warehouse className="w-10 h-10 text-slate-400 mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No storage boxes found
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Try clearing your filter or create a new physical container.
            </p>
          </div>
        ) : (
          filteredBoxes.map((box, idx) => {
            const stat = boxStats[String(box.id)] || { count: 0, images: [] };
            const coverImages = stat.images;

            return (
            <motion.div
              key={box.id}
              initial={{ opacity: 0, y: 20, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={{ once: true, amount: 0.12 }}
              transition={{
                duration: 0.35,
                delay: Math.min((idx % 6) * 0.04, 0.2),
                ease: [0.22, 1, 0.36, 1],
              }}
            >
            <CardSpotlight className="p-4 flex flex-col h-full">
              <div className="flex flex-col h-full justify-between gap-4">
                <div>
                  {/* Spotify-style 2x2 Mosaic Cover */}
                  <div className="aspect-[16/10] w-full rounded-xl overflow-hidden mb-4 relative border border-slate-200/70 dark:border-white/10 bg-slate-100/90 dark:bg-[#070b15]">
                    {coverImages.length >= 4 ? (
                      <div className="grid grid-cols-2 grid-rows-2 w-full h-full gap-px bg-slate-200/40 dark:bg-white/10">
                        {coverImages.slice(0, 4).map((src, i) => (
                          <img
                            key={i}
                            src={src}
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover bg-white"
                          />
                        ))}
                      </div>
                    ) : coverImages.length >= 2 ? (
                      <div className="grid grid-cols-2 w-full h-full gap-px bg-slate-200/40 dark:bg-white/10">
                        {coverImages.slice(0, 2).map((src, i) => (
                          <img
                            key={i}
                            src={src}
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover bg-white"
                          />
                        ))}
                      </div>
                    ) : coverImages.length === 1 ? (
                      <img
                        src={coverImages[0]}
                        alt={box.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover bg-white"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-grid-pattern text-blue-500/35">
                        <Warehouse className="w-12 h-12" />
                      </div>
                    )}

                    {/* Component Count Pill */}
                    <div className="absolute top-2.5 left-2.5 z-10">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-950/88 text-white border border-white/20 px-2.5 py-0.5 text-[11px] font-mono font-semibold shadow-md backdrop-blur-md">
                        {stat.count} {stat.count === 1 ? "part" : "parts"}
                      </span>
                    </div>

                    {/* Actions Overlay */}
                    <div className="absolute top-2 right-2 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover/spotlight:opacity-100 transition-opacity z-10">
                      <button
                        type="button"
                        onClick={() => handleOpenModal(box)}
                        title="Edit box"
                        className="size-8 flex items-center justify-center rounded-full bg-slate-950/85 border border-white/20 text-white hover:text-blue-400 transition-colors shadow-md cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => confirmDelete(box)}
                        title="Delete box"
                        className="size-8 flex items-center justify-center rounded-full bg-slate-950/85 border border-white/20 text-white hover:text-rose-400 transition-colors shadow-md cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-base text-slate-900 dark:text-white truncate">
                      {box.name}
                    </h3>
                    <TechBadge
                      tone={box.unique_id ? "cyan" : "slate"}
                      mono
                    >
                      {box.unique_id || "NO-ID"}
                    </TechBadge>
                  </div>

                  {box.description ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400 line-clamp-2 mt-2 leading-relaxed">
                      {box.description}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-400 dark:text-slate-500 mt-2 italic">
                      No container notes specified.
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-200/70 dark:border-white/8 flex items-center justify-between">
                  <Link
                    to={`/inventory?location=${box.id}`}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-500 inline-flex items-center gap-1.5 group/link"
                  >
                    <span>Browse Box Contents</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover/link:translate-x-0.5" />
                  </Link>
                </div>
              </div>
            </CardSpotlight>
            </motion.div>
            );
          })
        )}
      </div>

      {/* Delete Confirmation Modal */}
      <AnimatedModal
        isOpen={Boolean(deletingBox)}
        onClose={() => setDeletingBox(null)}
        showCloseButton
      >
        <div className="p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-500 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Delete Storage Box?
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Components stored inside will become unassigned.
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300">
            Are you sure you want to delete{" "}
            <strong className="text-slate-900 dark:text-white">
              {deletingBox?.name}
            </strong>
            {deletingBox?.unique_id ? (
              <span className="font-mono text-cyan-500 ml-1">
                ({deletingBox.unique_id})
              </span>
            ) : null}
            ?
          </p>

          <div className="flex justify-end gap-2.5 pt-2">
            <GradientPillButton
              variant="secondary"
              size="sm"
              onClick={() => setDeletingBox(null)}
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

      {/* Create / Edit Modal */}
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
              {editingBox ? "Edit Storage Box" : "New Storage Box"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Register a physical bin, drawer, or SMD binder with a unique hardware code.
            </p>
          </div>

          <div className="p-6 space-y-4">
            <LabelInputContainer>
              <Label htmlFor="box-name">
                Box Name <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="box-name"
                autoFocus
                value={formData.name}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, name: e.target.value }))
                }
                placeholder="e.g. Storage Bin A1, SMD Binder Passives"
              />
            </LabelInputContainer>

            <LabelInputContainer>
              <Label htmlFor="box-uid">Unique ID (Monospace)</Label>
              <Input
                id="box-uid"
                mono
                value={formData.unique_id}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    unique_id: e.target.value,
                  }))
                }
                placeholder="e.g. BOX-001"
              />
            </LabelInputContainer>

            <LabelInputContainer>
              <Label htmlFor="box-desc">Description</Label>
              <Textarea
                id="box-desc"
                value={formData.description}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    description: e.target.value,
                  }))
                }
                placeholder="Shelf row, compartment layout, or ESD notes..."
              />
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
              <span>{editingBox ? "Update Box" : "Create Box"}</span>
            </GradientPillButton>
          </div>
        </form>
      </AnimatedModal>
    </motion.main>
  );
}
