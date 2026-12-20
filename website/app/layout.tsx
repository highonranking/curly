import type { Metadata } from "next";
import { Fraunces, Geist, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const display = Fraunces({
  subsets: ["latin"],
  variable: "--font-display",
});

const body = Geist({
  subsets: ["latin"],
  variable: "--font-body",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://curly.dev"),
  title: "Curly — Deterministic API contracts from real traffic",
  description:
    "Turn curl requests and HAR captures into typed API scenarios, MSW handlers, agent context, and schema-drift checks. Zero LLM. Zero guesswork.",
  keywords: [
    "Curly",
    "API contracts",
    "curl",
    "HAR",
    "MSW",
    "TypeScript",
    "schema drift",
  ],
  openGraph: {
    title: "Curly — Deterministic contracts before mocks rot",
    description:
      "Generate, import, and verify frontend API scenarios without an LLM or backend.",
    type: "website",
    images: [{ url: "/opengraph.svg", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Curly — Deterministic API contracts",
    description:
      "Real traffic in. Typed, testable, drift-checked contracts out.",
    images: ["/opengraph.svg"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${body.variable} ${mono.variable}`}>
        {children}
      </body>
    </html>
  );
}
