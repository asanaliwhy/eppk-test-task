import type { Metadata } from "next";
import Link from "next/link";
import localFont from "next/font/local";
import "./globals.css";

const geistSans = localFont({
  src: "./fonts/Geist-Variable.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ЕППК филиала — KTCU LMS",
  description: "Тестовое задание: единый план профессиональной подготовки филиала",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <body suppressHydrationWarning className={`${geistSans.variable} min-h-screen antialiased`}>
        <header className="bg-brand text-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4">
            <Link href="/" className="text-sm font-bold uppercase tracking-wider">
              KTCU LMS
            </Link>
            <nav className="flex gap-4 text-sm text-slate-200">
              <Link href="/" className="hover:text-white">
                ЕППК филиала
              </Link>
              <Link href="/styleguide" className="hover:text-white">
                Стиль
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-6xl overflow-x-clip px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
