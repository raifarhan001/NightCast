"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { Compass, ListOrdered, SlidersHorizontal, Ticket, Blend } from "lucide-react";
import AmbientGlow from "../shared/AmbientGlow";

interface AiStudioShellProps {
  title: string;
  subtitle: string;
  badgeText?: string;
  accentColor?: string;
  children: React.ReactNode;
}

const STUDIO_TABS = [
  { href: "/ai", label: "Overview", icon: Compass, exact: true },
  { href: "/ai/order", label: "Movie Order", icon: ListOrdered },
  { href: "/ai/mood", label: "Mood Match", icon: SlidersHorizontal },
  { href: "/ai/pick", label: "Pick For Me", icon: Ticket },
  { href: "/ai/blend", label: "Blend", icon: Blend },
];

export default function AiStudioShell({
  title,
  subtitle,
  badgeText = "NIGHTCAST STUDIO",
  accentColor = "#39AEA9",
  children,
}: AiStudioShellProps) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen bg-[#07090D] text-[#F4F4F5] pt-24 pb-28 px-4 sm:px-6 md:px-10 lg:px-12 relative overflow-x-hidden">
      <AmbientGlow />

      {/* Focused Editorial Spotlight Wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] opacity-[0.16] blur-3xl z-0 transition-colors duration-700"
        style={{
          background: `radial-gradient(ellipse 60% 50% at 18% 0%, ${accentColor}66 0%, rgba(245,158,11,0.08) 45%, transparent 75%)`,
        }}
      />

      <div className="max-w-7xl mx-auto relative z-10 space-y-8">
        {/* Studio Header & Precision Tab Bar */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-white/[0.08] pb-6">
          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0B0F16] border border-white/[0.1] text-[10px] font-mono font-semibold uppercase tracking-[0.22em] text-neutral-300">
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: accentColor, boxShadow: `0 0 10px ${accentColor}` }}
              />
              <span>{badgeText}</span>
            </div>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-normal tracking-[-0.02em] font-serif text-[#FAFAF9] leading-[0.98]">
              {title}
            </h1>
            <p className="text-xs sm:text-sm text-neutral-400 max-w-2xl leading-relaxed">
              {subtitle}
            </p>
          </div>

          {/* Sliding Tab Dock — fluid flex-wrap on mobile so Blend / Pick For Me are never cut off */}
          <nav
            aria-label="Nightcast Studio Tools"
            className="flex flex-wrap sm:flex-nowrap items-center gap-1 p-1.5 rounded-2xl bg-[#0B0F16]/90 backdrop-blur-xl border border-white/[0.1] sm:overflow-x-auto no-scrollbar shrink-0 shadow-[0_12px_32px_rgba(0,0,0,0.6)]"
          >
            {STUDIO_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-medium whitespace-nowrap transition-colors cursor-pointer active:scale-95 ${
                    isActive ? "text-[#070D14] font-semibold" : "text-neutral-300 hover:text-white"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="studio-active-tab"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      className="absolute inset-0 rounded-xl shadow-[0_4px_18px_rgba(0,0,0,0.4)] -z-10"
                      style={{ backgroundColor: accentColor === "#F59E0B" ? "#F59E0B" : "#F4F4F5" }}
                    />
                  )}
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? "text-[#07090D]" : ""}`} />
                  <span>{tab.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div>{children}</div>
      </div>
    </div>
  );
}
