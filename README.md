# reyOne Construction Manager

A modular, configurable construction-firm management platform designed as a
**reusable commercial product**. The same codebase is deployed per-client
(single-tenant, one MySQL database per deployment), and each client is
customized entirely through configuration — not code changes.

## Tech Stack

| Layer      | Technology                                   |
|------------|----------------------------------------------|
| Frontend   | React, Vite, React Router, Tailwind CSS, Axios |
| Backend    | Node.js, Express.js                          |
| Database   | MySQL (via Prisma ORM)                        |
| Auth       | JWT (access + refresh tokens)                |
| Deployment | Ubuntu, PM2, Nginx                           |

## Repository Layout

```
reyOne-construction-manager/
├── server/          Node/Express API (modular)
├── client/          React SPA (Vite + Tailwind, bootstrap-driven)
└── docs/            Architecture & decisions
```

## Core Architectural Principles

1. **Module-based.** Every feature is an independent module with its own
   routes, controller, service, repository, and validation. Disabling a
   module removes its API and UI with zero code changes.
2. **Configuration over code.** Nothing that varies per client is hardcoded.
   Modules, feature flags, lookup data, form fields, and branding all live in
   the database, seeded with sensible defaults.
3. **Single bootstrap.** On login the client fetches one `/api/v1/bootstrap`
   payload (enabled modules + feature flags + branding + the user's
   permissions) and renders everything from it.
4. **Extensible by design.** A polymorphic `stored_files` table and the module
   registry mean future modules (File Manager, Attendance, Payroll, …) plug in
   without touching existing code.

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full design.

## Getting Started

The web app and the API run on **one port**. From the project root:

```bash
cp server/.env.example server/.env   # set DATABASE_URL + secrets
npm run install:all                  # server + client packages
npm run setup                        # database tables + default roles, modules, admin
npm run dev                          # web app + API on http://localhost:4000 (hot reload)
```

For production:

```bash
npm run build                        # builds the web app into server/public
npm start                            # web app + API on http://localhost:4000
```

Only port 4000 (or `PORT` in `server/.env`) needs to be open; the API lives
under `/api/v1` on the same address. Any non-API page falls back to the web
app so links like `/projects/12` open directly.

Default super-admin after seeding: `admin@reyone.local` / `Admin@123`
(change immediately in production).

Working on the client alone still works: `cd client && npm run dev` serves it
on :5173 and proxies `/api` to :4000.

## Android app (APK) from GitHub

`.github/workflows/android-apk.yml` builds the reyOne Site app on GitHub:

- Every push that changes `mobile/`, or **Actions → Android APK → Run
  workflow**: download the APK from the run's **Artifacts**.
- Push a tag such as `v1.2.0`: the APK is also published under **Releases**.

Optional repository secrets (Settings → Secrets and variables → Actions):

| Secret | What it is |
| --- | --- |
| `GOOGLE_SERVICES_JSON` | `base64 -w0 google-services.json` — turns on push notifications |
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 release.jks` — your release signing key |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | keystore details |

Without a keystore the APK is signed with a debug key: it installs and works
for testing, but use your own key before giving it to staff, because an app
signed with a different key can't update it in place.

The client fetches `/api/v1/bootstrap` on login and renders its sidebar and
routes from the enabled-module list — disabling a module in the backend hides
it in the UI with no frontend change.
