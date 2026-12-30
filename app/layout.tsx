import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title:
    "StayPunch360 | All-in-One Hotel, Resort & Homestay Management Platform",
  description:
    "Unified hospitality SaaS platform for hotels, resorts, and homestays: PMS, Direct Booking Engine, Front Desk, Inventory & Rates, Revenue Management, Guest CRM, Housekeeping, Restaurant POS, Banquets, Accounting & GST, and Multi-Property Analytics.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..600&family=Manrope:wght@500;600;700;800&display=swap"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
