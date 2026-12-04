import React from "react";
import { motion } from "motion/react";
import { cn } from "../../lib/utils";

export function BackgroundGradient({
  children,
  className,
  containerClassName,
  animate = true,
}: {
  children?: React.ReactNode;
  className?: string;
  containerClassName?: string;
  animate?: boolean;
}) {
  const variants = {
    initial: { backgroundPosition: "0% 50%" },
    animate: {
      backgroundPosition: ["0% 50%", "100% 50%", "0% 50%"],
    },
  };

  return (
    <div className={cn("relative p-[1.5px] group rounded-2xl", containerClassName)}>
      <motion.div
        variants={animate ? variants : undefined}
        initial={animate ? "initial" : undefined}
        animate={animate ? "animate" : undefined}
        transition={
          animate
            ? {
                duration: 6,
                repeat: Infinity,
                repeatType: "reverse",
              }
            : undefined
        }
        style={{ backgroundSize: animate ? "300% 300%" : undefined }}
        className={cn(
          "pointer-events-none absolute inset-0 rounded-2xl z-0 opacity-45 group-hover:opacity-85 blur-md transition-opacity duration-500 will-change-transform",
          "bg-[radial-gradient(circle_farthest-side_at_0_100%,#06b6d4,transparent),radial-gradient(circle_farthest-side_at_100%_0,#10b981,transparent),radial-gradient(circle_farthest-side_at_100%_100%,#6366f1,transparent),radial-gradient(circle_farthest-side_at_0_0,#0ea5e9,#090d16)]"
        )}
      />
      <motion.div
        variants={animate ? variants : undefined}
        initial={animate ? "initial" : undefined}
        animate={animate ? "animate" : undefined}
        transition={
          animate
            ? {
                duration: 6,
                repeat: Infinity,
                repeatType: "reverse",
              }
            : undefined
        }
        style={{ backgroundSize: animate ? "300% 300%" : undefined }}
        className={cn(
          "pointer-events-none absolute inset-0 rounded-2xl z-0 will-change-transform opacity-85",
          "bg-[radial-gradient(circle_farthest-side_at_0_100%,#06b6d4,transparent),radial-gradient(circle_farthest-side_at_100%_0,#10b981,transparent),radial-gradient(circle_farthest-side_at_100%_100%,#6366f1,transparent),radial-gradient(circle_farthest-side_at_0_0,#0ea5e9,#090d16)]"
        )}
      />

      <div
        className={cn(
          "relative z-10 h-full rounded-[15px] bg-white/95 dark:bg-[#0a101f]/95 backdrop-blur-xl",
          className
        )}
      >
        {children}
      </div>
    </div>
  );
}
