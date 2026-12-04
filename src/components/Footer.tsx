import { Cpu } from "lucide-react";

export function Footer() {
  return (
    <footer className="mt-auto border-t border-slate-200/70 dark:border-white/8 bg-white/40 dark:bg-[#080c17]/60 backdrop-blur-md py-6 no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-slate-600 dark:text-slate-400">
          <div className="flex size-6 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500 to-indigo-600 text-white">
            <Cpu className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-bold tracking-tight text-slate-800 dark:text-slate-200">
            ElectroStock
          </span>
          <span className="text-[11px] font-mono text-slate-400">
            • Precision Hardware Lab
          </span>
        </div>
        <p className="text-xs text-slate-400 dark:text-slate-500 font-mono">
          © 2025-{new Date().getFullYear()} ElectroStock
        </p>
      </div>
    </footer>
  );
}
