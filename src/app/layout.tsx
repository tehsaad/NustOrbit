import type { Metadata, Viewport } from "next";
import { Fraunces, Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

// Body: Plus Jakarta Sans, clean and friendly with clear numerals for marks and times.
const bodyFont = Plus_Jakarta_Sans({ variable: "--font-sans", subsets: ["latin"] });
// Display: Fraunces, a soft editorial serif for headings and big numbers (optical size and softness axes).
const displayFont = Fraunces({ variable: "--font-display", subsets: ["latin"], axes: ["opsz", "SOFT"], style: ["normal", "italic"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Orbit", template: "%s · Orbit" },
  description: "Everything in sync. Nothing forgotten. A personal academic and productivity command center.",
  applicationName: "Orbit",
  robots: { index: false, follow: false },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#141916" },
    { media: "(prefers-color-scheme: light)", color: "#fbf6ee" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${bodyFont.variable} ${displayFont.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
