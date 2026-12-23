import type { Metadata, Viewport } from "next";
import { Gowun_Batang, IBM_Plex_Mono, Newsreader, Nunito } from "next/font/google";
import type { ReactNode } from "react";
import "./styles.css";

const typewriter = IBM_Plex_Mono({ weight: ["400", "500"], subsets: ["latin"], variable: "--typewriter" });
const book = Newsreader({ subsets: ["latin"], variable: "--book", preload: false });
const soft = Nunito({ subsets: ["latin"], variable: "--soft-face", preload: false });
const letter = Gowun_Batang({ weight: ["400", "700"], subsets: ["latin"], variable: "--letter", preload: false });

export const metadata: Metadata = { title: "Getrdone", robots: { index: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={[typewriter, book, soft, letter].map((font) => font.variable).join(" ")}>
      <body>{children}</body>
    </html>
  );
}
