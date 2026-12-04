import React from "react";
import { cn } from "../../lib/utils";

export type BadgeTone =
  | "cyan"
  | "emerald"
  | "amber"
  | "red"
  | "indigo"
  | "purple"
  | "slate";

const TONE_CLASSES: Record<BadgeTone, string> = {
  cyan: "bg-gradient-to-r from-blue-600/15 via-blue-500/10 to-sky-500/15 text-blue-700 dark:text-blue-300 border-blue-500/25 dark:border-blue-400/25",
  emerald:
    "bg-gradient-to-r from-emerald-500/12 via-teal-500/8 to-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25 dark:border-emerald-400/25",
  amber:
    "bg-gradient-to-r from-amber-500/12 via-orange-500/8 to-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30 dark:border-amber-400/25",
  red: "bg-gradient-to-r from-rose-500/15 via-red-500/10 to-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 dark:border-rose-400/25",
  indigo:
    "bg-gradient-to-r from-blue-500/12 via-slate-500/10 to-blue-600/12 text-blue-700 dark:text-sky-300 border-blue-500/20 dark:border-sky-400/20",
  purple:
    "bg-gradient-to-r from-blue-600/12 via-indigo-500/10 to-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/25 dark:border-blue-400/25",
  slate:
    "bg-gradient-to-r from-slate-500/12 via-slate-500/8 to-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-300/70 dark:border-white/12",
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  cyan: "bg-blue-500 dark:bg-blue-400",
  emerald: "bg-emerald-500 dark:bg-emerald-400",
  amber: "bg-amber-500 dark:bg-amber-400",
  red: "bg-rose-500 dark:bg-rose-400",
  indigo: "bg-blue-500 dark:bg-sky-400",
  purple: "bg-blue-500 dark:bg-blue-400",
  slate: "bg-slate-400",
};

export interface TechBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  mono?: boolean;
  dot?: boolean;
  pulseDot?: boolean;
  size?: "xs" | "sm";
  children: React.ReactNode;
}

export function TechBadge({
  tone = "cyan",
  mono = false,
  dot = false,
  pulseDot = false,
  size = "xs",
  className,
  children,
  ...props
}: TechBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border backdrop-blur-sm font-semibold tracking-tight whitespace-nowrap shadow-[inset_0_1px_0_0_rgba(255,255,255,0.12)]",
        size === "xs" ? "px-2.5 py-0.5 text-[11px]" : "px-3 py-1 text-xs",
        mono && "font-mono",
        TONE_CLASSES[tone],
        className
      )}
      {...props}
    >
      {dot && (
        <span
          className={cn(
            "size-1.5 rounded-full shrink-0",
            DOT_CLASSES[tone],
            pulseDot && "animate-pulse shadow-[0_0_8px_currentColor]"
          )}
        />
      )}
      {children}
    </span>
  );
}
