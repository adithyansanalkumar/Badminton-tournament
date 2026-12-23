import { beforeEach, describe, expect, it } from "vite-plus/test";
import { dueReminders, handleButton, handleText, markSent, newState } from "../src/bot.ts";
import type { State } from "../src/bot.ts";

const utc = (iso: string): number => Date.parse(iso);
const now = utc("2026-12-23T12:00:00Z");
const link = "https://badnet.fr/tournoi/public?eventid=1";

let state: State;
beforeEach(() => {
	state = newState("Europe/Paris", now);
	handleText(state, "/nudge off", now);
});

const say = (text: string, at = now): string =>
	handleText(state, text, at)
		.map((message) => message.text)
		.join("\n");
const add = (opens: string, closes = "skip", at = now): string => {
	say("/add", at);
	say("Lyon Open", at);
	say(opens, at);
	say(closes, at);
	return say(link, at);
};
const due = (iso: string): Array<string> =>
	dueReminders(state, utc(iso)).map((reminder) => reminder.message.text);
const deliver = (iso: string): Array<string> => {
	const reminders = dueReminders(state, utc(iso));
	for (const reminder of reminders) {
		markSent(state, reminder.key, utc(iso));
	}
	return reminders.map((reminder) => reminder.message.text);
};

describe("adding a tournament", () => {
	it("asks for each detail in turn", () => {
		expect(say("/add")).toMatch(/called/);
		expect(say("Lyon Open")).toMatch(/open/);
		expect(say("10/01 19:00")).toMatch(/close/);
		expect(say("20/02")).toMatch(/link/);
		expect(say(link)).toMatch(/Saved: Lyon Open/);
		expect(state.tournaments).toHaveLength(1);
		expect(state.draft).toBeNull();
	});
	it("takes the name along with the command", () => {
		expect(say("/add Lyon Open")).toMatch(/open/);
	});
	it("lists the reminders it will send", () => {
		const summary = add("10/01 19:00", "20/02");
		expect(summary).toContain("Sat 9 Jan 2027 at 18:00");
		expect(summary).toContain("Sun 10 Jan 2027 at 18:50");
		expect(summary).toContain("Thu 18 Feb 2027 at 18:00");
	});
	it("says so when there is nothing to remind about", () => {
		expect(add("open")).toMatch(/no reminders/i);
	});
	it("asks again when it cannot read a date", () => {
		say("/add Lyon Open");
		expect(say("soon")).toMatch(/couldn't read/);
		expect(state.draft?.step).toBe("opens");
	});
	it("does not take any sentence ending in open as already open", () => {
		say("/add Lyon Open");
		expect(say("not yet open")).toMatch(/couldn't read/);
	});
	it("rejects a closing date before the opening", () => {
		say("/add Lyon Open");
		say("10/01 19:00");
		expect(say("05/01")).toMatch(/before/);
		expect(state.draft?.step).toBe("closes");
	});
	it("rejects a closing date that has passed", () => {
		say("/add Lyon Open");
		say("open");
		expect(say("20/12")).toMatch(/already passed/);
	});
	it("accepts closing today", () => {
		say("/add Lyon Open");
		say("open");
		expect(say("23/12")).toMatch(/link/);
	});
	it.each([
		"http://evil.example/badnet.fr",
		"https://badnet.fr.evil.example/",
		"javascript:alert(1)",
		"hello",
	])("rejects the link %s", (url) => {
		say("/add Lyon Open");
		say("open");
		say("skip");
		expect(say(url)).toMatch(/BadNet link/);
		expect(state.tournaments).toHaveLength(0);
	});
	it("can be cancelled", () => {
		say("/add Lyon Open");
		expect(say("/cancel")).toMatch(/Cancelled/);
		expect(state.draft).toBeNull();
	});
	it("drops the half-finished one when another command arrives", () => {
		say("/add Lyon Open");
		say("/list");
		expect(state.draft).toBeNull();
	});
	it("refuses a name too long for a message", () => {
		expect(say(`/add ${"x".repeat(101)}`)).toMatch(/100/);
		expect(state.draft?.step).toBe("name");
	});
});

describe("opening reminders", () => {
	it("reminds the evening before, then ten minutes before", () => {
		add("10/01 19:00");
		expect(deliver("2027-01-09T16:59:00Z")).toEqual([]);
		expect(deliver("2027-01-09T17:00:00Z")[0]).toMatch(/open tomorrow/i);
		expect(deliver("2027-01-09T17:01:00Z")).toEqual([]);
		expect(deliver("2027-01-10T17:50:00Z")[0]).toMatch(/open at 19:00/i);
		expect(deliver("2027-01-10T17:51:00Z")).toEqual([]);
	});
	it("reminds at 08:00 when only the day is known", () => {
		add("10/01");
		deliver("2027-01-09T17:00:00Z");
		expect(due("2027-01-10T06:59:00Z")).toEqual([]);
		expect(due("2027-01-10T07:00:00Z")[0]).toMatch(/open today/i);
	});
	it("still reminds when added less than ten minutes before opening", () => {
		add("23/12 13:05");
		expect(due("2026-12-23T12:00:00Z")).toHaveLength(1);
	});
	it("sends only the latest opening reminder after an outage", () => {
		add("10/01 19:00");
		const texts = due("2027-01-10T18:30:00Z");
		expect(texts).toHaveLength(1);
		expect(texts[0]).toMatch(/opened at 19:00/i);
	});
	it("offers the link and both answers", () => {
		add("10/01 19:00");
		const [reminder] = dueReminders(state, utc("2027-01-10T17:50:00Z"));
		expect(reminder?.message.buttons?.flat()).toEqual([
			{ text: "Open on BadNet", url: link },
			{ text: "I've entered", data: "entered:1" },
			{ text: "Not this one", data: "dismiss:1" },
		]);
	});
	it("says tomorrow only if it is still the day before", () => {
		add("10/01 19:00");
		expect(due("2027-01-10T08:00:00Z")[0]).not.toMatch(/tomorrow/i);
	});
});

describe("closing reminder", () => {
	it("comes 48 hours before a timed closing", () => {
		add("open", "20/02 20:00");
		expect(due("2027-02-18T18:59:00Z")).toEqual([]);
		expect(due("2027-02-18T19:00:00Z")[0]).toMatch(/close Sat 20 Feb 2027 at 20:00/i);
	});
	it("comes three hours before when added inside the last 48 hours", () => {
		add("open", "24/12 20:00");
		expect(due("2026-12-23T12:01:00Z")).toEqual([]);
		expect(due("2026-12-24T16:00:00Z")).toHaveLength(1);
	});
	it("comes at 18:00 on the closing day when only that day is left", () => {
		add("open", "24/12");
		expect(due("2026-12-24T16:59:00Z")).toEqual([]);
		expect(due("2026-12-24T17:00:00Z")).toHaveLength(1);
	});
	it("is not sent after entries have closed", () => {
		add("open", "20/02 20:00");
		expect(due("2027-02-20T19:00:00Z")).toEqual([]);
	});
	it("does not arrive before entries open", () => {
		add("10/01 19:00", "11/01 19:00");
		deliver("2027-01-09T18:30:00Z");
		expect(due("2027-01-09T19:00:00Z")).toEqual([]);
		deliver("2027-01-10T17:50:00Z");
		expect(due("2027-01-11T15:00:00Z")[0]).toMatch(/close/i);
	});
});

describe("answers", () => {
	it.each(["entered:1", "dismiss:1"])("stops reminders after %s", (data) => {
		add("10/01 19:00", "20/02");
		expect(handleButton(state, data, now)[0]?.text).toContain("Lyon Open");
		expect(due("2027-01-10T17:50:00Z")).toEqual([]);
	});
	it("can be undone", () => {
		add("10/01 19:00");
		const [reply] = handleButton(state, "dismiss:1", now);
		expect(reply?.buttons?.flat()).toContainEqual({ text: "Undo", data: "undo:1" });
		handleButton(state, "undo:1", now);
		expect(due("2027-01-10T17:50:00Z")).toHaveLength(1);
	});
	it("explains when the tournament is gone", () => {
		expect(handleButton(state, "entered:99", now)[0]?.text).toMatch(/no longer/);
	});
});

describe("weekly nudge", () => {
	it("is on by default for Sunday at 18:00", () => {
		state = newState("Europe/Paris", now);
		expect(due("2026-12-27T16:59:00Z")).toEqual([]);
		expect(due("2026-12-27T17:00:00Z")[0]).toContain("Prochainement ouvert");
	});
	it("comes once a week", () => {
		state = newState("Europe/Paris", now);
		deliver("2026-12-27T17:00:00Z");
		expect(due("2026-12-27T17:01:00Z")).toEqual([]);
		expect(due("2027-01-03T17:00:00Z")).toHaveLength(1);
	});
	it("can be moved", () => {
		expect(say("/nudge saturday 10:00")).toContain("Sat 26 Dec 2026 at 10:00");
		expect(due("2026-12-26T09:00:00Z")).toHaveLength(1);
	});
	it("can be turned off", () => {
		expect(say("/nudge off")).toMatch(/off/);
		expect(due("2027-06-01T00:00:00Z")).toEqual([]);
	});
	it("explains itself when it cannot read the setting", () => {
		expect(say("/nudge whenever")).toContain("/nudge sunday 18:00");
	});
});

describe("listing", () => {
	it("says when the list is empty", () => {
		expect(say("/list")).toMatch(/nothing/i);
	});
	it("shows each tournament with its dates and next reminder", () => {
		add("10/01 19:00", "20/02");
		const list = say("/list");
		expect(list).toContain("Lyon Open");
		expect(list).toContain("Opens Sun 10 Jan 2027 at 19:00");
		expect(list).toContain("Closes Sat 20 Feb 2027");
		expect(list).toContain("Next reminder: Sat 9 Jan 2027 at 18:00");
	});
	it("leaves out dismissed tournaments", () => {
		add("10/01 19:00");
		handleButton(state, "dismiss:1", now);
		expect(say("/list")).toMatch(/nothing/i);
	});
	it("marks entered ones", () => {
		add("10/01 19:00");
		handleButton(state, "entered:1", now);
		expect(say("/list")).toMatch(/entered/i);
	});
	it("drops tournaments once entries have closed", () => {
		add("open", "20/02");
		expect(say("/list", utc("2027-02-20T12:00:00Z"))).toContain("Lyon Open");
		expect(say("/list", utc("2027-02-21T12:00:00Z"))).toMatch(/nothing/i);
	});
});

describe("other messages", () => {
	it.each(["/start", "/help", "hello", "/unknown"])("answers %s with the commands", (text) => {
		expect(say(text)).toContain("/add");
	});
	it("understands commands addressed to the bot", () => {
		expect(say("/list@my_bot")).toMatch(/nothing/i);
	});
});
