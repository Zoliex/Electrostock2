import React from "react";
import { cn } from "../../lib/utils";
import { CardSpotlight } from "./card-spotlight";

export function BentoGrid({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 md:grid-cols-6 lg:grid-cols-12 gap-5 w-full",
        className
      )}
    >
      {children}
    </div>
  );
}

export function BentoGridItem({
  className,
  title,
  description,
  header,
  icon,
  spotlightColor,
  children,
}: {
  className?: string;
  title?: string | React.ReactNode;
  description?: string | React.ReactNode;
  header?: React.ReactNode;
  icon?: React.ReactNode;
  spotlightColor?: string;
  children?: React.ReactNode;
}) {
  return (
    <CardSpotlight
      spotlightColor={spotlightColor}
      className={cn("p-5 sm:p-6 flex flex-col justify-between", className)}
    >
      {header}
      {(icon || title || description) && (
        <div className="transition duration-200">
          {icon}
          {title && (
            <div className="font-bold text-slate-900 dark:text-slate-100 mt-2 mb-1">
              {title}
            </div>
          )}
          {description && (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {description}
            </div>
          )}
        </div>
      )}
      {children}
    </CardSpotlight>
  );
}
