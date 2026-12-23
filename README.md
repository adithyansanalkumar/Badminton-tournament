# Badminton tournament reminders

A private Telegram bot that reminds you when tournament entries open and close.
You add the tournaments; it never connects to BadNet.

## What it does

- Nudges you every Sunday at 18:00 to check BadNet's "Prochainement ouvert" filter.
- Reminds you at 18:00 the day before entries open, and again 10 minutes before.
- Reminds you 48 hours before entries close, unless you've said you've entered.

| Command | What it does |
|---|---|
| `/add` | Add a tournament. It asks for the name, opening, closing and link |
| `/list` | See your tournaments and the next reminder for each |
| `/nudge sunday 18:00` | Move the weekly nudge, or `/nudge off` |
| `/cancel` | Stop adding a tournament |

Dates are day first: `10/01 19:00`, `10/01 19h` or just `10/01`.

## Setting it up

You need a computer with [Node.js](https://nodejs.org) 22.19 or newer, Telegram,
and a free [Cloudflare](https://dash.cloudflare.com/sign-up) account.

1. In Telegram, message **@BotFather**, send `/newbot`, and follow its questions.
   It gives you a token. Keep it private: it controls your bot.
2. Download this repository, open a terminal in its folder, and run:

   ```
   npm install
   npx cf auth login
   npm run setup
   ```

3. Follow the questions. Setup finds your Telegram account, puts the bot online
   and connects the two.

The bot answers only you. Setup saves its keys in `.secrets.json`, which git
ignores; don't share that file.

To change the time zone, edit `TIMEZONE` in `cloudflare.config.ts` before setup.
To update the bot later, run `npx cf deploy --secrets-file .secrets.json`.

## Development

`npm test` runs the tests, `npm run check` checks style and types.
