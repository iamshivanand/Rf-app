import type { Metadata } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "RFApp · HR Portal",
  description: "Attendance, leave and payroll for your organisation",
};

/**
 * Runs before first paint so a saved light preference never flashes the dark
 * palette. Kept tiny and failure-tolerant (private mode can block storage).
 */
const THEME_BOOTSTRAP = `try{var t=localStorage.getItem('rfapp.theme');document.documentElement.dataset.theme=t==='light'?'light':'dark'}catch(e){document.documentElement.dataset.theme='dark'}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <Script id="theme-bootstrap" strategy="beforeInteractive">
          {THEME_BOOTSTRAP}
        </Script>
      </head>
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">{children}</body>
    </html>
  );
}
