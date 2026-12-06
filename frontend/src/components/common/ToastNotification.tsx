"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { AnimatePresence, m } from "framer-motion";
import { Check, Bookmark, AlertCircle, X } from "lucide-react";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastData {
  id: string;
  message: string;
  type?: "success" | "info" | "error";
  action?: ToastAction;
}

export function triggerToast(
  message: string,
  type: "success" | "info" | "error" = "success",
  action?: ToastAction
) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("nightcast:toast", {
        detail: { message, type, action },
      })
    );
  }
}

export default function ToastNotification() {
  const [toasts, setToasts] = useState<ToastData[]>([]);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    const handleToastEvent = (event: Event) => {
      const customEvent = event as CustomEvent<{
        message: string;
        type?: "success" | "info" | "error";
        action?: ToastAction;
      }>;
      if (!customEvent.detail || !customEvent.detail.message) return;

      const newToast: ToastData = {
        id: `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        message: customEvent.detail.message,
        type: customEvent.detail.type || "success",
        action: customEvent.detail.action,
      };

      setToasts((prev) => [...prev.slice(-2), newToast]);

      const timerId = setTimeout(() => {
        timers.delete(timerId);
        removeToast(newToast.id);
      }, newToast.action ? 5500 : 3500);
      timers.add(timerId);
    };

    window.addEventListener("nightcast:toast", handleToastEvent);
    return () => {
      window.removeEventListener("nightcast:toast", handleToastEvent);
      timers.forEach((timerId) => clearTimeout(timerId));
      timers.clear();
    };
  }, [removeToast]);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 sm:bottom-[calc(2rem+env(safe-area-inset-bottom))] sm:right-8 z-[99999] flex flex-col gap-2 pointer-events-none select-none"
    >
      <AnimatePresence mode="popLayout">
        {toasts.map((t) => {
          const isSuccess = t.type === "success" || !t.type;
          const isError = t.type === "error";

          return (
            <m.div
              key={t.id}
              initial={{ opacity: 0, y: 16, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.92, transition: { duration: 0.2, ease: [0.16, 1, 0.3, 1] } }}
              transition={{ type: "spring", stiffness: 350, damping: 26, mass: 0.8 }}
              className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-2xl shadow-[0_16px_40px_rgba(0,0,0,0.85)] border backdrop-blur-2xl transform-gpu will-change-transform transition-all ${
                isError
                  ? "bg-rose-950/75 border-rose-500/40 text-rose-200 shadow-[inset_0_1px_1px_rgba(255,255,255,0.15)]"
                  : isSuccess
                  ? "bg-[#0B131B]/80 border-[#39AEA9]/50 text-[#F0F0F0] shadow-[inset_0_1px_1px_rgba(255,255,255,0.15),0_0_24px_rgba(57,174,169,0.3)]"
                  : "bg-[#0B131B]/80 border-white/[0.12] text-[#F0F0F0] shadow-[inset_0_1px_1px_rgba(255,255,255,0.15)]"
              }`}
            >
              <div className="shrink-0">
                {isError ? (
                  <AlertCircle className="w-4 h-4 text-rose-400" />
                ) : isSuccess ? (
                  <Check className="w-4 h-4 text-[#39AEA9]" />
                ) : (
                  <Bookmark className="w-4 h-4 text-[#A4C8E1]" />
                )}
              </div>
              <span className="text-xs font-sans font-semibold tracking-wide">
                {t.message}
              </span>
              {t.action && (
                <button
                  type="button"
                  onClick={() => {
                    t.action?.onClick();
                    removeToast(t.id);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#39AEA9] hover:bg-[#49c5bf] text-[#070D14] text-xs font-bold shrink-0 cursor-pointer transition"
                >
                  {t.action.label}
                </button>
              )}
              <button
                type="button"
                onClick={() => removeToast(t.id)}
                className="ml-2 text-[#8FA8AD] hover:text-[#F0F0F0] p-1 rounded-full transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
                aria-label="Dismiss toast"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </m.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
