import React from "react";
import { motion, useMotionTemplate, useMotionValue } from "motion/react";
import { cn } from "../../lib/utils";

export interface CardSpotlightProps extends React.HTMLAttributes<HTMLDivElement> {
  radius?: number;
  spotlightColor?: string;
  children: React.ReactNode;
}

export function CardSpotlight({
  children,
  radius = 280,
  spotlightColor = "rgba(37, 99, 235, 0.14)",
  className,
  onMouseMove,
  ...props
}: CardSpotlightProps) {
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    const { currentTarget, clientX, clientY } = e;
    const { left, top } = currentTarget.getBoundingClientRect();
    mouseX.set(clientX - left);
    mouseY.set(clientY - top);
    onMouseMove?.(e);
  }

  return (
    <div
      onMouseMove={handleMouseMove}
      className={cn(
        "group/spotlight relative rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/90 dark:bg-[#0c1222]/85 backdrop-blur-xl shadow-[0_8px_30px_-12px_rgba(15,23,42,0.12)] dark:shadow-[0_12px_36px_-14px_rgba(0,0,0,0.65)] transition-colors duration-300 hover:border-blue-500/40 dark:hover:border-blue-400/35 overflow-hidden",
        className
      )}
      {...props}
    >
      {/* Contained spotlight layer so overflow-visible can be passed safely when cards host menus */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl z-0"
      >
        <div className="absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/30 to-transparent opacity-60 group-hover/spotlight:opacity-100 transition-opacity" />
        <motion.div
          className="absolute -inset-px rounded-2xl opacity-0 transition-opacity duration-300 group-hover/spotlight:opacity-100"
          style={{
            background: useMotionTemplate`radial-gradient(${radius}px circle at ${mouseX}px ${mouseY}px, ${spotlightColor}, transparent 80%)`,
          }}
        />
      </div>

      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}
