import type { Metadata, Viewport } from "next";
import "@fontsource-variable/onest";
import "./globals.css";
import { AppFeel } from "@/components/AppFeel";
import { ErrorReporter } from "@/components/ErrorReporter";
import { ConnectionWatch } from "@/components/system/ConnectionWatch";

/*
 * In the split build every staff surface is its own site that installs on a
 * phone with its own manifest, icon and name. The guest menu is opened from a
 * QR code and is not installed.
 */
const surface = process.env.NEXT_PUBLIC_SPLIT === "1" ? process.env.NEXT_PUBLIC_SURFACE : undefined;
const installable = !!surface && surface !== "menu";

export const metadata: Metadata = {
  title: { default: "yanyin.crm", template: "%s · yanyin" },
  description: "The restaurant operating system your staff actually want to open.",
  ...(installable
    ? {
        manifest: "/manifest.webmanifest",
        icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
        appleWebApp: { capable: true, title: `yanyin ${surface}`, statusBarStyle: "default" as const },
      }
    : {}),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // An app, not a page: no pinch or double-tap zoom.
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  // Android: the keyboard shrinks the page, so fields and buttons stay above it.
  interactiveWidget: "resizes-content",
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">
        <AppFeel />
        <ErrorReporter />
        <ConnectionWatch />
        {children}
      </body>
    </html>
  );
}
