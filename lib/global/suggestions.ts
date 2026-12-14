// Advisory location-based suggestions for property onboarding.
// Always requires explicit user confirmation and supports full manual override (decision D-010).

import { currencyMinorUnits } from "./currency";
import type { DateFormat, MeasurementUnit, TimeFormat } from "./localization";
import { normalizeCountryCode } from "./localization";

export type PropertyLocationSuggestion = {
  countryCode: string;
  timezone: string;
  currencyCode: string;
  currencyMinorUnits: 0 | 2 | 3 | 4;
  locale: string;
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  measurementUnit: MeasurementUnit;
  taxJurisdiction: string;
  advisory: true;
  requiresConfirmation: true;
};

type CountryPreset = {
  timezone: string;
  currencyCode: string;
  locale: string;
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  measurementUnit: MeasurementUnit;
  taxJurisdiction: string;
  regionTimezones?: Record<string, string>;
};

const COUNTRY_PRESETS: Record<string, CountryPreset> = {
  US: {
    timezone: "America/New_York",
    currencyCode: "USD",
    locale: "en-US",
    dateFormat: "MM/DD/YYYY",
    timeFormat: "12h",
    measurementUnit: "imperial",
    taxJurisdiction: "US",
    regionTimezones: {
      CA: "America/Los_Angeles",
      WA: "America/Los_Angeles",
      OR: "America/Los_Angeles",
      NV: "America/Los_Angeles",
      TX: "America/Chicago",
      IL: "America/Chicago",
      CO: "America/Denver",
      AZ: "America/Phoenix",
      HI: "Pacific/Honolulu",
      AK: "America/Anchorage",
    },
  },
  CA: {
    timezone: "America/Toronto",
    currencyCode: "CAD",
    locale: "en-CA",
    dateFormat: "YYYY-MM-DD",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "CA",
    regionTimezones: {
      BC: "America/Vancouver",
      AB: "America/Edmonton",
      MB: "America/Winnipeg",
      NS: "America/Halifax",
    },
  },
  GB: {
    timezone: "Europe/London",
    currencyCode: "GBP",
    locale: "en-GB",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "GB-VAT",
  },
  DE: {
    timezone: "Europe/Berlin",
    currencyCode: "EUR",
    locale: "de-DE",
    dateFormat: "DD.MM.YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "DE-VAT",
  },
  FR: {
    timezone: "Europe/Paris",
    currencyCode: "EUR",
    locale: "fr-FR",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "FR-VAT",
  },
  ES: {
    timezone: "Europe/Madrid",
    currencyCode: "EUR",
    locale: "es-ES",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "ES-VAT",
  },
  IT: {
    timezone: "Europe/Rome",
    currencyCode: "EUR",
    locale: "it-IT",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "IT-VAT",
  },
  CH: {
    timezone: "Europe/Zurich",
    currencyCode: "CHF",
    locale: "de-CH",
    dateFormat: "DD.MM.YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "CH-VAT",
  },
  AE: {
    timezone: "Asia/Dubai",
    currencyCode: "AED",
    locale: "en-AE",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "AE-VAT",
  },
  SA: {
    timezone: "Asia/Riyadh",
    currencyCode: "SAR",
    locale: "ar-SA",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "12h",
    measurementUnit: "metric",
    taxJurisdiction: "SA-VAT",
  },
  KW: {
    timezone: "Asia/Kuwait",
    currencyCode: "KWD",
    locale: "ar-KW",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "12h",
    measurementUnit: "metric",
    taxJurisdiction: "KW",
  },
  OM: {
    timezone: "Asia/Muscat",
    currencyCode: "OMR",
    locale: "ar-OM",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "OM-VAT",
  },
  BH: {
    timezone: "Asia/Bahrain",
    currencyCode: "BHD",
    locale: "ar-BH",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "BH-VAT",
  },
  IN: {
    timezone: "Asia/Kolkata",
    currencyCode: "INR",
    locale: "en-IN",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "12h",
    measurementUnit: "metric",
    taxJurisdiction: "IN-GST",
  },
  NP: {
    timezone: "Asia/Kathmandu",
    currencyCode: "NPR",
    locale: "ne-NP",
    dateFormat: "YYYY-MM-DD",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "NP-VAT",
  },
  SG: {
    timezone: "Asia/Singapore",
    currencyCode: "SGD",
    locale: "en-SG",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "SG-GST",
  },
  JP: {
    timezone: "Asia/Tokyo",
    currencyCode: "JPY",
    locale: "ja-JP",
    dateFormat: "YYYY-MM-DD",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "JP-CT",
  },
  KR: {
    timezone: "Asia/Seoul",
    currencyCode: "KRW",
    locale: "ko-KR",
    dateFormat: "YYYY-MM-DD",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "KR-VAT",
  },
  TH: {
    timezone: "Asia/Bangkok",
    currencyCode: "THB",
    locale: "th-TH",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "TH-VAT",
  },
  ID: {
    timezone: "Asia/Makassar",
    currencyCode: "IDR",
    locale: "id-ID",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "ID-VAT",
    regionTimezones: {
      JK: "Asia/Jakarta",
      BA: "Asia/Makassar",
    },
  },
  AU: {
    timezone: "Australia/Sydney",
    currencyCode: "AUD",
    locale: "en-AU",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "12h",
    measurementUnit: "metric",
    taxJurisdiction: "AU-GST",
    regionTimezones: {
      WA: "Australia/Perth",
      QLD: "Australia/Brisbane",
      SA: "Australia/Adelaide",
    },
  },
  NZ: {
    timezone: "Pacific/Auckland",
    currencyCode: "NZD",
    locale: "en-NZ",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "12h",
    measurementUnit: "metric",
    taxJurisdiction: "NZ-GST",
  },
  MX: {
    timezone: "America/Mexico_City",
    currencyCode: "MXN",
    locale: "es-MX",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "MX-IVA",
  },
  BR: {
    timezone: "America/Sao_Paulo",
    currencyCode: "BRL",
    locale: "pt-BR",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "BR",
  },
  ZA: {
    timezone: "Africa/Johannesburg",
    currencyCode: "ZAR",
    locale: "en-ZA",
    dateFormat: "YYYY-MM-DD",
    timeFormat: "24h",
    measurementUnit: "metric",
    taxJurisdiction: "ZA-VAT",
  },
};

export function suggestPropertyLocationDefaults(input: {
  countryCode: string;
  region?: string;
}): PropertyLocationSuggestion {
  const countryCode = normalizeCountryCode(input.countryCode);
  const preset = COUNTRY_PRESETS[countryCode];
  if (!preset) {
    return {
      countryCode,
      timezone: "UTC",
      currencyCode: "USD",
      currencyMinorUnits: currencyMinorUnits("USD"),
      locale: `en-${countryCode}`,
      dateFormat: "YYYY-MM-DD",
      timeFormat: "24h",
      measurementUnit: "metric",
      taxJurisdiction: countryCode,
      advisory: true,
      requiresConfirmation: true,
    };
  }
  const regionKey = input.region?.trim().toUpperCase() ?? "";
  const timezone = preset.regionTimezones?.[regionKey] ?? preset.timezone;
  return {
    countryCode,
    timezone,
    currencyCode: preset.currencyCode,
    currencyMinorUnits: currencyMinorUnits(preset.currencyCode),
    locale: preset.locale,
    dateFormat: preset.dateFormat,
    timeFormat: preset.timeFormat,
    measurementUnit: preset.measurementUnit,
    taxJurisdiction: regionKey
      ? `${preset.taxJurisdiction}-${regionKey}`
      : preset.taxJurisdiction,
    advisory: true,
    requiresConfirmation: true,
  };
}
