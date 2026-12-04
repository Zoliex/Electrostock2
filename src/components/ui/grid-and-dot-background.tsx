import React from "react";
import { cn } from "../../lib/utils";

interface BackgroundProps {
  children?: React.ReactNode;
  className?: string;
  variant?: "dots" | "grid";
  showSpotlight?: boolean;
}

export function AmbientBackground({
  children,
  className,
  variant = "dots",
  showSpotlight = true,
}: BackgroundProps) {
  return (
    <div
      className={cn(
        "relative min-h-screen w-full bg-slate-50 dark:bg-[#060913] text-slate-900 dark:text-slate-100 transition-colors duration-300",
        className
      )}
    >
      {/* Subtle Aceternity Dot / Grid Pattern */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none fixed inset-0 z-0",
          variant === "dots" ? "bg-dot-pattern" : "bg-grid-pattern",
          "[mask-image:radial-gradient(ellipse_80%_70%_at_50%_20%,black_35%,transparent_100%)]"
        )}
      />

      {/* Ambient Top Spotlight Glow */}
      {showSpotlight && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed -top-40 left-1/4 z-0 h-[420px] w-[620px] -translate-x-1/2 rounded-full bg-cyan-500/10 dark:bg-cyan-500/[0.11] blur-[120px]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none fixed top-16 right-0 z-0 h-[360px] w-[480px] rounded-full bg-indigo-500/8 dark:bg-blue-600/[0.09] blur-[130px]"
          />
        </>
      )}

      <div className="relative z-10 flex min-h-screen w-full flex-col">
        {children}
      </div>
    </div>
  );
}
