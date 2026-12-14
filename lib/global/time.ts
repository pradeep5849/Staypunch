// Full IANA timezone validation and DST-safe property-local calendar/business-date utilities.

let cachedZones: Set<string> | null = null;

function supportedTimeZones(): Set<string> {
  if (cachedZones) return cachedZones;
  const intlWithValues = Intl as unknown as {
    supportedValuesOf?: (key: string) => string[];
  };
  const zones = new Set<string>(
    intlWithValues.supportedValuesOf?.("timeZone") ?? [],
  );
  zones.add("UTC");
  zones.add("Etc/UTC");
  cachedZones = zones;
  return zones;
}

export function listIanaTimeZones(): string[] {
  return [...supportedTimeZones()].sort();
}

export function isValidIanaTimeZone(timeZone: string): boolean {
  const tz = timeZone.trim();
  if (!tz) return false;
  if (supportedTimeZones().has(tz)) return true;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export function assertValidIanaTimeZone(timeZone: string): string {
  const tz = timeZone.trim();
  if (!isValidIanaTimeZone(tz)) {
    throw new Error(`Invalid IANA timezone: ${timeZone}`);
  }
  return tz;
}

export type LocalDateTimeParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  isoDate: string;
  wallTime: string;
};

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const WALL_TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

export function assertIsoDate(isoDate: string): {
  year: number;
  month: number;
  day: number;
} {
  const m = ISO_DATE_RE.exec(isoDate.trim());
  if (!m) throw new Error(`Invalid ISO calendar date: ${isoDate}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Non-existent calendar date: ${isoDate}`);
  }
  return { year, month, day };
}

export function assertWallTime(wallTime: string): {
  hour: number;
  minute: number;
  second: number;
  normalized: string;
} {
  const m = WALL_TIME_RE.exec(wallTime.trim());
  if (!m) throw new Error(`Invalid wall time: ${wallTime}`);
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  const second = Number(m[3] ?? "0");
  if (hour > 23 || minute > 59 || second > 59) {
    throw new Error(`Out-of-range wall time: ${wallTime}`);
  }
  return {
    hour,
    minute,
    second,
    normalized: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`,
  };
}

export function utcToPropertyLocalParts(
  utcInstant: Date,
  timeZone: string,
): LocalDateTimeParts {
  const tz = assertValidIanaTimeZone(timeZone);
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const map: Record<string, string> = {};
  for (const part of fmt.formatToParts(utcInstant)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const second = Number(map.second);
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    isoDate: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    wallTime: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`,
  };
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = utcToPropertyLocalParts(new Date(utcMs), timeZone);
  const localAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return localAsUtc - utcMs;
}

export type LocalToUtcResolution = {
  utc: Date;
  adjustedForGap: boolean;
  ambiguous: boolean;
};

/**
 * Converts a property-local wall date + time into a UTC Date using DST-safe IANA rules.
 * - Normal time: exact instant.
 * - Fall-back ambiguous time (e.g., 01:30 occurring twice): selects earlier or later offset per strategy and sets ambiguous=true.
 * - Spring-forward gap (non-existent wall time, e.g., 02:30 skipped): advances to the first valid instant after the transition and sets adjustedForGap=true.
 */
export function propertyLocalToUtc(
  isoDate: string,
  wallTime: string,
  timeZone: string,
  strategy: "earliest" | "latest" = "earliest",
): LocalToUtcResolution {
  const tz = assertValidIanaTimeZone(timeZone);
  const { year, month, day } = assertIsoDate(isoDate);
  const { hour, minute, second } = assertWallTime(wallTime);
  const targetLocalAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);

  // Sample offsets around the target wall time (-24h and +24h) to discover both sides of any DST transition.
  const offsets = new Set<number>([
    getTimeZoneOffsetMs(targetLocalAsUtc - 18 * 3600_000, tz),
    getTimeZoneOffsetMs(targetLocalAsUtc, tz),
    getTimeZoneOffsetMs(targetLocalAsUtc + 18 * 3600_000, tz),
  ]);

  const exactCandidates: number[] = [];
  for (const offset of offsets) {
    const candidateUtc = targetLocalAsUtc - offset;
    const roundTrip = utcToPropertyLocalParts(new Date(candidateUtc), tz);
    if (
      roundTrip.year === year &&
      roundTrip.month === month &&
      roundTrip.day === day &&
      roundTrip.hour === hour &&
      roundTrip.minute === minute &&
      roundTrip.second === second
    ) {
      exactCandidates.push(candidateUtc);
    }
  }

  exactCandidates.sort((a, b) => a - b);
  const uniqueExact = exactCandidates.filter(
    (v, i, arr) => i === 0 || v !== arr[i - 1],
  );

  if (uniqueExact.length === 1) {
    return {
      utc: new Date(uniqueExact[0]),
      adjustedForGap: false,
      ambiguous: false,
    };
  }
  if (uniqueExact.length > 1) {
    return {
      utc: new Date(
        strategy === "latest"
          ? uniqueExact[uniqueExact.length - 1]
          : uniqueExact[0],
      ),
      adjustedForGap: false,
      ambiguous: true,
    };
  }

  // Non-existent wall time (spring-forward DST gap): find the exact instant after transition.
  const earlierOffset = getTimeZoneOffsetMs(
    targetLocalAsUtc - 6 * 3600_000,
    tz,
  );
  const gapUtc = targetLocalAsUtc - earlierOffset;
  return {
    utc: new Date(gapUtc),
    adjustedForGap: true,
    ambiguous: false,
  };
}

export function addCalendarDays(isoDate: string, days: number): string {
  const { year, month, day } = assertIsoDate(isoDate);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return `${String(dt.getUTCFullYear()).padStart(4, "0")}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function calendarDaysBetween(
  startIsoDate: string,
  endIsoDate: string,
): number {
  const a = assertIsoDate(startIsoDate);
  const b = assertIsoDate(endIsoDate);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / 86_400_000);
}

/**
 * Enumerates stay nights [checkInDate, checkOutDate) in pure calendar-date arithmetic (zero UTC drift).
 */
export function enumerateStayDates(
  checkInDate: string,
  checkOutDate: string,
): string[] {
  const nights = calendarDaysBetween(checkInDate, checkOutDate);
  if (nights <= 0) {
    throw new Error("checkOutDate must be strictly after checkInDate");
  }
  if (nights > 366) {
    throw new Error(
      "Stay length exceeds maximum single-operation bound (366 nights)",
    );
  }
  const dates: string[] = [];
  for (let i = 0; i < nights; i++) {
    dates.push(addCalendarDays(checkInDate, i));
  }
  return dates;
}

/**
 * Computes the property-local operational business date for a UTC instant given the night-audit cutoff time.
 * If local wall time is strictly before nightAuditCutoffTime, the instant belongs to the previous business day.
 */
export function computeBusinessDate(
  utcInstant: Date,
  timeZone: string,
  nightAuditCutoffTime = "04:00:00",
): string {
  const local = utcToPropertyLocalParts(utcInstant, timeZone);
  const cutoff = assertWallTime(nightAuditCutoffTime).normalized;
  if (local.wallTime < cutoff) {
    return addCalendarDays(local.isoDate, -1);
  }
  return local.isoDate;
}

export function advanceBookingDays(
  nowUtc: Date,
  checkInDate: string,
  timeZone: string,
): number {
  const todayLocal = utcToPropertyLocalParts(nowUtc, timeZone).isoDate;
  return calendarDaysBetween(todayLocal, checkInDate);
}
