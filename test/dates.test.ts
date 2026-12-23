import { describe, expect, it } from "vite-plus/test";
import { dayAt, formatMoment, nextWeekly, parseMoment, zonedToUtc } from "../src/dates.ts";

const tz = "Europe/Paris";
const utc = (iso: string): number => Date.parse(iso);
const now = utc("2026-12-23T12:00:00Z");

describe("zonedToUtc", () => {
	it("uses winter time in January", () => {
		expect(zonedToUtc(2027, 1, 10, 19, 0, tz)).toBe(utc("2027-01-10T18:00:00Z"));
	});
	it("uses summer time in July", () => {
		expect(zonedToUtc(2027, 7, 10, 19, 0, tz)).toBe(utc("2027-07-10T17:00:00Z"));
	});
	it("is right in the hours after the spring clock change", () => {
		expect(zonedToUtc(2027, 3, 28, 8, 0, tz)).toBe(utc("2027-03-28T06:00:00Z"));
	});
});

describe("parseMoment", () => {
	it("reads day/month with a time and rolls into next year", () => {
		expect(parseMoment("10/01 19:00", now, tz)).toEqual({
			at: utc("2027-01-10T18:00:00Z"),
			hasTime: true,
		});
	});
	it("reads French-style hours", () => {
		expect(parseMoment("10/01 19h30", now, tz)?.at).toBe(utc("2027-01-10T18:30:00Z"));
		expect(parseMoment("10/01 à 19h", now, tz)?.at).toBe(utc("2027-01-10T18:00:00Z"));
	});
	it("marks a day without a time", () => {
		expect(parseMoment("10/01/2027", now, tz)).toEqual({
			at: utc("2027-01-09T23:00:00Z"),
			hasTime: false,
		});
	});
	it("treats a recently passed day as past, not as next year", () => {
		expect(parseMoment("20/12", now, tz)?.at).toBe(utc("2026-12-19T23:00:00Z"));
	});
	it("treats a recently passed December day as past when it is January", () => {
		expect(parseMoment("20/12", utc("2027-01-05T12:00:00Z"), tz)?.at).toBe(
			utc("2026-12-19T23:00:00Z"),
		);
	});
	it("finds the next leap day", () => {
		expect(parseMoment("29/02/2028", now, tz)?.at).toBe(utc("2028-02-28T23:00:00Z"));
	});
	it.each(["31/02/2027", "10/13", "10/01 25:00", "soon", "", "10/01 19:60"])(
		"rejects %j",
		(text) => {
			expect(parseMoment(text, now, tz)).toBeNull();
		},
	);
});

describe("dayAt", () => {
	it("finds 18:00 local on the day before", () => {
		expect(dayAt(utc("2027-01-10T18:00:00Z"), -1, 18, 0, tz)).toBe(utc("2027-01-09T17:00:00Z"));
	});
	it("uses the local day, not the UTC day", () => {
		expect(dayAt(utc("2027-01-09T23:00:00Z"), 0, 8, 0, tz)).toBe(utc("2027-01-10T07:00:00Z"));
	});
});

describe("nextWeekly", () => {
	it("finds the coming Sunday at 18:00", () => {
		expect(nextWeekly(0, 18, 0, now, tz)).toBe(utc("2026-12-27T17:00:00Z"));
	});
	it("moves a full week on when it is exactly that time", () => {
		expect(nextWeekly(0, 18, 0, utc("2026-12-27T17:00:00Z"), tz)).toBe(utc("2027-01-03T17:00:00Z"));
	});
	it("keeps the local time across the clock change", () => {
		expect(nextWeekly(0, 18, 0, utc("2027-03-21T17:00:00Z"), tz)).toBe(utc("2027-03-28T16:00:00Z"));
	});
});

describe("formatMoment", () => {
	it("shows the local day and time", () => {
		expect(formatMoment({ at: utc("2027-01-10T18:00:00Z"), hasTime: true }, tz)).toBe(
			"Sun 10 Jan 2027 at 19:00",
		);
	});
	it("leaves out the time when none was given", () => {
		expect(formatMoment({ at: utc("2027-01-09T23:00:00Z"), hasTime: false }, tz)).toBe(
			"Sun 10 Jan 2027",
		);
	});
});
