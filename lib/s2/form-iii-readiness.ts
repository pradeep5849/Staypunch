// ─── India Foreign Guest Reporting: Form III (Formerly Form C) Readiness Workflow (BP-T13, D-12, J-09) ───
//
// Statutory Basis Cited in Technical Blueprint (December 2026):
// - Immigration and Foreigners Act, 2025 (in force 1 September 2025 via S.O. 3981(E))
// - Rule 17 of the Immigration and Foreigners Rules, 2025 (replacing 1992 Registration of Foreigners Rules)
// - Official portal: indianfrro.gov.in/formIII/ (no automated official submission API documented; validate live portal screens during onboarding)
//
// Key Rules Enforced:
// 1. OCI (Overseas Citizen of India) cardholders are explicitly reportable under Rule 17(1).
// 2. Two SEPARATE 24-hour clocks apply per individual foreigner (e.g. 18 tour-group members = 18 filings):
//    - Arrival filing within 24 hours of check-in ("as soon as may be but not beyond twenty-four hours", running through nights/weekends/holidays)
//    - Departure filing (date, time, next destination) within 24 hours of check-out under Rule 17(6)
// 3. Electronic guest particulars must be retained for AT LEAST ONE YEAR (365 days), producible to FRRO/police.

export type FormIIIAlertLevel =
  | "completed"
  | "on_track"
  | "warn_12h"
  | "urgent_18h"
  | "critical_22h"
  | "overdue_24h";

export interface FormIIIGuestRecord {
  guestId: string;
  reservationId?: string | null;
  fullName: string;
  nationalityCountryCode: string; // ISO-3166-1 alpha-2, e.g. 'US', 'GB', 'IN'
  isOciCardholder: boolean;
  passportNumber: string;
  passportIssueCountry?: string;
  visaOrOciNumber: string;
  visaType?: string; // e.g. 'Tourist', 'Business', 'OCI', 'X-Visa'
  indiaPhoneNumber: string;
  photoCaptured: boolean;
  arrivedFromPlace: string;
  nextDestinationPlace: string;
  arrivalAtIso: string; // UTC ISO timestamp of guest check-in
  arrivalFiledAtIso?: string | null;
  arrivalFrroReference?: string | null;
  departureAtIso?: string | null; // UTC ISO timestamp of guest check-out
  departureFiledAtIso?: string | null;
  departureFrroReference?: string | null;
}

export interface FormIIIClockStatus {
  clockKind: "arrival" | "departure";
  deadlineIso: string;
  hoursElapsed: number;
  hoursRemaining: number;
  alertLevel: FormIIIAlertLevel;
  filed: boolean;
  message: string;
}

export interface FormIIIReadinessSummary {
  reportable: boolean;
  reportableReason: string;
  nepalBhutanAdvisory: string | null;
  missingRequiredFields: string[];
  arrivalClock: FormIIIClockStatus | null;
  departureClock: FormIIIClockStatus | null;
  checkoutSoftWarning: string | null;
  retentionUntilIso: string; // minimum 1 year from arrival/departure
  portalReadyPacket: Record<string, unknown>;
}

const HOUR_MS = 3_600_000;
const TWENTY_FOUR_HOURS_MS = 24 * HOUR_MS;
const ONE_YEAR_MS = 365 * 24 * HOUR_MS;

export function isGuestReportableForFormIII(input: {
  nationalityCountryCode: string;
  isOciCardholder: boolean;
}): {
  reportable: boolean;
  reason: string;
  nepalBhutanAdvisory: string | null;
} {
  const nat = input.nationalityCountryCode.trim().toUpperCase();
  if (input.isOciCardholder) {
    return {
      reportable: true,
      reason:
        "OCI cardholder — explicitly reportable under Rule 17(1) of the Immigration and Foreigners Rules, 2025.",
      nepalBhutanAdvisory: null,
    };
  }
  if (nat === "NP" || nat === "BT") {
    return {
      reportable: true,
      reason: `Foreign nationality (${nat}) flagged for Form III readiness.`,
      nepalBhutanAdvisory:
        "Confirm Nepal/Bhutan guest Form III reporting applicability in writing with your local FRRO (no explicit exemption confirmed in late-2026 compliance summaries).",
    };
  }
  if (nat && nat !== "IN") {
    return {
      reportable: true,
      reason: `Foreign passport holder (${nat}) reportable under Immigration and Foreigners Act, 2025 Rule 17.`,
      nepalBhutanAdvisory: null,
    };
  }
  return {
    reportable: false,
    reason:
      "Indian citizen (non-OCI) — Form III foreign guest reporting not required.",
    nepalBhutanAdvisory: null,
  };
}

function evaluate24HourClock(
  clockKind: "arrival" | "departure",
  startIso: string,
  filedAtIso: string | null | undefined,
  nowMs: number,
): FormIIIClockStatus {
  const startMs = new Date(startIso).getTime();
  const deadlineMs = startMs + TWENTY_FOUR_HOURS_MS;
  const deadlineIso = new Date(deadlineMs).toISOString();
  if (filedAtIso) {
    return {
      clockKind,
      deadlineIso,
      hoursElapsed: Math.max(
        0,
        Math.round(
          ((new Date(filedAtIso).getTime() - startMs) / HOUR_MS) * 10,
        ) / 10,
      ),
      hoursRemaining: 0,
      alertLevel: "completed",
      filed: true,
      message: `Form III ${clockKind} filed at ${filedAtIso}.`,
    };
  }
  const elapsedMs = Math.max(0, nowMs - startMs);
  const hoursElapsed = Math.round((elapsedMs / HOUR_MS) * 10) / 10;
  const hoursRemaining = Math.round(((deadlineMs - nowMs) / HOUR_MS) * 10) / 10;

  let alertLevel: FormIIIAlertLevel = "on_track";
  if (hoursElapsed >= 24) alertLevel = "overdue_24h";
  else if (hoursElapsed >= 22) alertLevel = "critical_22h";
  else if (hoursElapsed >= 18) alertLevel = "urgent_18h";
  else if (hoursElapsed >= 12) alertLevel = "warn_12h";

  const message =
    alertLevel === "overdue_24h"
      ? `OVERDUE (>24h): Form III ${clockKind} filing exceeded the statutory 24-hour Rule 17 deadline!`
      : `Form III ${clockKind} filing due in ${Math.max(0, hoursRemaining)}h (deadline ${deadlineIso}).`;

  return {
    clockKind,
    deadlineIso,
    hoursElapsed,
    hoursRemaining,
    alertLevel,
    filed: false,
    message,
  };
}

export function evaluateFormIIIReadiness(
  record: FormIIIGuestRecord,
  nowUtc = new Date(),
): FormIIIReadinessSummary {
  const nowMs = nowUtc.getTime();
  const rep = isGuestReportableForFormIII({
    nationalityCountryCode: record.nationalityCountryCode,
    isOciCardholder: record.isOciCardholder,
  });

  const missingRequiredFields: string[] = [];
  if (rep.reportable) {
    if (!record.passportNumber.trim())
      missingRequiredFields.push("passportNumber");
    if (!record.visaOrOciNumber.trim())
      missingRequiredFields.push("visaOrOciNumber");
    if (!record.indiaPhoneNumber.trim())
      missingRequiredFields.push("indiaPhoneNumber");
    if (!record.photoCaptured) missingRequiredFields.push("photoCaptured");
    if (!record.arrivedFromPlace.trim())
      missingRequiredFields.push("arrivedFromPlace");
    if (!record.nextDestinationPlace.trim())
      missingRequiredFields.push("nextDestinationPlace");
  }

  const arrivalClock = rep.reportable
    ? evaluate24HourClock(
        "arrival",
        record.arrivalAtIso,
        record.arrivalFiledAtIso,
        nowMs,
      )
    : null;

  const departureClock =
    rep.reportable && record.departureAtIso
      ? evaluate24HourClock(
          "departure",
          record.departureAtIso,
          record.departureFiledAtIso,
          nowMs,
        )
      : null;

  const checkoutSoftWarning =
    rep.reportable && !record.departureFiledAtIso
      ? "Soft check-out prompt: Log Form III departure date, time, and next destination on indianfrro.gov.in/formIII/ within 24 hours of check-out (Rule 17(6))."
      : null;

  const anchorMs = new Date(
    record.departureAtIso ?? record.arrivalAtIso,
  ).getTime();
  const retentionUntilIso = new Date(anchorMs + ONE_YEAR_MS).toISOString();

  const portalReadyPacket = {
    portalUrl: "https://indianfrro.gov.in/formIII/",
    notice:
      "Validate exact live FRRO Form III portal fields during property registration. One filing is required per individual foreign/OCI guest.",
    guestFullName: record.fullName,
    nationality: record.nationalityCountryCode.toUpperCase(),
    ociCardholder: record.isOciCardholder,
    passportNumber: record.passportNumber,
    passportIssueCountry:
      record.passportIssueCountry ??
      record.nationalityCountryCode.toUpperCase(),
    visaOrOciNumber: record.visaOrOciNumber,
    visaType:
      record.visaType ?? (record.isOciCardholder ? "OCI" : "Foreign Visa"),
    indiaPhoneNumber: record.indiaPhoneNumber,
    photoCaptured: record.photoCaptured,
    arrivedFrom: record.arrivedFromPlace,
    nextDestination: record.nextDestinationPlace,
    arrivalTimestampUtc: record.arrivalAtIso,
    arrivalFrroReference: record.arrivalFrroReference ?? null,
    departureTimestampUtc: record.departureAtIso ?? null,
    departureFrroReference: record.departureFrroReference ?? null,
    statutoryRetentionMinimumUntilUtc: retentionUntilIso,
  };

  return {
    reportable: rep.reportable,
    reportableReason: rep.reason,
    nepalBhutanAdvisory: rep.nepalBhutanAdvisory,
    missingRequiredFields,
    arrivalClock,
    departureClock,
    checkoutSoftWarning,
    retentionUntilIso,
    portalReadyPacket,
  };
}
