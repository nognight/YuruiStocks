import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "YuruiStocks",
  description: "A full-stack stock analysis application"
};

export default function RootLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
