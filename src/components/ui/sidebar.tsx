import React, { createContext, useContext, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { cn } from "../../lib/utils";

export interface SidebarLinkItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  badge?: string | number;
  exact?: boolean;
}

interface SidebarContextProps {
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  animate: boolean;
}

const SidebarContext = createContext<SidebarContextProps | undefined>(undefined);

export function useSidebar() {
  const context = useContext(SidebarContext);
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider");
  }
  return context;
}

export function SidebarProvider({
  children,
  open: openProp,
  setOpen: setOpenProp,
  animate = true,
}: {
  children: React.ReactNode;
  open?: boolean;
  setOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  animate?: boolean;
}) {
  const [openState, setOpenState] = useState(false);
  const open = openProp !== undefined ? openProp : openState;
  const setOpen = setOpenProp !== undefined ? setOpenProp : setOpenState;

  return (
    <SidebarContext.Provider value={{ open, setOpen, animate }}>
      {children}
    </SidebarContext.Provider>
  );
}

export function Sidebar({
  children,
  open,
  setOpen,
  animate = true,
}: {
  children: React.ReactNode;
  open?: boolean;
  setOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  animate?: boolean;
}) {
  return (
    <SidebarProvider open={open} setOpen={setOpen} animate={animate}>
      {children}
    </SidebarProvider>
  );
}

export function DesktopSidebar({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const { open, setOpen, animate } = useSidebar();

  return (
    <motion.aside
      className={cn(
        "hidden md:flex md:flex-col h-screen sticky top-0 left-0 z-40 px-3 py-4 bg-white/85 dark:bg-[#090e1c]/90 backdrop-blur-2xl border-r border-slate-200/80 dark:border-white/10 shrink-0 select-none overflow-x-hidden",
        className
      )}
      animate={{
        width: animate ? (open ? 248 : 72) : 248,
      }}
      transition={{
        type: "spring",
        stiffness: 340,
        damping: 30,
      }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      {children}
    </motion.aside>
  );
}

export function MobileSidebar({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const { open, setOpen } = useSidebar();

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[90] md:hidden">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm"
          />
          <motion.aside
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ type: "spring", stiffness: 360, damping: 32 }}
            className={cn(
              "relative h-full w-72 max-w-[85vw] bg-white dark:bg-[#090e1c] border-r border-slate-200 dark:border-white/10 p-5 flex flex-col justify-between z-10 shadow-2xl",
              className
            )}
          >
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-4 top-4 p-2 rounded-full text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            {children}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

export function SidebarLink({
  link,
  className,
  onClick,
}: {
  link: SidebarLinkItem;
  className?: string;
  onClick?: () => void;
}) {
  const { open, animate, setOpen } = useSidebar();
  const location = useLocation();

  const isActive = link.exact
    ? location.pathname === link.href
    : location.pathname === link.href ||
      (link.href !== "/" && location.pathname.startsWith(link.href));

  return (
    <Link
      to={link.href}
      onClick={() => {
        onClick?.();
        if (typeof window !== "undefined" && window.innerWidth < 768) {
          setOpen(false);
        }
      }}
      title={!open ? link.label : undefined}
      className={cn(
        "group/sidebar relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
        isActive
          ? "text-cyan-700 dark:text-white font-semibold"
          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-white/[0.05]",
        className
      )}
    >
      {isActive && (
        <motion.div
          layoutId="aceternity-sidebar-active"
          transition={{ type: "spring", stiffness: 380, damping: 30 }}
          className="absolute inset-0 rounded-xl bg-gradient-to-r from-cyan-500/15 via-sky-500/10 to-indigo-500/10 dark:from-cyan-500/20 dark:via-sky-500/12 dark:to-indigo-500/10 border border-cyan-500/30 dark:border-cyan-400/30 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.12)]"
        />
      )}

      <span
        className={cn(
          "relative z-10 flex items-center justify-center shrink-0 transition-transform duration-200 group-hover/sidebar:scale-105",
          isActive
            ? "text-cyan-600 dark:text-cyan-400"
            : "text-slate-500 dark:text-slate-400 group-hover/sidebar:text-cyan-500 dark:group-hover/sidebar:text-cyan-300"
        )}
      >
        {link.icon}
        {!open && link.badge !== undefined && Number(link.badge) > 0 && (
          <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white text-[9px] font-mono font-bold flex items-center justify-center shadow-sm ring-2 ring-white dark:ring-[#090e1c]">
            {Number(link.badge) > 99 ? "99+" : link.badge}
          </span>
        )}
      </span>

      <motion.span
        animate={{
          display: animate ? (open ? "inline-flex" : "none") : "inline-flex",
          opacity: animate ? (open ? 1 : 0) : 1,
        }}
        transition={{ duration: 0.16 }}
        className="relative z-10 flex-1 items-center justify-between whitespace-pre truncate"
      >
        <span className="truncate group-hover/sidebar:translate-x-0.5 transition-transform duration-150">
          {link.label}
        </span>
        {link.badge !== undefined && (
          <span className="ml-2 rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-cyan-600 dark:text-cyan-300">
            {link.badge}
          </span>
        )}
      </motion.span>
    </Link>
  );
}
