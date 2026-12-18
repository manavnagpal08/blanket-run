import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Blanket Run — Tonight's Coverage",
  description:
    "Winter volunteer coordination for blankets and jackets with transparent coverage math and safe reservations.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased selection:bg-amber-200 selection:text-stone-900">
        {children}
      </body>
    </html>
  );
}
