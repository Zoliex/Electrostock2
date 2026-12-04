import React, { useRef, useState } from "react";
import { motion } from "motion/react";
import { UploadCloud } from "lucide-react";
import { cn } from "../../lib/utils";

export interface FileUploadZoneProps {
  onFilesSelected: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  title?: string;
  subtitle?: string;
  icon?: React.ReactNode;
  hasError?: boolean;
  previewContent?: React.ReactNode;
  className?: string;
}

export function FileUploadZone({
  onFilesSelected,
  accept,
  multiple = false,
  title = "Upload file",
  subtitle = "Drag & drop or click to browse",
  icon,
  hasError = false,
  previewContent,
  className,
}: FileUploadZoneProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    onFilesSelected(Array.from(fileList));
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  return (
    <div
      onClick={() => fileInputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={cn(
        "group/upload relative flex flex-col items-center justify-center rounded-2xl border p-6 transition-all duration-300 cursor-pointer overflow-hidden min-h-[168px]",
        hasError
          ? "border-rose-500/70 bg-rose-500/5"
          : isDragging
          ? "border-cyan-400 bg-cyan-500/10 shadow-[0_0_25px_-5px_rgba(14,165,233,0.35)]"
          : "border-slate-200/90 dark:border-white/12 bg-slate-50/70 dark:bg-[#0b1120]/70 hover:border-cyan-500/50 dark:hover:border-cyan-400/45",
        className
      )}
    >
      {/* Subtle Aceternity micro-grid backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-grid-pattern opacity-45 [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_90%)]"
      />

      <input
        ref={fileInputRef}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        onChange={(e) => handleFiles(e.target.files)}
      />

      <div className="relative z-10 w-full flex flex-col items-center justify-center">
        {previewContent ? (
          previewContent
        ) : (
          <>
            <motion.div
              animate={isDragging ? { scale: 1.1, y: -4 } : { scale: 1, y: 0 }}
              whileHover={{ scale: 1.06, y: -3 }}
              transition={{ type: "spring", stiffness: 360, damping: 22 }}
              className="mb-3 flex size-12 items-center justify-center rounded-2xl border border-slate-200/80 dark:border-white/12 bg-white dark:bg-slate-900 text-cyan-600 dark:text-cyan-400 shadow-[0_8px_20px_-6px_rgba(14,165,233,0.3)] group-hover/upload:border-cyan-400/50"
            >
              {icon || <UploadCloud className="w-5 h-5" />}
            </motion.div>
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100 text-center group-hover/upload:text-cyan-600 dark:group-hover/upload:text-cyan-300 transition-colors">
              {title}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 text-center">
              {subtitle}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
