import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { QueryProvider } from "@/providers/QueryProvider";
import { SocketProvider } from "@/providers/SocketProvider";
import TopLoader from "@/components/TopLoader";
import RouteChangeListener from "@/components/RouteChangeListener";
import Toaster from "@/components/Toaster";
import { DialogHost } from "@/components/ui";
import { PwaInstallManager } from "@/components/PwaInstallManager";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "MYAN Group CRM — WhatsApp Business, Quotations & HR",
  description: "Multi-company WhatsApp Business CRM, VAT Quotations, Invoices, Warehouses, Service & UAE HR.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "MYAN CRM",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#0F172A",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

// Applies the saved theme before first paint to avoid a light-mode flash
const themeScript = `try{if(localStorage.getItem('chatflow-dark')==='1')document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className={inter.variable}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <TopLoader />
        <RouteChangeListener />
        <QueryProvider>
          <SocketProvider>
            {children}
          </SocketProvider>
        </QueryProvider>
        <Toaster />
        <DialogHost />
        <PwaInstallManager />
      </body>
    </html>
  );
}
