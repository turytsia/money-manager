# Money Manager

A fast, private expense tracker that installs on an iPhone from the browser.

- **Quick entry.** The app opens on the keypad. Type an amount, pick a category, tap Add.
- **Your own categories.** Hide the ones you don't use and add your own, with a name and an icon.
- **Insights.** What you earned and spent by day, week, month and year, in one chart, split by category.
- **Savings goal.** Set how much to save over 1, 3, 7 or 30 days, 3 months, a year or any number of days. Each month keeps its share, and once the month's income is added, the Add screen shows how much is left to spend.
- **Works offline.** The app runs from the device and needs no connection.
- **Cloud sync.** Optional. Sign in to keep a copy of the data off the phone and in step between devices.
- **Backup.** Export everything to a file and import it again on any device.

## Run it

Requires Node 22.12 or newer.

```bash
npm install
npm run dev       # start a local dev server
npm run check     # type check, lint, format check and tests
npm run build     # production build in dist/
npm run preview   # serve the production build locally
npm run db:migrate                 # bring the database schema up to date
npm run users -- <command>         # manage the people who can sign in (see below)
```

Cloud sync also works locally, with no account anywhere: `npm run dev` and
`npm run preview` serve the same API as the deployed app, on a Postgres that runs inside
the dev server ([PGlite](https://pglite.dev)) and keeps its data in `.sync-data/dev` (or
`.sync-data/preview`). Sign in as `dev` with the password `dev`.

## Deploy to Vercel

Vercel hosts the app and runs the server code that cloud sync needs. The data is kept in
a Postgres database on [Neon](https://neon.com).

1. Import the repository in Vercel. It is detected as a Vite project; keep the defaults.
2. In the project, open **Storage**, create a **Neon** database and connect it to the
   project. This sets `DATABASE_URL`. Pick the region nearest you, and set
   **Settings → Functions → Region** to the same one, so each sync is quick.
3. On your computer, link the folder and fetch the settings:
   ```bash
   npx vercel link
   npx vercel env pull .env.local --environment=production
   ```
4. Create the tables and your user (it asks for a password of at least 12 characters):
   ```bash
   npm run db:migrate
   npm run users -- create <your name>
   ```
5. Deploy (or redeploy, so the new settings are picked up).
6. In the app, open **Settings → Data** and sign in. Do this on each device.

Before deploying code that changes the database, run `npm run db:migrate` first.
Migrations are written so the version that is already live keeps working.

The app also still deploys to GitHub Pages (see `.github/workflows/deploy.yml`), where
everything works except cloud sync, because GitHub Pages cannot run server code.

## Install on an iPhone

1. Open the published address in Safari.
2. Tap the Share button, then **Add to Home Screen**.

The app then opens full screen and works without a connection.

Good to know:

- An app added to the Home Screen has its own storage, separate from Safari.
- Removing the app from the Home Screen deletes its data on the phone. With cloud sync
  on, signing in again brings it back. Without it, export a backup first.
- Each address has its own data. After moving the app to a new address, bring the data
  over with Export and Import.

## How data is stored

The app always works from the device. Data lives in the browser's local storage, one
entry per month, so saving a change stays fast however long the history gets.

All reading and writing goes through `src/utilities/storage.ts` and `src/utilities/store.ts`.

### Categories

Categories are managed from the **Edit** tile on the Add screen. Built-in categories are
fixed, but any of them can be turned off, which only hides them when adding; one category
of each type (expense or income) always stays on. Custom categories have ids from 1000 up.

A transaction whose category was deleted, or is not known, is shown as **Uncategorized**.
It is not a category you can pick: it only appears on such transactions. It is saved
under the names `other` and `other-income`, which older versions used for an "Other"
category, so their data still reads.

### Backup file format

Backups are plain JSON. Transactions refer to built-in categories by name (such as
`groceries`) and to custom ones by the `key` listed under `categories`:

```json
{
  "app": "money-manager",
  "version": 2,
  "exportedAt": "2026-11-23T20:15:00.000Z",
  "currency": "EUR",
  "savingsGoal": { "amount": 150, "period": { "unit": "day", "count": 7 } },
  "categories": [
    {
      "key": "custom-1000",
      "name": "Coffee",
      "kind": "expense",
      "icon": "coffee"
    }
  ],
  "hiddenCategories": ["transport"],
  "transactions": [
    {
      "id": "mhr2k3ab",
      "date": "2026-11-23",
      "category": "custom-1000",
      "amount": 4.5
    }
  ]
}
```

`savingsGoal` is how much to save over a period of days or months (a year is 12 months), and is left out when there is no goal.

On import, a custom category with the same name and type as one that already exists
is merged into it. Version 1 files, made before custom categories existed, still import.

## Cloud sync

Sync never gets in the way of using the app. Changes are saved on the device first and
sent a moment later in the background; if there is no connection they wait.

- **What is kept in the cloud** is one backup file per user, in the format above, in the
  `documents` table. `npm run users -- export <name> > backup.json` saves it as a file
  that the app imports like any backup.
- **Older copies.** Before the first change of each day the server keeps a copy of the
  file as it was, for 60 days. If a mistake gets synced, save the copy from before it
  with `npm run users -- export <name> --day 2026-12-01 > backup.json` and import it.
- **Two devices.** A change is only accepted if the device has seen the latest version.
  If another device saved first, the app fetches that version, combines it with its own
  unsent changes, and tries again. Deleting on one device deletes on the other.
- **Size.** The whole file is sent on each sync, compressed. Vercel accepts up to 4.5 MB
  per request, which is room for roughly 50,000 transactions.

### Accounts

There is no sign-up: people are added by hand with `npm run users`. Each user has their
own data, so the server is ready for several people as it is.

| Command                                      | Does                                                  |
| -------------------------------------------- | ----------------------------------------------------- |
| `npm run users -- create <name>`             | Adds a user. Asks for the password twice.             |
| `npm run users -- list`                      | Lists the users.                                      |
| `npm run users -- set-password <name>`       | Changes the password and signs out every device.      |
| `npm run users -- sign-out <name>`           | Signs out every device, for example after losing one. |
| `npm run users -- delete <name>`             | Deletes the user and all their data.                  |
| `npm run users -- export <name> [--day DAY]` | Prints the data, or a daily copy, as a backup file.   |

The commands use `DATABASE_URL` from the environment or from `.env.local`, and print
which database they use. `DATABASE_URL=pglite:.sync-data/dev` points them at the local
database instead, while the dev server is stopped.

- **Passwords** are stored as scrypt hashes, never as they are.
- **Signing in** gives the device a session. It stays signed in until it signs out, or
  until it has not been used for 180 days. Only a hash of each session is stored.
- **Guessing** is slowed down: after 5 wrong passwords for a username, or 20 from one
  address, sign-in waits 15 minutes.
- **Erasing all data** while signed in asks for the password, which the server checks,
  so it needs a connection.

### Changing where data is kept

The vendor-specific parts are small and sit behind a few interfaces:

| To change                   | Write a new                                               | And swap it in            |
| --------------------------- | --------------------------------------------------------- | ------------------------- |
| The database (any kind)     | `Database` (`server/db/database.ts`)                      | `server/productionApi.ts` |
| The Postgres host or driver | `SqlClient` (`server/db/postgres/sqlClient.ts`)           | `server/productionApi.ts` |
| How people sign in          | `Authenticator` (`server/auth/authenticator.ts`)          | `server/api.ts`           |
| What the app talks to       | `SyncProvider` and `AccountClient` (`src/utilities/sync`) | `src/main.tsx`            |

A new `Database` has to pass the shared tests in `server/db/databaseContract.ts`; the
Postgres one runs them in `server/db/postgres/postgresDatabase.test.ts`. Set
`TEST_DATABASE_URL` to a throwaway Neon branch to run them against Neon too.

`server/api.ts` holds the whole server and knows nothing about Vercel: it answers standard
`Request` objects with `Response` objects, so any host that speaks those can serve it.

Imports between server files end in `.js` on purpose: Vercel compiles each file on its
own and Node then needs the full file name.

## Project layout

```
api/            Vercel entry points, one per address, all handing over to server/api.ts
server/         the server: routes (api.ts), sync rules, sign-in
  auth/         passwords, sessions and accounts
  db/           the database layer, and its Postgres version
scripts/        command-line tools: db:migrate and users
src/
  components/   shared interface pieces (buttons, sheet, entry form, ...)
  features/     one folder per screen: Entry, Activity, Insights, Settings
  utilities/    data, storage, sync, dates, money, theme
public/         icons, web app manifest, service worker
```
