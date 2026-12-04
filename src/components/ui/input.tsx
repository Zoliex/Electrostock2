import React, { useState } from "react";
import { motion, useMotionTemplate, useMotionValue } from "motion/react";
import { cn } from "../../lib/utils";

function RadialGlowWrapper({
  children,
  className,
  hasError,
}: {
  children: React.ReactNode;
  className?: string;
  hasError?: boolean;
}) {
  const radius = 120;
  const [visible, setVisible] = useState(false);
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    const { currentTarget, clientX, clientY } = e;
    const { left, top } = currentTarget.getBoundingClientRect();
    mouseX.set(clientX - left);
    mouseY.set(clientY - top);
  }

  return (
    <motion.div
      style={{
        background: useMotionTemplate`
          radial-gradient(
            ${visible ? `${radius}px` : "0px"} circle at ${mouseX}px ${mouseY}px,
            ${hasError ? "rgba(239, 68, 68, 0.75)" : "rgba(14, 165, 233, 0.75)"},
            transparent 80%
          )
        `,
      }}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      className={cn(
        "group/input relative rounded-xl p-[1.5px] transition duration-300",
        className
      )}
    >
      {children}
    </motion.div>
  );
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
  mono?: boolean;
  wrapperClassName?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", hasError, mono, wrapperClassName, ...props }, ref) => {
    return (
      <RadialGlowWrapper hasError={hasError} className={wrapperClassName}>
        <input
          type={type}
          ref={ref}
          className={cn(
            "flex h-11 w-full rounded-[10.5px] border bg-white dark:bg-[#0b1120] px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] transition duration-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50",
            hasError
              ? "border-rose-500/80 focus-visible:ring-rose-500/30"
              : "border-slate-200/90 dark:border-white/12 focus-visible:border-cyan-500 dark:focus-visible:border-cyan-400 focus-visible:ring-cyan-500/25",
            mono && "font-mono",
            className
          )}
          {...props}
        />
      </RadialGlowWrapper>
    );
  }
);
Input.displayName = "Input";

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
  mono?: boolean;
  wrapperClassName?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, hasError, mono, wrapperClassName, children, ...props }, ref) => {
    return (
      <RadialGlowWrapper hasError={hasError} className={wrapperClassName}>
        <select
          ref={ref}
          className={cn(
            "flex h-11 w-full rounded-[10.5px] border bg-white dark:bg-[#0b1120] px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] transition duration-200 focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer",
            hasError
              ? "border-rose-500/80 focus-visible:ring-rose-500/30"
              : "border-slate-200/90 dark:border-white/12 focus-visible:border-cyan-500 dark:focus-visible:border-cyan-400 focus-visible:ring-cyan-500/25",
            mono && "font-mono",
            className
          )}
          {...props}
        >
          {children}
        </select>
      </RadialGlowWrapper>
    );
  }
);
Select.displayName = "Select";

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
  mono?: boolean;
  wrapperClassName?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, hasError, mono, wrapperClassName, ...props }, ref) => {
    return (
      <RadialGlowWrapper hasError={hasError} className={wrapperClassName}>
        <textarea
          ref={ref}
          className={cn(
            "flex min-h-[100px] w-full rounded-[10.5px] border bg-white dark:bg-[#0b1120] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] transition duration-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50",
            hasError
              ? "border-rose-500/80 focus-visible:ring-rose-500/30"
              : "border-slate-200/90 dark:border-white/12 focus-visible:border-cyan-500 dark:focus-visible:border-cyan-400 focus-visible:ring-cyan-500/25",
            mono && "font-mono",
            className
          )}
          {...props}
        />
      </RadialGlowWrapper>
    );
  }
);
Textarea.displayName = "Textarea";
