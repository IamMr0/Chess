import type { Metadata } from "next";
import { AccountProvider } from "@/components/account";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pixel Gambit | Chess Club",
  description: "Play chess with friends or a local AI, learn the rules, and practice tactics on the board.",
  icons: { icon: "/knight.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AccountProvider>
          <div className="club-shell"><SiteHeader />{children}</div>
        </AccountProvider>
      </body>
    </html>
  );
}
