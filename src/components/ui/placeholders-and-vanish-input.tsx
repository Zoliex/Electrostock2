import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Search, X, ArrowRight } from "lucide-react";
import { cn } from "../../lib/utils";

export interface PlaceholdersAndVanishInputProps {
  placeholders: string[];
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onValueChange?: (val: string) => void;
  onSubmit?: (e: React.FormEvent<HTMLFormElement>, currentValue: string) => void;
  clearOnSubmit?: boolean;
  rightSlot?: React.ReactNode;
  className?: string;
  inputClassName?: string;
  mono?: boolean;
  autoFocus?: boolean;
}

export function PlaceholdersAndVanishInput({
  placeholders,
  value: controlledValue,
  onChange,
  onValueChange,
  onSubmit,
  clearOnSubmit = false,
  rightSlot,
  className,
  inputClassName,
  mono = false,
  autoFocus = false,
}: PlaceholdersAndVanishInputProps) {
  const [currentPlaceholder, setCurrentPlaceholder] = useState(0);
  const intervalRef = useRef<number | null>(null);

  const startAnimation = useCallback(() => {
    if (intervalRef.current) window.clearInterval(intervalRef.current);
    if (placeholders.length <= 1) return;
    intervalRef.current = window.setInterval(() => {
      setCurrentPlaceholder((prev) => (prev + 1) % placeholders.length);
    }, 3400);
  }, [placeholders.length]);

  useEffect(() => {
    startAnimation();
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible" && intervalRef.current) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      } else if (document.visibilityState === "visible") {
        startAnimation();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      if (intervalRef.current) window.clearInterval(intervalRef.current);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [startAnimation]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const newDataRef = useRef<Array<{ x: number; y: number; r: number; color: string }>>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const [internalValue, setInternalValue] = useState(controlledValue ?? "");
  const [animating, setAnimating] = useState(false);

  const isControlled = controlledValue !== undefined;
  const activeValue = isControlled ? controlledValue : internalValue;

  useEffect(() => {
    if (isControlled && !animating) {
      setInternalValue(controlledValue);
    }
  }, [controlledValue, isControlled, animating]);

  const draw = useCallback(() => {
    if (!inputRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    canvas.width = 800;
    canvas.height = 120;
    ctx.clearRect(0, 0, 800, 120);
    const computedStyles = getComputedStyle(inputRef.current);

    const fontSize = parseFloat(computedStyles.getPropertyValue("font-size")) || 14;
    ctx.font = `${fontSize * 2}px ${computedStyles.fontFamily}`;
    ctx.fillStyle = "#38bdf8";
    ctx.fillText(activeValue, 16, 56);

    const imageData = ctx.getImageData(0, 0, 800, 120);
    const pixelData = imageData.data;
    const rawData: Array<{ x: number; y: number; color: number[] }> = [];

    for (let t = 0; t < 120; t += 2) {
      const i = 4 * t * 800;
      for (let n = 0; n < 800; n += 2) {
        const e = i + 4 * n;
        if (pixelData[e + 3] > 0) {
          rawData.push({
            x: n,
            y: t,
            color: [pixelData[e], pixelData[e + 1], pixelData[e + 2], pixelData[e + 3]],
          });
        }
      }
    }

    newDataRef.current = rawData.map(({ x, y, color }) => ({
      x,
      y,
      r: 1.2,
      color: `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${color[3] / 255})`,
    }));
  }, [activeValue]);

  const triggerVanish = useCallback(
    (onDone: () => void) => {
      if (!activeValue || animating) {
        onDone();
        return;
      }
      setAnimating(true);
      draw();

      const maxX = newDataRef.current.reduce(
        (prev, current) => (current.x > prev ? current.x : prev),
        0
      );

      const animateFrame = (pos = maxX) => {
        requestAnimationFrame(() => {
          const newArr: typeof newDataRef.current = [];
          for (let i = 0; i < newDataRef.current.length; i++) {
            const current = newDataRef.current[i];
            if (current.x < pos) {
              newArr.push(current);
            } else {
              if (current.r <= 0) continue;
              current.x += Math.random() > 0.5 ? 1.5 : -1.5;
              current.y += Math.random() > 0.5 ? 1.5 : -1.5;
              current.r -= 0.08 * Math.random();
              newArr.push(current);
            }
          }
          newDataRef.current = newArr;
          const ctx = canvasRef.current?.getContext("2d");
          if (ctx) {
            ctx.clearRect(pos - 8, 0, 800, 120);
            newDataRef.current.forEach(({ x, y, r, color }) => {
              if (x > pos - 8 && r > 0) {
                ctx.beginPath();
                ctx.rect(x, y, r, r);
                ctx.fillStyle = color;
                ctx.fill();
              }
            });
          }
          if (newDataRef.current.length > 0 && pos > -40) {
            animateFrame(pos - 18);
          } else {
            onDone();
            setAnimating(false);
          }
        });
      };

      animateFrame(maxX);
    },
    [activeValue, animating, draw]
  );

  const emitChange = (nextVal: string) => {
    if (!isControlled) setInternalValue(nextVal);
    onValueChange?.(nextVal);
    if (onChange) {
      const syntheticEvent = {
        target: { value: nextVal },
        currentTarget: { value: nextVal },
      } as React.ChangeEvent<HTMLInputElement>;
      onChange(syntheticEvent);
    }
  };

  const handleClear = () => {
    triggerVanish(() => {
      emitChange("");
      inputRef.current?.focus();
    });
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitted = activeValue;
    if (clearOnSubmit && submitted) {
      triggerVanish(() => {
        emitChange("");
        onSubmit?.(e, submitted);
      });
    } else {
      onSubmit?.(e, submitted);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={cn(
        "group relative flex items-center w-full h-11 rounded-full bg-white/90 dark:bg-[#0b1120]/90 border border-slate-200/90 dark:border-white/12 shadow-[0_2px_14px_-4px_rgba(15,23,42,0.08)] dark:shadow-[0_4px_20px_-4px_rgba(0,0,0,0.5),inset_0_1px_0_0_rgba(255,255,255,0.06)] backdrop-blur-xl transition-all duration-300 focus-within:border-cyan-500/60 dark:focus-within:border-cyan-400/60 focus-within:shadow-[0_0_0_3px_rgba(14,165,233,0.16)] overflow-hidden",
        className
      )}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute left-8 top-[15%] origin-top-left scale-50 pr-20",
          animating ? "opacity-100" : "opacity-0"
        )}
      />

      <Search className="ml-3.5 w-4 h-4 text-slate-400 group-focus-within:text-cyan-500 dark:group-focus-within:text-cyan-400 transition-colors shrink-0 pointer-events-none" />

      <input
        ref={inputRef}
        type="text"
        autoFocus={autoFocus}
        value={activeValue}
        onChange={(e) => {
          if (!animating) {
            if (!isControlled) setInternalValue(e.target.value);
            onValueChange?.(e.target.value);
            onChange?.(e);
          }
        }}
        className={cn(
          "w-full h-full bg-transparent border-none pl-2.5 pr-20 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-0 relative z-10",
          mono && "font-mono",
          animating && "text-transparent dark:text-transparent",
          inputClassName
        )}
      />

      {/* Animated Rotating Placeholders */}
      <div className="pointer-events-none absolute inset-0 flex items-center pl-10 pr-20">
        <AnimatePresence mode="wait">
          {!activeValue && !animating && (
            <motion.p
              key={`placeholder-${currentPlaceholder}`}
              initial={{ y: 6, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -8, opacity: 0 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="w-full truncate text-left text-xs sm:text-sm font-normal text-slate-400 dark:text-slate-400/80"
            >
              {placeholders[currentPlaceholder]}
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      {/* Right controls: Clear button (triggers particle vanish) + custom rightSlot + Submit pill */}
      <div className="absolute right-1.5 z-20 flex items-center gap-1">
        {activeValue && !animating && (
          <button
            type="button"
            onClick={handleClear}
            title="Effacer la recherche"
            className="flex size-7 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/10 hover:text-slate-700 dark:hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        {rightSlot}
        {onSubmit && (
          <button
            type="submit"
            disabled={!activeValue}
            aria-label="Rechercher"
            className="flex size-7 items-center justify-center rounded-full bg-gradient-to-r from-blue-600 to-indigo-800 text-white shadow-sm transition-all disabled:opacity-25 cursor-pointer disabled:cursor-default hover:brightness-110"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </form>
  );
}
