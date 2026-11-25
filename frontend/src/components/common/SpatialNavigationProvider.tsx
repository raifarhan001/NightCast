"use client";

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Direction,
  TV_KEY_MAP,
  TV_NUM_KEY_CODES,
  isTvUserAgent,
  findNextSpatialElement,
  focusAndScrollIntoView,
  focusInitialInteractiveElement,
  handleSmartTvBack,
} from "../../lib/spatialNavigation";
import { Tv } from "lucide-react";

interface SpatialNavigationContextType {
  isTvMode: boolean;
  setTvMode: (val: boolean) => void;
  focusInitial: () => boolean;
  focusElement: (el: HTMLElement) => void;
}

const SpatialNavigationContext = createContext<SpatialNavigationContextType>({
  isTvMode: false,
  setTvMode: () => {},
  focusInitial: () => false,
  focusElement: () => {},
});

export const useSpatialNavigation = () => useContext(SpatialNavigationContext);

// Dedicated hardware Smart TV remote keys that signal TV input even if UA didn't match
const HARDWARE_TV_KEYCODES = new Set([19, 20, 21, 22, 23, 179, 461, 10009, 4]);
const HARDWARE_TV_KEYS = new Set(["Select", "Accept", "GoBack", "MediaPlayPause", "MediaPlay", "MediaPause"]);

function isInteractiveNativeControl(el: HTMLElement | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "SELECT" || el.isContentEditable) return true;
  if (tag === "INPUT" && (el as HTMLInputElement).type === "range") return true;
  const role = el.getAttribute("role");
  return role === "combobox" || role === "slider" || role === "listbox" || role === "option";
}

export default function SpatialNavigationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();

  const [isTvMode, setIsTvModeState] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return isTvUserAgent() || localStorage.getItem("nightcast_tv_mode") === "true";
    } catch {
      return isTvUserAgent();
    }
  });

  const [showTvPill, setShowTvPill] = useState(false);
  const hidePillTimerRef = useRef<NodeJS.Timeout | null>(null);

  const setTvMode = useCallback((active: boolean) => {
    setIsTvModeState(active);
    if (typeof window !== "undefined") {
      try {
        if (active) {
          localStorage.setItem("nightcast_tv_mode", "true");
        } else {
          localStorage.removeItem("nightcast_tv_mode");
        }
      } catch {}
    }
    if (typeof document !== "undefined") {
      if (active) {
        document.documentElement.setAttribute("data-tv-mode", "true");
        setShowTvPill(true);
        if (hidePillTimerRef.current) clearTimeout(hidePillTimerRef.current);
        hidePillTimerRef.current = setTimeout(() => {
          setShowTvPill(false);
        }, 5000);
      } else {
        document.documentElement.removeAttribute("data-tv-mode");
        document.querySelectorAll('[data-tv-focused="true"]').forEach((el) => {
          el.removeAttribute("data-tv-focused");
        });
        setShowTvPill(false);
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      if (hidePillTimerRef.current) clearTimeout(hidePillTimerRef.current);
    };
  }, []);

  const focusInitial = useCallback(() => {
    return focusInitialInteractiveElement();
  }, []);

  const focusElement = useCallback((el: HTMLElement) => {
    focusAndScrollIntoView(el);
  }, []);

  useEffect(() => {
    if (isTvMode && typeof document !== "undefined") {
      document.documentElement.setAttribute("data-tv-mode", "true");
    }
  }, [isTvMode]);

  useEffect(() => {
    const shouldAutoFocus = isTvMode || isTvUserAgent();
    if (!shouldAutoFocus) return;

    const t1 = setTimeout(() => {
      focusInitial();
    }, 180);

    const t2 = setTimeout(() => {
      const active = document.activeElement;
      if (!active || active === document.body || !document.querySelector('[data-tv-focused="true"]')) {
        focusInitial();
      }
    }, 650);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [pathname, isTvMode, focusInitial]);

  // Deactivate TV Mode automatically if user switches to mouse or touch
  useEffect(() => {
    if (typeof window === "undefined") return;

    let mouseMoveThreshold = 0;
    const handlePointerMove = () => {
      mouseMoveThreshold += 1;
      if (mouseMoveThreshold > 3 && isTvMode) {
        setTvMode(false);
        mouseMoveThreshold = 0;
      }
    };

    const handlePointerDown = () => {
      if (isTvMode) {
        setTvMode(false);
        mouseMoveThreshold = 0;
      }
    };

    window.addEventListener("mousemove", handlePointerMove, { passive: true });
    window.addEventListener("touchstart", handlePointerDown, { passive: true });

    return () => {
      window.removeEventListener("mousemove", handlePointerMove);
      window.removeEventListener("touchstart", handlePointerDown);
    };
  }, [isTvMode, setTvMode]);

  // Master D-Pad / Remote Navigation Event Listener — strictly gated to active TV Mode or hardware remote keys
  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key;
      const keyCode = e.keyCode;
      const isHardwareTvKey = HARDWARE_TV_KEYCODES.has(keyCode) || HARDWARE_TV_KEYS.has(key);

      if (!isTvMode && !isHardwareTvKey) {
        return;
      }

      if (isHardwareTvKey && !isTvMode) {
        setTvMode(true);
      }

      const active = document.activeElement as HTMLElement | null;

      // Never hijack native interactive controls like comboboxes, dropdowns, sliders, or rich editors
      if (isInteractiveNativeControl(active) || isInteractiveNativeControl(e.target as HTMLElement | null)) {
        return;
      }

      const isUp = TV_KEY_MAP.UP.includes(key) || TV_NUM_KEY_CODES.UP.includes(keyCode);
      const isDown = TV_KEY_MAP.DOWN.includes(key) || TV_NUM_KEY_CODES.DOWN.includes(keyCode);
      const isLeft = TV_KEY_MAP.LEFT.includes(key) || TV_NUM_KEY_CODES.LEFT.includes(keyCode);
      const isRight = TV_KEY_MAP.RIGHT.includes(key) || TV_NUM_KEY_CODES.RIGHT.includes(keyCode);
      const isArrow = isUp || isDown || isLeft || isRight;

      const isSelect = TV_KEY_MAP.SELECT.includes(key) || TV_NUM_KEY_CODES.SELECT.includes(keyCode);
      const isBack = TV_KEY_MAP.BACK.includes(key) || TV_NUM_KEY_CODES.BACK.includes(keyCode);

      if (isBack) {
        if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
          if (key === "Backspace") {
            return;
          }
        }
        e.preventDefault();
        e.stopPropagation();
        handleSmartTvBack(router);
        return;
      }

      if (isArrow) {
        if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
          const input = active as HTMLInputElement;
          const cursorPos = input.selectionStart ?? 0;
          const textLen = input.value.length;
          if ((isLeft && cursorPos > 0) || (isRight && cursorPos < textLen)) {
            return;
          }
        }

        e.preventDefault();
        e.stopPropagation();

        let dir: Direction = "right";
        if (isUp) dir = "up";
        if (isDown) dir = "down";
        if (isLeft) dir = "left";

        if (!active || active === document.body || !active.isConnected) {
          focusInitial();
          return;
        }

        const next = findNextSpatialElement(active, dir);
        if (next) {
          focusAndScrollIntoView(next);
        }
        return;
      }

      if (isSelect) {
        if (active && active !== document.body) {
          // Let native forms/inputs/buttons/links handle standard Enter cleanly
          if (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "BUTTON" || active.tagName === "A") {
            if (isHardwareTvKey) {
              e.preventDefault();
              active.click();
            }
            return;
          }
          if (active.getAttribute("role") === "button" || active.hasAttribute("data-tv-card") || active.tabIndex >= 0) {
            e.preventDefault();
            active.click();
          }
        } else {
          focusInitial();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [isTvMode, setTvMode, router, focusInitial]);

  return (
    <SpatialNavigationContext.Provider
      value={{
        isTvMode,
        setTvMode,
        focusInitial,
        focusElement,
      }}
    >
      {children}

      {isTvMode && showTvPill && (
        <aside
          role="status"
          aria-label="Smart TV Remote Navigation Active"
          className="fixed bottom-6 right-6 z-[9999] pointer-events-none flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-[#0B131B]/90 backdrop-blur-2xl border border-[#39AEA9]/50 text-white text-xs font-semibold shadow-[0_8px_32px_rgba(0,0,0,0.8),0_0_20px_rgba(57,174,169,0.4)] animate-in fade-in slide-in-from-bottom-3 duration-300"
        >
          <div className="w-2 h-2 rounded-full bg-[#39AEA9] animate-pulse" />
          <Tv className="w-3.5 h-3.5 text-[#39AEA9]" />
          <span className="text-[#F0F0F0] tracking-wide">TV Remote Active</span>
          <span className="text-[#8FA8AD] text-[10px] font-mono">D-Pad • OK • Back</span>
        </aside>
      )}
    </SpatialNavigationContext.Provider>
  );
}
