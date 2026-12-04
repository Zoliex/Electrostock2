import React from "react";
import { motion } from "motion/react";
import { cn } from "../../lib/utils";

export interface PillTabOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
}

export function AnimatedPillTabs<T extends string>({
  options,
  value,
  onChange,
  layoutId = "aceternity-pill-tabs",
  className,
  tabClassName,
}: {
  options: PillTabOption<T>[];
  value: T;
  onChange: (next: T) => void;
  layoutId?: string;
  className?: string;
  tabClassName?: string;
}) {
  return (
    <div
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-slate-200/80 dark:border-white/10 bg-slate-100/90 dark:bg-[#090e1c]/90 p-1 backdrop-blur-md",
        className
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={cn(
              "relative inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer select-none",
              active
                ? "text-white"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100",
              tabClassName
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: "spring", stiffness: 420, damping: 30 }}
                className="absolute inset-0 rounded-full bg-gradient-to-r from-blue-600 via-blue-700 to-indigo-800 shadow-[0_4px_14px_-3px_rgba(37,99,235,0.5),inset_0_1px_0_0_rgba(255,255,255,0.28)]"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {opt.icon}
              {opt.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
