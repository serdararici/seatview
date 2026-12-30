import type { Metadata } from "next";
import { Big_Shoulders, Big_Shoulders_Stencil, Instrument_Sans } from "next/font/google";
import localFont from "next/font/local";
import type { CSSProperties } from "react";
import { cssVariables } from "@/theme";
import "./globals.css";

// All faces include latin-ext for Turkish (ç ğ ı İ ö ş ü). See theme fonts.
const bigShoulders = Big_Shoulders({
  variable: "--font-big-shoulders",
  subsets: ["latin", "latin-ext"],
  weight: "variable",
});

const bigShouldersStencil = Big_Shoulders_Stencil({
  variable: "--font-big-shoulders-stencil",
  subsets: ["latin", "latin-ext"],
  weight: ["700", "800"],
});

// Repaired "4" and "L" for the stencil face (scripts/build-numerals.py). No
// metric fallback: it would catch every other character of the stack.
const numerals = localFont({
  src: "../theme/fonts/seatview-numerals.woff2",
  variable: "--font-seatview-numerals",
  weight: "800",
  adjustFontFallback: false,
});

const instrumentSans = Instrument_Sans({
  variable: "--font-instrument-sans",
  subsets: ["latin", "latin-ext"],
  weight: "variable",
});

export const metadata: Metadata = {
  title: "seatview – koltuğundan sahneyi gör",
  description: "Bileti almadan önce seçtiğin koltuktan sahnenin nasıl görüneceğini tahmini bir 3B görüntüyle gör.",
  // Not public yet: keep search engines out until the data is verified.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="tr"
      className={`${bigShoulders.variable} ${bigShouldersStencil.variable} ${numerals.variable} ${instrumentSans.variable}`}
      // Theme tokens as CSS custom properties; single source: src/theme.
      style={cssVariables() as CSSProperties}
    >
      <body>{children}</body>
    </html>
  );
}
