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
  cyan: "bg-gradient-to-r from-cyan-500/15 via-sky-500/10 to-blue-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30 dark:border-cyan-400/30",
  emerald:
    "bg-gradient-to-r from-emerald-500/15 via-teal-500/10 to-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 dark:border-emerald-400/30",
  amber:
    "bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35 dark:border-amber-400/30",
  red: "bg-gradient-to-r from-rose-500/15 via-red-500/10 to-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35 dark:border-rose-400/30",
  indigo:
    "bg-gradient-to-r from-indigo-500/15 via-violet-500/10 to-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30 dark:border-indigo-400/30",
  purple:
    "bg-gradient-to-r from-purple-500/15 via-fuchsia-500/10 to-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30 dark:border-purple-400/30",
  slate:
    "bg-gradient-to-r from-slate-500/12 via-slate-500/8 to-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-300/70 dark:border-white/12",
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  cyan: "bg-cyan-500 dark:bg-cyan-400",
  emerald: "bg-emerald-500 dark:bg-emerald-400",
  amber: "bg-amber-500 dark:bg-amber-400",
  red: "bg-rose-500 dark:bg-rose-400",
  indigo: "bg-indigo-500 dark:bg-indigo-400",
  purple: "bg-purple-500 dark:bg-purple-400",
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
