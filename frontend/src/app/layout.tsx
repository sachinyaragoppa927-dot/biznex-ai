import MaterialTouch from '@/components/MaterialTouch';
import type { Metadata } from "next";
import AppShell from "@/components/AppShell";
import "./globals.css";

export const metadata: Metadata = {
  title: "BIZNEX AI by Astra — Intelligent Business OS",
  description: "Mobile-first billing, append-only inventory, demand forecasting, and AI assistant by Astra.",
  manifest: "/manifest.json",
  icons: { icon: "/logo.png", apple: "/logo.png" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="bg-[#FAF8F5] text-[#1C1714] antialiased">
        <AppShell>{children}</AppShell>
      <MaterialTouch /></body>
    </html>
  );
}
