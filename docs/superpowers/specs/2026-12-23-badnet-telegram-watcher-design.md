# BadNet tournament watcher: design

Status: the reminder bot (last section) is built, at the player's request. The
watcher itself still depends on BadNet's permission.

## Intent and why

Tournaments fill up or close before the player hears about them, and checking
BadNet every day is a chore. The app watches BadNet, sends a Telegram message
when a suitable tournament opens, and prepares the entry when the player taps.

It is for one player, who mostly plays weekend doubles close to home with
different partners.

## Goals

- Tell the player about a matching tournament within minutes of it appearing open.
- Go from alert to prepared entry in a few taps, including choosing a partner.
- Need no daily checking, and work while the player's own devices are off.

## Non-goals

- Entering or paying without the player's confirmation.
- Supporting other players, or a dedicated phone app.
- Platforms other than BadNet.

## Anti-goals (failure even if it works)

- Noisy alerts that the player learns to ignore.
- Stopping silently, so the player believes nothing has opened.
- Putting the BadNet account at risk: ignoring the site's terms, hammering it,
  or getting around bot protection or CAPTCHAs.

## Decided by the player

- Final say on every entry (one-tap approval, not fully automatic).
- An always-on service with Telegram as the interface.
- Weekend doubles near home, with varying partners.

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| Always-on service + Telegram | Works with devices off; sign-up needs the BadNet login stored on the service | **Picked** |
| Browser extension | Login stays on the computer; only checks while it is on | Would still miss openings |
| Dedicated phone app | Nicest look; much more work and still needs the service | Too much for one user |

## What was checked on BadNet (23 December 2026)

**Blocker: permission is needed first.** Section 14 of the
[terms](https://badnet.fr/cgu) forbids extracting or reusing any part of the
site's content or databases without BadNet's authorisation. robots.txt does not
block general automated access, but that does not override the terms. Nothing
that reads BadNet automatically gets built or run until BadNet agrees in
writing (contact@badnet.org).

| Question | Finding |
|---|---|
| Automated reading allowed? | Not without authorisation (section 14) |
| Automated sign-up allowed? | Not named. Use must be "strictly personal" (9.5), and circumventing authentication is forbidden (11.3). Ask |
| Listings public? | Yes, no login needed |
| Fields in the list | Name, town, dates, age category, levels, days left to enter, and what looks like entries/places ("94/88") |
| Filters on the site | Town and radius, date, doubles/mixed, level, "open", "opening soon", "places available" |
| Login | Help pages describe two-factor authentication; whether it is always required is unknown |

Still unknown: whether fees and exact opening dates are shown on tournament
pages, how sign-up and partner choice work, whether an entry prepared by the
service can be paid for from the phone, and whether sign-up commits the player
before payment. Two-factor login may prevent stage 2; the service must not work
around it.

**If BadNet refuses or does not reply:** do not build the watcher. Fall back to
a bot the player feeds by hand: a weekly nudge to open BadNet's "opening soon"
filter, then reminders for the tournaments they add. This reads nothing from
BadNet, but needs a few minutes a week.

## Stages

**Stage 0: permission.** Get BadNet's answer, and settle the unknowns above by
hand without submitting an entry.

**Stage 1: alerts.** Watch, filter, alert, remind. No BadNet login unless
listings require one. Useful on its own.

**Stage 2: prepared entry.** Partner buttons and a filled-in entry. Gets a
short design update once stage 0 has shown the real sign-up steps.

## What the player sees

    🏸 Lyon Open: entries just opened
    Sat 14 March · 12 km away · €20
    Men's doubles, mixed

    [Open on BadNet]  [Not this one]

In stage 2, partner buttons appear: `[Sam] [Alex] [Noor] [Someone else]`.

- **Setup:** the bot asks for home town, distance, events, days, maximum fee
  and level. All can be changed later in the chat.
- **Blocked dates:** the player can block dates; no alerts for those.
- **Not this one:** no further messages about that tournament.
- **I've entered:** the player can mark a tournament entered, which stops its
  reminders and suppresses other alerts for that day.
- **Closing soon:** one reminder 48 hours before entries close if unanswered.
- **Nearly full:** one reminder, only if BadNet shows places left.
- **Status:** a command shows the last successful check and current filters.

### Stage 2 flow

1. The player taps a partner, or picks "Someone else" and gives a name.
2. The service prepares the entry and shows a summary: tournament, event,
   partner, fee.
3. The player confirms. Nothing that commits them happens before this.
4. The player pays on BadNet. The service never stores card details.
5. The bot gives the player a message to forward to the partner, since some
   tournaments date a pair's entry by the second payment.

If a partner name matches several people, the bot asks which one. If the
tournament fills or a step fails, it says so and links to the page. It never
reports an entry as complete unless BadNet shows it.

## Rules

- **Defaults:** 50 km, Saturday and Sunday, doubles and mixed, €25 maximum.
  A multi-day tournament matches if any doubles event falls on an allowed day.
- **Missing information:** if a field needed by a filter is absent, still alert
  and label it "not stated". Missing a tournament is worse than one extra alert.
- **First run:** send one summary of matching tournaments already open, rather
  than an alert for each.
- **Duplicates:** one opening alert per tournament, even after a restart.
- **Checking:** at the rate BadNet agrees to; propose every 10 minutes. Back off
  on errors.
- **Failure:** after an hour without a successful check, or if the page no longer
  makes sense, message the player. A page yielding zero tournaments counts as
  suspect, not as "nothing open". A separate check covers the service itself
  going down.

## Privacy and security

- The bot responds only to the player's own Telegram account.
- Credentials are encrypted at rest, kept out of the repository and logs, and
  never requested through Telegram chat.
- Partner shortlist entries hold only what BadNet needs to identify the person.

## Parts

- **BadNet reader:** turns BadNet pages into tournament records; the only part
  that knows the site's layout.
- **Matcher:** decides whether a tournament fits the filters. No network access.
- **Store:** tournaments seen, alerts sent, answers, settings.
- **Telegram bot:** messages, buttons and settings.
- **Scheduler:** runs checks, reminders and health warnings.
- **Entry preparer (stage 2):** performs the sign-up steps.

## Testing

Matcher and reminder rules get unit tests. The reader is tested against saved
BadNet pages, including empty and changed ones. Bot flows run against a fake
Telegram. Entry preparation is tested up to, never past, the committing step.

## Left to the builder

Language, libraries, storage, encryption method, distance lookup, message
wording and hosting. Prefer cheap hosting that one person can maintain; confirm
any recurring cost with the player first.

## Reminder bot (the fallback, built first)

The player chose to start with this rather than wait for BadNet's reply. It
never contacts BadNet; the player adds tournaments by hand.

- **Weekly nudge:** Sunday 18:00 by default, pointing to "Prochainement ouvert".
- **Adding:** `/add` asks for name, opening, closing and link. The last two can be
  skipped.
- **Opening reminders:** 18:00 the day before, and 10 minutes before (08:00 if
  only the day is known).
- **Closing reminder:** 48 hours before (18:00 two days before if only the day is
  known), or later that last day if added too late for that.
- **Answers:** "I've entered" and "Not this one" stop reminders; both can be undone.

Calls made by the builder: a Cloudflare Worker checked every minute, with its
state in one Durable Object so there is no database to set up; times in
Europe/Paris. Left out because the player picks each tournament by hand: filters,
blocked dates, same-day suppression, partner shortlist. If BadNet agrees, the
watcher can feed tournaments into the same list.
