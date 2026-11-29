import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { QueryProvider } from "@/providers/QueryProvider";
import { SocketProvider } from "@/providers/SocketProvider";
import TopLoader from "@/components/TopLoader";
import RouteChangeListener from "@/components/RouteChangeListener";
import Toaster from "@/components/Toaster";
import { DialogHost } from "@/components/ui";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "ChatFlow AI — WhatsApp Business CRM",
  description: "Shared inbox, quotations, discount approvals, and CRM for WhatsApp, Instagram and Messenger.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "MYAN CRM",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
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
      </body>
    </html>
  );
}
