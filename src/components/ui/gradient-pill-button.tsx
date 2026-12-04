import React from "react";
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { cn } from "../../lib/utils";

export type PillVariant = "primary" | "emerald" | "amber" | "danger" | "secondary" | "ghost";
export type PillSize = "xs" | "sm" | "md" | "lg";

const VARIANT_CLASSES: Record<PillVariant, string> = {
  primary:
    "bg-gradient-to-r from-blue-600 via-blue-700 to-indigo-800 text-white border border-blue-400/25 shadow-[0_6px_20px_-6px_rgba(37,99,235,0.55),inset_0_1px_0_0_rgba(255,255,255,0.3)] hover:shadow-[0_8px_24px_-4px_rgba(37,99,235,0.7),inset_0_1px_0_0_rgba(255,255,255,0.45)] hover:brightness-110",
  emerald:
    "bg-gradient-to-r from-blue-700 via-sky-700 to-cyan-700 text-white border border-sky-400/25 shadow-[0_6px_20px_-6px_rgba(2,132,199,0.45),inset_0_1px_0_0_rgba(255,255,255,0.3)] hover:brightness-110",
  amber:
    "bg-gradient-to-r from-amber-600 via-orange-600 to-amber-700 text-white border border-amber-300/25 shadow-[0_6px_20px_-6px_rgba(217,119,6,0.4),inset_0_1px_0_0_rgba(255,255,255,0.3)] hover:brightness-110",
  danger:
    "bg-gradient-to-r from-rose-600 via-red-600 to-rose-700 text-white border border-rose-400/25 shadow-[0_6px_20px_-6px_rgba(225,29,72,0.45),inset_0_1px_0_0_rgba(255,255,255,0.3)] hover:brightness-110",
  secondary:
    "bg-white/90 dark:bg-slate-900/85 text-slate-800 dark:text-slate-100 border border-slate-200/90 dark:border-white/12 shadow-[0_2px_10px_-3px_rgba(15,23,42,0.12),inset_0_1px_0_0_rgba(255,255,255,0.08)] hover:border-blue-500/45 dark:hover:border-blue-400/45 hover:bg-slate-50 dark:hover:bg-slate-800/90 backdrop-blur-md",
  ghost:
    "bg-transparent text-slate-600 dark:text-slate-300 border border-transparent hover:bg-slate-200/60 dark:hover:bg-white/8 hover:text-slate-900 dark:hover:text-white",
};

const SIZE_CLASSES: Record<PillSize, string> = {
  xs: "h-7 px-3 text-xs gap-1.5",
  sm: "h-9 px-4 text-xs sm:text-sm gap-1.5",
  md: "h-10 px-5 text-sm gap-2",
  lg: "h-12 px-7 text-sm sm:text-base gap-2.5",
};

export interface GradientPillButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd"> {
  variant?: PillVariant;
  size?: PillSize;
  children: React.ReactNode;
}

export const GradientPillButton = React.forwardRef<HTMLButtonElement, GradientPillButtonProps>(
  ({ variant = "primary", size = "md", className, children, disabled, type = "button", ...props }, ref) => {
    const isGradient = variant === "primary" || variant === "emerald" || variant === "amber" || variant === "danger";

    return (
      <motion.button
        ref={ref}
        type={type}
        disabled={disabled}
        whileHover={disabled ? undefined : { scale: 1.02, y: -1 }}
        whileTap={disabled ? undefined : { scale: 0.97, y: 0 }}
        transition={{ type: "spring", stiffness: 420, damping: 24 }}
        className={cn(
          "group relative inline-flex items-center justify-center rounded-full font-semibold tracking-tight transition-all select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950 disabled:opacity-50 disabled:pointer-events-none overflow-hidden",
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          className
        )}
        {...props}
      >
        {/* Top specular highlight arc */}
        {isGradient && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3 top-0 h-px bg-gradient-to-r from-transparent via-white/75 to-transparent opacity-80"
          />
        )}
        {/* Subtle hover sheen sweep */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-full"
        />
        <span className="relative z-10 inline-flex items-center justify-center gap-2">
          {children}
        </span>
      </motion.button>
    );
  }
);
GradientPillButton.displayName = "GradientPillButton";

export interface GradientPillLinkProps {
  to: string;
  variant?: PillVariant;
  size?: PillSize;
  className?: string;
  title?: string;
  children: React.ReactNode;
}

export function GradientPillLink({
  to,
  variant = "primary",
  size = "md",
  className,
  title,
  children,
}: GradientPillLinkProps) {
  const isGradient = variant === "primary" || variant === "emerald" || variant === "amber" || variant === "danger";

  return (
    <motion.div
      whileHover={{ scale: 1.02, y: -1 }}
      whileTap={{ scale: 0.97, y: 0 }}
      transition={{ type: "spring", stiffness: 420, damping: 24 }}
      className="inline-flex"
    >
      <Link
        to={to}
        title={title}
        className={cn(
          "group relative inline-flex items-center justify-center rounded-full font-semibold tracking-tight transition-all select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950 overflow-hidden",
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          className
        )}
      >
        {isGradient && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3 top-0 h-px bg-gradient-to-r from-transparent via-white/75 to-transparent opacity-80"
          />
        )}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-full"
        />
        <span className="relative z-10 inline-flex items-center justify-center gap-2">
          {children}
        </span>
      </Link>
    </motion.div>
  );
}

/**
 * Aceternity UI HoverBorderGradient button for secondary actions
 */
export function HoverBorderGradientButton({
  children,
  className,
  containerClassName,
  onClick,
  disabled,
  type = "button",
  title,
}: {
  children: React.ReactNode;
  className?: string;
  containerClassName?: string;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  type?: "button" | "submit" | "reset";
  title?: string;
}) {
  return (
    <motion.button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      whileHover={disabled ? undefined : { scale: 1.02 }}
      whileTap={disabled ? undefined : { scale: 0.98 }}
      className={cn(
        "group relative inline-flex rounded-full p-[1px] overflow-hidden cursor-pointer transition-all disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400",
        containerClassName
      )}
    >
      <span
        aria-hidden="true"
        className="absolute inset-[-150%] animate-[spin_5s_linear_infinite] bg-[conic-gradient(from_90deg_at_50%_50%,#2563eb_0%,#1d4ed8_35%,#38bdf8_70%,#2563eb_100%)] opacity-45 group-hover:opacity-90 transition-opacity"
      />
      <span
        className={cn(
          "relative z-10 inline-flex items-center justify-center gap-2 rounded-full bg-white/95 dark:bg-[#0b1120]/95 px-4 h-10 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 backdrop-blur-xl transition-colors group-hover:bg-white dark:group-hover:bg-slate-900",
          className
        )}
      >
        {children}
      </span>
    </motion.button>
  );
}
