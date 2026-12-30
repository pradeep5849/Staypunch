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
      <body>{children}</body>
    </html>
  );
}
