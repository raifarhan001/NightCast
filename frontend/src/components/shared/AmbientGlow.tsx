"use client";

import React, { memo } from "react";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import { useAmbientStore } from "../../store/ambientStore";
import { ImageService } from "../../lib/ImageService";

interface AmbientGlowProps {
  className?: string;
}

function AmbientGlow({ className = "" }: AmbientGlowProps) {
  const heroBackdrop = useAmbientStore((s) => s.heroBackdrop);
  const activeBackdrop = useAmbientStore((s) => s.activeBackdrop);
  const heroTitle = useAmbientStore((s) => s.heroTitle);
  const activeTitle = useAmbientStore((s) => s.activeTitle);

  // Card hover takes dynamic priority, otherwise active hero poster fills the ambient background
  const currentBackdrop = activeBackdrop || heroBackdrop;
  const currentTitle = activeTitle || heroTitle;

  const backdropUrl = currentBackdrop
    ? ImageService.getBackdrop(currentBackdrop, "w300", currentTitle || "Cinema")
    : null;

  return (
    <div
      className={`fixed inset-0 pointer-events-none overflow-hidden z-0 select-none ${className}`}
      style={{ contain: "strict" }}
    >
      {/* 1. Dynamic Full-Page Cinema Backdrop with GPU-Friendly Ambient Atmosphere */}
      <AnimatePresence mode="wait">
        {backdropUrl && (
          <motion.div
            key={backdropUrl}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: "linear" }}
            style={{ transform: "translate3d(0, 0, 0)" }}
            className="absolute inset-0 overflow-hidden z-0 transform-gpu"
          >
            <Image
              src={backdropUrl}
              alt={currentTitle || "Ambient Backdrop"}
              fill
              sizes="300px"
              className="object-cover object-top scale-110 filter blur-xl saturate-[1.2] brightness-[0.55]"
              priority
            />

            {/* Deep Cinema Scrim for Text/Card Contrast While Keeping Ambient Atmosphere */}
            <div className="absolute inset-0 bg-[#07090D] opacity-75" />
            <div className="absolute inset-0 bg-gradient-to-b from-[#07090D]/80 via-[#07090D]/55 to-[#07090D]" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* 2. Base Radial Ambient Atmosphere Fallback */}
      <div
        className="absolute inset-0 z-0 opacity-35 pointer-events-none"
        style={{
          background: `
            radial-gradient(circle at 18% 12%, rgba(57, 174, 169, 0.14) 0%, transparent 42%),
            radial-gradient(circle at 82% 22%, rgba(245, 158, 11, 0.08) 0%, transparent 45%),
            radial-gradient(circle at 50% 80%, rgba(164, 200, 225, 0.09) 0%, transparent 55%)
          `,
        }}
      />
    </div>
  );
}

export default memo(AmbientGlow);
