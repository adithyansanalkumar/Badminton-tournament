import { dayAt, formatMoment, nextWeekly, parseMoment } from "./dates.ts";
import type { Moment } from "./dates.ts";

export type Button = { text: string; data: string } | { text: string; url: string };
export interface Message {
	text: string;
	buttons?: Array<Array<Button>>;
}
export interface Tournament {
	id: number;
	name: string;
	addedAt: number;
	/** Null when entries were already open when it was added. */
	opens: Moment | null;
	closes: Moment | null;
	url: string | null;
	status: "active" | "entered" | "dismissed";
	sent: Array<string>;
}
export interface Draft {
	step: "name" | "opens" | "closes" | "url";
	name?: string;
	opens?: Moment | null;
	closes?: Moment | null;
}
export interface State {
	tz: string;
	nextId: number;
	tournaments: Array<Tournament>;
	draft: Draft | null;
	nudge: { day: number; hour: number; minute: number } | null;
	nextNudgeAt: number | null;
}
export interface Reminder {
	key: string;
	message: Message;
}
interface PlannedReminder {
	kind: string;
	at: number;
	/** Past this moment the reminder is no longer worth sending. */
	until: number;
	text: (now: number) => string;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** How long to keep a tournament whose closing date is unknown. */
const KEEP_WITHOUT_CLOSING_MS = 120 * DAY_MS;
const MAX_NAME_LENGTH = 100;
const BADNET_HOME = "https://badnet.fr/";
const BADNET_HOSTS = ["badnet.fr", "badnet.org"];
const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const HELP = `I remind you when tournament entries open and close.

/add – add a tournament
/list – see your tournaments
/nudge sunday 18:00 – when to remind you to check BadNet (or /nudge off)
/cancel – stop adding a tournament`;
const ASK_NAME = "What's the tournament called?";
const ASK_OPENS =
	"When do entries open? For example 10/01 19:00, or just 10/01. If they're already open, send: open";
const ASK_CLOSES = "When do entries close? For example 20/02. If you don't know, send: skip";
const ASK_URL = "Paste the tournament's BadNet link, or send: skip";
const DATE_UNREADABLE = "I couldn't read that date. ";

export function newState(tz: string, now: number): State {
	const nudge = { day: 0, hour: 18, minute: 0 };
	return {
		tz,
		nextId: 1,
		tournaments: [],
		draft: null,
		nudge,
		nextNudgeAt: nextWeekly(nudge.day, nudge.hour, nudge.minute, now, tz),
	};
}

/** The last instant of a closing date; a day without a time runs to midnight. */
function closingEnd(closes: Moment, tz: string): number {
	return closes.hasTime ? closes.at : dayAt(closes.at, 1, 0, 0, tz);
}

function timeOf(moment: Moment, tz: string): string {
	return formatMoment(moment, tz).split(" at ")[1] ?? "";
}

function planOpening(tournament: Tournament, opens: Moment, tz: string): Array<PlannedReminder> {
	const { name, addedAt } = tournament;
	const at = opens.hasTime ? opens.at - 10 * MINUTE_MS : dayAt(opens.at, 0, 8, 0, tz);
	const clock = opens.hasTime ? ` at ${timeOf(opens, tz)}` : "";
	const plans: Array<PlannedReminder> = [];

	const eve = dayAt(opens.at, -1, 18, 0, tz);
	if (eve >= addedAt) {
		plans.push({
			kind: "eve",
			at: eve,
			until: at,
			text: (now) =>
				`${name}: entries open ${now < dayAt(opens.at, 0, 0, 0, tz) ? "tomorrow" : "today"}${clock}. Good time to agree on a partner.`,
		});
	}
	const addedInTime = opens.hasTime ? opens.at > addedAt : at >= addedAt;
	if (addedInTime) {
		const closed = tournament.closes ? closingEnd(tournament.closes, tz) : Infinity;
		plans.push({
			kind: "open",
			at: Math.max(at, addedAt),
			until: Math.min(opens.at + DAY_MS, closed),
			text: (now) => {
				if (!opens.hasTime) {
					return `${name}: entries open today.`;
				}
				return `${name}: entries ${now < opens.at ? "open" : "opened"}${clock}.`;
			},
		});
	}
	return plans;
}

function planClosing(tournament: Tournament, closes: Moment, tz: string): Array<PlannedReminder> {
	const candidates = closes.hasTime
		? [closes.at - 48 * HOUR_MS, closes.at - 3 * HOUR_MS]
		: [dayAt(closes.at, -2, 18, 0, tz), dayAt(closes.at, 0, 18, 0, tz)];
	const earliest = Math.max(tournament.addedAt, tournament.opens?.at ?? 0);
	const at = candidates.find((candidate) => candidate >= earliest);
	if (at === undefined) {
		return [];
	}
	return [
		{
			kind: "close",
			at,
			until: closingEnd(closes, tz),
			text: () =>
				`${tournament.name}: entries close ${formatMoment(closes, tz)}. Have you entered?`,
		},
	];
}

function unsentReminders(tournament: Tournament, tz: string): Array<PlannedReminder> {
	if (tournament.status !== "active") {
		return [];
	}
	return [
		...(tournament.opens ? planOpening(tournament, tournament.opens, tz) : []),
		...(tournament.closes ? planClosing(tournament, tournament.closes, tz) : []),
	].filter((plan) => !tournament.sent.includes(plan.kind));
}

function upcomingTimes(tournament: Tournament, now: number, tz: string): Array<string> {
	return unsentReminders(tournament, tz)
		.filter((plan) => plan.until > now)
		.map((plan) => formatMoment({ at: Math.max(plan.at, now), hasTime: true }, tz));
}

function linkButton(url: string | null): Button {
	return { text: "Open on BadNet", url: url ?? BADNET_HOME };
}

function answerButtons({ id }: Tournament): Array<Button> {
	return [
		{ text: "I've entered", data: `entered:${id}` },
		{ text: "Not this one", data: `dismiss:${id}` },
	];
}

export function dueReminders(state: State, now: number): Array<Reminder> {
	const reminders: Array<Reminder> = [];
	for (const tournament of state.tournaments) {
		for (const plan of unsentReminders(tournament, state.tz)) {
			if (plan.at > now || plan.until <= now) {
				continue;
			}
			reminders.push({
				key: `${tournament.id}:${plan.kind}`,
				message: {
					text: plan.text(now),
					buttons: [[linkButton(tournament.url)], answerButtons(tournament)],
				},
			});
		}
	}
	if (state.nextNudgeAt !== null && state.nextNudgeAt <= now) {
		reminders.push({
			key: "nudge",
			message: {
				text: `Time for your weekly BadNet check. Set your town, "Double" and "Prochainement ouvert" (opening soon), then /add anything you like.`,
				buttons: [[linkButton(null)]],
			},
		});
	}
	return reminders;
}

export function markSent(state: State, key: string, now: number): void {
	if (key === "nudge") {
		scheduleNudge(state, now);
		return;
	}
	const [id, kind] = key.split(":");
	const tournament = state.tournaments.find((candidate) => candidate.id === Number(id));
	if (tournament && kind) {
		tournament.sent.push(kind);
	}
}

function scheduleNudge(state: State, now: number): void {
	const { nudge, tz } = state;
	state.nextNudgeAt = nudge && nextWeekly(nudge.day, nudge.hour, nudge.minute, now, tz);
}

export function handleButton(state: State, data: string, _now: number): Array<Message> {
	const [action, id] = data.split(":");
	const tournament = state.tournaments.find((candidate) => candidate.id === Number(id));
	if (!tournament) {
		return [{ text: "That tournament is no longer on your list." }];
	}
	const undo: Array<Array<Button>> = [[{ text: "Undo", data: `undo:${tournament.id}` }]];
	switch (action) {
		case "entered":
			tournament.status = "entered";
			return [
				{ text: `Great, you're in ${tournament.name}. No more reminders for it.`, buttons: undo },
			];
		case "dismiss":
			tournament.status = "dismissed";
			return [{ text: `OK, no more reminders for ${tournament.name}.`, buttons: undo }];
		case "undo":
			tournament.status = "active";
			return [{ text: `Reminders for ${tournament.name} are back on.` }];
		default:
			return [];
	}
}

function prune(state: State, now: number): void {
	state.tournaments = state.tournaments.filter((tournament) => {
		const { closes, opens, addedAt } = tournament;
		return (
			now <
			(closes ? closingEnd(closes, state.tz) : (opens?.at ?? addedAt) + KEEP_WITHOUT_CLOSING_MS)
		);
	});
}

/** Applies what the player typed. Changes `state`; returns the replies. */
export function handleText(state: State, text: string, now: number): Array<Message> {
	prune(state, now);
	const trimmed = text.trim();
	if (!trimmed.startsWith("/")) {
		return state.draft
			? [{ text: continueDraft(state, state.draft, trimmed, now) }]
			: [{ text: HELP }];
	}

	const [command = "", ...rest] = trimmed.split(/\s+/);
	const args = rest.join(" ");
	const hadDraft = state.draft !== null;
	state.draft = null;
	switch (command.split("@")[0]?.toLowerCase()) {
		case "/add": {
			const draft: Draft = { step: "name" };
			state.draft = draft;
			return [{ text: args ? continueDraft(state, draft, args, now) : ASK_NAME }];
		}
		case "/cancel":
			return [{ text: hadDraft ? "Cancelled." : "There's nothing to cancel." }];
		case "/list":
			return listTournaments(state, now);
		case "/nudge":
			return [{ text: setNudge(state, args, now) }];
		default:
			return [{ text: HELP }];
	}
}

function continueDraft(state: State, draft: Draft, text: string, now: number): string {
	const { tz } = state;
	const skipped = /^skip$/i.test(text);
	switch (draft.step) {
		case "name":
			if (!text) {
				return ASK_NAME;
			}
			if (text.length > MAX_NAME_LENGTH) {
				return `Please keep the name under ${MAX_NAME_LENGTH} characters.`;
			}
			draft.name = text;
			draft.step = "opens";
			return ASK_OPENS;
		case "opens": {
			const alreadyOpen = /^(already )?open$/i.test(text);
			const opens = alreadyOpen ? null : parseMoment(text, now, tz);
			if (!opens && !alreadyOpen) {
				return DATE_UNREADABLE + ASK_OPENS;
			}
			draft.opens = opens;
			draft.step = "closes";
			return ASK_CLOSES;
		}
		case "closes": {
			const closes = skipped ? null : parseMoment(text, now, tz);
			if (!closes && !skipped) {
				return DATE_UNREADABLE + ASK_CLOSES;
			}
			if (closes && closingEnd(closes, tz) <= now) {
				return `That date has already passed. ${ASK_CLOSES}`;
			}
			if (closes && draft.opens && closingEnd(closes, tz) <= draft.opens.at) {
				return `That's before entries open. ${ASK_CLOSES}`;
			}
			draft.closes = closes;
			draft.step = "url";
			return ASK_URL;
		}
		case "url": {
			const url = skipped ? null : badnetUrl(text);
			if (!url && !skipped) {
				return `That isn't a BadNet link. ${ASK_URL}`;
			}
			return saveDraft(state, draft, url, now);
		}
	}
}

function badnetUrl(text: string): string | null {
	const url = URL.parse(text);
	if (!url || !/^https?:$/.test(url.protocol)) {
		return null;
	}
	const isBadnet = BADNET_HOSTS.some(
		(host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
	);
	return isBadnet ? url.href : null;
}

function saveDraft(state: State, draft: Draft, url: string | null, now: number): string {
	const tournament: Tournament = {
		id: state.nextId++,
		name: draft.name ?? "Tournament",
		addedAt: now,
		opens: draft.opens ?? null,
		closes: draft.closes ?? null,
		url,
		status: "active",
		sent: [],
	};
	state.tournaments.push(tournament);
	state.draft = null;
	const times = upcomingTimes(tournament, now, state.tz);
	const reminders = times.length
		? `I'll remind you:\n${times.map((time) => `• ${time}`).join("\n")}`
		: "There are no reminders to send, because entries are open and I don't have a closing date ahead.";
	return `Saved: ${tournament.name}\n${reminders}`;
}

function listTournaments(state: State, now: number): Array<Message> {
	const shown = state.tournaments.filter((tournament) => tournament.status !== "dismissed");
	if (!shown.length) {
		return [{ text: "There's nothing on your list. Use /add to add a tournament." }];
	}
	return shown.map((tournament) => {
		const { opens, closes, status, name, url } = tournament;
		const lines = [name];
		if (opens) {
			lines.push(`${opens.at > now ? "Opens" : "Opened"} ${formatMoment(opens, state.tz)}`);
		}
		if (closes) {
			lines.push(`Closes ${formatMoment(closes, state.tz)}`);
		}
		if (status === "entered") {
			lines.push("You've entered.");
			return {
				text: lines.join("\n"),
				buttons: [[linkButton(url)], [{ text: "Undo", data: `undo:${tournament.id}` }]],
			};
		}
		lines.push(`Next reminder: ${upcomingTimes(tournament, now, state.tz)[0] ?? "none"}`);
		return { text: lines.join("\n"), buttons: [[linkButton(url)], answerButtons(tournament)] };
	});
}

function setNudge(state: State, args: string, now: number): string {
	if (/^off$/i.test(args)) {
		state.nudge = null;
		state.nextNudgeAt = null;
		return "The weekly nudge is off.";
	}
	const match = /^([a-z]+)\s+(\d{1,2}):(\d{2})$/i.exec(args);
	const day = DAY_NAMES.indexOf(match?.[1]?.toLowerCase() ?? "");
	const hour = Number(match?.[2]);
	const minute = Number(match?.[3]);
	if (!match || day < 0 || hour > 23 || minute > 59) {
		return "Send it like this: /nudge sunday 18:00, or /nudge off";
	}
	state.nudge = { day, hour, minute };
	scheduleNudge(state, now);
	return `I'll nudge you every week. Next: ${formatMoment({ at: state.nextNudgeAt ?? now, hasTime: true }, state.tz)}`;
}
