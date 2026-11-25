import React from 'react';
import type { Metadata, Viewport } from "next";
import { Inter, Syne, JetBrains_Mono, Instrument_Serif } from "next/font/google";
import "../styles/globals.css";
import Providers from "../components/common/Providers";
import Header from "../components/common/Header";
import Footer from "../components/common/Footer";
import RouteProgressBar from "../components/common/RouteProgressBar";
import RouteScrollRestoration from "../components/common/RouteScrollRestoration";
import { GlobalErrorBoundary } from '../components/shared/ErrorBoundaries';

const inter = Inter({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800", "900"],
  variable: "--font-sans",
  display: "swap",
});

const syne = Syne({
  subsets: ["latin"],
  weight: ["700", "800"],
  variable: "--font-display",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono",
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  variable: "--font-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Nightcast — Watch Movies & Shows",
    template: "%s | Nightcast"
  },
  description: "Next-Generation Cinematic Streaming Experience.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
    apple: "/apple-touch-icon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#07090D",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`dark ${inter.variable} ${syne.variable} ${jetbrainsMono.variable} ${instrumentSerif.variable}`} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                if (typeof window === 'undefined') return;
                function isExtensionError(err) {
                  if (!err) return false;
                  var msg = String(err.message || err || '');
                  var stack = String(err.stack || '');
                  var filename = String(err.filename || '');
                  return (
                    filename.indexOf('chrome-extension://') !== -1 ||
                    filename.indexOf('moz-extension://') !== -1 ||
                    filename.indexOf('safari-extension://') !== -1 ||
                    stack.indexOf('chrome-extension://') !== -1 ||
                    stack.indexOf('moz-extension://') !== -1 ||
                    stack.indexOf('safari-extension://') !== -1 ||
                    msg.indexOf('chrome: call method') !== -1 ||
                    msg.indexOf('Window message') !== -1 ||
                    msg.indexOf('ResizeObserver loop') !== -1
                  );
                }
                window.addEventListener('error', function(event) {
                  if (isExtensionError(event.error) || isExtensionError(event)) {
                    event.stopImmediatePropagation();
                    event.preventDefault();
                    return true;
                  }
                }, true);
                window.addEventListener('unhandledrejection', function(event) {
                  if (isExtensionError(event.reason)) {
                    event.stopImmediatePropagation();
                    event.preventDefault();
                    return true;
                  }
                }, true);
              })();
            `
          }}
        />
      </head>
      <body className="min-h-screen bg-[#07090D] text-[#F4F4F5] antialiased selection:bg-[#39AEA9]/30 selection:text-white overflow-x-hidden font-sans relative">
        {/* Skip to Main Content Link for Keyboard / Screen Reader Accessibility */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 z-[9999] px-4 py-2 bg-[#39AEA9] text-[#07090D] font-bold text-xs rounded-full shadow-[0_0_20px_rgba(57,174,169,0.7)] outline-none focus:ring-2 focus:ring-white"
        >
          Skip to main content
        </a>

        <GlobalErrorBoundary>
          <Providers>
            <RouteProgressBar />
            <RouteScrollRestoration />
            <div className="flex flex-col min-h-screen relative z-10 w-full">
              {/* Header with full navigation */}
              <Header />

              <main id="main-content" className="flex-1 w-full flex flex-col relative z-10 pb-20 md:pb-0">
                <div className="flex-grow">
                  {children}
                </div>
                <Footer />
              </main>
            </div>
          </Providers>
        </GlobalErrorBoundary>
      </body>
    </html>
  );
}
