import { Bricolage_Grotesque, DM_Sans } from "next/font/google";
import Landing from "@/views/Landing";

// Landing-only typefaces: Bricolage Grotesque for headings, DM Sans for body text
const display = Bricolage_Grotesque({ subsets: ["latin"], weight: ["500", "600", "700", "800"], variable: "--font-display", display: "swap" });
const body = DM_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-body", display: "swap" });

export default function HomePage() {
  return <Landing fontClassName={`${display.variable} ${body.variable}`} />;
}
