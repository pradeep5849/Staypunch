// Localization-ready formatting and validation helpers (BCP 47 locales, date/time formats, measurement units, ISO 3166-1 countries).

import { assertIsoDate, assertWallTime } from "./time";

export const DATE_FORMATS = [
  "YYYY-MM-DD",
  "DD/MM/YYYY",
  "MM/DD/YYYY",
  "DD.MM.YYYY",
] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

export const TIME_FORMATS = ["12h", "24h"] as const;
export type TimeFormat = (typeof TIME_FORMATS)[number];

export const MEASUREMENT_UNITS = ["metric", "imperial"] as const;
export type MeasurementUnit = (typeof MEASUREMENT_UNITS)[number];

export function isValidCountryCode(code: string): boolean {
  return /^[A-Z]{2}$/.test(code.trim().toUpperCase());
}

export function normalizeCountryCode(code: string): string {
  const normalized = code.trim().toUpperCase();
  if (!isValidCountryCode(normalized)) {
    throw new Error(`Invalid ISO 3166-1 alpha-2 country code: ${code}`);
  }
  return normalized;
}

export function isValidBcp47Locale(locale: string): boolean {
  const trimmed = locale.trim();
  if (!trimmed || trimmed.length > 35) return false;
  try {
    const canonical = Intl.getCanonicalLocales(trimmed);
    return canonical.length > 0;
  } catch {
    return false;
  }
}

export function normalizeBcp47Locale(locale: string): string {
  const trimmed = locale.trim();
  if (!isValidBcp47Locale(trimmed)) {
    throw new Error(`Invalid BCP 47 locale tag: ${locale}`);
  }
  return Intl.getCanonicalLocales(trimmed)[0];
}

export function formatCalendarDate(
  isoDate: string,
  format: DateFormat,
): string {
  const { year, month, day } = assertIsoDate(isoDate);
  const y = String(year).padStart(4, "0");
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  switch (format) {
    case "DD/MM/YYYY":
      return `${d}/${m}/${y}`;
    case "MM/DD/YYYY":
      return `${m}/${d}/${y}`;
    case "DD.MM.YYYY":
      return `${d}.${m}.${y}`;
    case "YYYY-MM-DD":
    default:
      return `${y}-${m}-${d}`;
  }
}

export function formatWallTime(wallTime: string, format: TimeFormat): string {
  const { hour, minute } = assertWallTime(wallTime);
  const mm = String(minute).padStart(2, "0");
  if (format === "24h") {
    return `${String(hour).padStart(2, "0")}:${mm}`;
  }
  const period = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${mm} ${period}`;
}

export function formatArea(
  value: number,
  unit: MeasurementUnit,
  locale = "en",
): string {
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
  }).format(value);
  return unit === "imperial" ? `${formatted} sq ft` : `${formatted} m²`;
}
