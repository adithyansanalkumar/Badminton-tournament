export interface Moment {
	at: number;
	/** False when only a day was given, so `at` is local midnight. */
	hasTime: boolean;
}

interface LocalParts {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute: number;
}

const DAY_MS = 86_400_000;
/** A date typed without a year counts as past if it was at most this long ago. */
const RECENT_PAST_MS = 60 * DAY_MS;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function localParts(at: number, tz: string): LocalParts {
	const parts = new Intl.DateTimeFormat("en-GB", {
		timeZone: tz,
		hourCycle: "h23",
		year: "numeric",
		month: "numeric",
		day: "numeric",
		hour: "numeric",
		minute: "numeric",
	}).formatToParts(at);
	const read = (type: string): number => Number(parts.find((part) => part.type === type)?.value);
	return {
		year: read("year"),
		month: read("month"),
		day: read("day"),
		hour: read("hour"),
		minute: read("minute"),
	};
}

export function zonedToUtc(
	year: number,
	month: number,
	day: number,
	hour: number,
	minute: number,
	tz: string,
): number {
	const wanted = Date.UTC(year, month - 1, day, hour, minute);
	let guess = wanted;
	// The second pass corrects a first guess that landed across a clock change.
	for (let pass = 0; pass < 2; pass++) {
		const shown = localParts(guess, tz);
		guess += wanted - Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute);
	}
	return guess;
}

export function parseMoment(text: string, now: number, tz: string): Moment | null {
	const match =
		/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?(?:\s+(?:à\s+|at\s+)?(\d{1,2})(?::(\d{2})|h(\d{2})?))?$/i.exec(
			text.trim(),
		);
	if (!match) {
		return null;
	}
	const day = Number(match[1]);
	const month = Number(match[2]);
	const hasTime = match[4] !== undefined;
	const hour = Number(match[4] ?? 0);
	const minute = Number(match[5] ?? match[6] ?? 0);
	if (hour > 23 || minute > 59) {
		return null;
	}

	const thisYear = localParts(now, tz).year;
	const years = match[3] ? [Number(match[3])] : [thisYear - 1, thisYear, thisYear + 1];
	for (const year of years) {
		const check = new Date(Date.UTC(year, month - 1, day));
		if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
			continue;
		}
		const at = zonedToUtc(year, month, day, hour, minute, tz);
		if (match[3] || at >= now - RECENT_PAST_MS) {
			return { at, hasTime };
		}
	}
	return null;
}

/** A local time on the local day of `at`, moved by `dayOffset` days. */
export function dayAt(
	at: number,
	dayOffset: number,
	hour: number,
	minute: number,
	tz: string,
): number {
	const { year, month, day } = localParts(at, tz);
	return zonedToUtc(year, month, day + dayOffset, hour, minute, tz);
}

function weekday(at: number, tz: string): number {
	const { year, month, day } = localParts(at, tz);
	return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** The first `day` (0 is Sunday) at the given local time that is after `after`. */
export function nextWeekly(
	day: number,
	hour: number,
	minute: number,
	after: number,
	tz: string,
): number {
	const offset = (day - weekday(after, tz) + 7) % 7;
	const candidate = dayAt(after, offset, hour, minute, tz);
	return candidate > after ? candidate : dayAt(after, offset + 7, hour, minute, tz);
}

export function formatMoment(moment: Moment, tz: string): string {
	const { year, month, day, hour, minute } = localParts(moment.at, tz);
	const date = `${WEEKDAYS[weekday(moment.at, tz)]} ${day} ${MONTHS[month - 1]} ${year}`;
	if (!moment.hasTime) {
		return date;
	}
	return `${date} at ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
