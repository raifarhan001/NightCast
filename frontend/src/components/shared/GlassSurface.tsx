"use client";

import React, { useRef, useCallback, useEffect } from "react";

interface GlassSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  interactive?: boolean;
  className?: string;
}

/**
 * 120fps GPU Specular Frosted Glass Container.
 * Tracks cursor position via requestAnimationFrame directly onto CSS variables
 * (--gx, --gy) so light sheen glides smoothly with zero React re-renders.
 */
export default function GlassSurface({
  children,
  interactive = true,
  className = "",
  onPointerMove,
  ...rest
}: GlassSurfaceProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (interactive && containerRef.current) {
        const clientX = e.clientX;
        const clientY = e.clientY;
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          const el = containerRef.current;
          if (!el) return;
          const rect = el.getBoundingClientRect();
          el.style.setProperty("--gx", `${clientX - rect.left}px`);
          el.style.setProperty("--gy", `${clientY - rect.top}px`);
        });
      }
      onPointerMove?.(e);
    },
    [interactive, onPointerMove]
  );

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      className={`${
        interactive ? "obsidian-glass-interactive" : "obsidian-glass"
      } ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
