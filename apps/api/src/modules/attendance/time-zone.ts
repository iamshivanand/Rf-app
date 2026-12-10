/**
 * Time-zone helpers for attendance automation.
 *
 * Auto punch-out is configured as a wall-clock time ("18:30") in an IANA zone
 * such as Asia/Kolkata, but attendance is stored in UTC. These helpers do the
 * conversion without adding a date library: they use `Intl` to read the zone's
 * offset for a given instant, then correct for DST.
 */

/** True when the runtime accepts this IANA zone name. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const partsFormatter = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = partsFormatter.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partsFormatter.set(timeZone, formatter);
  }
  return formatter;
}

/** Wall-clock parts of an instant in the given zone. */
export function zonedParts(instant: Date, timeZone: string): ZonedParts {
  const parts = formatterFor(timeZone).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** Offset of the zone at the given instant, in milliseconds (local − UTC). */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  // Drop sub-second drift so the offset stays a whole number of seconds.
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Calendar date (YYYY-MM-DD) of an instant in the given zone. */
export function zonedDateString(instant: Date, timeZone: string): string {
  const parts = zonedParts(instant, timeZone);
  return `${parts.year.toString().padStart(4, "0")}-${parts.month
    .toString()
    .padStart(2, "0")}-${parts.day.toString().padStart(2, "0")}`;
}

/**
 * The UTC instant at which `time` (HH:MM) occurs on `date` (YYYY-MM-DD) in
 * `timeZone`.
 *
 * Uses the standard two-pass offset correction so a DST transition on the same
 * day is handled: the first guess may fall on the wrong side of the change, the
 * second re-reads the offset at the corrected instant.
 */
export function zonedTimeToUtc(date: string, time: string, timeZone: string): Date {
  const [yearStr = "1970", monthStr = "1", dayStr = "1"] = date.split("-");
  const [hourStr = "0", minuteStr = "0"] = time.split(":");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const hour = Number(hourStr);
  const minute = Number(minuteStr);

  const guess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let instant = guess - zoneOffsetMs(new Date(guess), timeZone);

  // Re-read the offset at the candidate instant and correct once more.
  instant = guess - zoneOffsetMs(new Date(instant), timeZone);
  return new Date(instant);
}

/** Parse "HH:MM" into minutes since midnight. */
export function parseClock(time: string): number {
  const [hourStr = "0", minuteStr = "0"] = time.split(":");
  return Number(hourStr) * 60 + Number(minuteStr);
}

/**
 * The next occurring UTC instant for this daily wall-clock time, given "now".
 * Returns today's instant when it is still ahead, otherwise tomorrow's.
 */
export function nextZonedOccurrence(
  now: Date,
  time: string,
  timeZone: string,
): { date: string; instant: Date } {
  const today = zonedDateString(now, timeZone);
  const todayAt = zonedTimeToUtc(today, time, timeZone);
  if (todayAt.getTime() > now.getTime()) {
    return { date: today, instant: todayAt };
  }

  // Advance one calendar day in the zone, then convert. 24 h is not exactly one
  // local day across DST, but we only need the *date* label here.
  const [yearStr = "1970", monthStr = "1", dayStr = "1"] = today.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const nextDate = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
  return { date: nextDate, instant: zonedTimeToUtc(nextDate, time, timeZone) };
}
