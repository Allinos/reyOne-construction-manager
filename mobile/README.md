# reyOne Site — Flutter mobile app

Site-focused companion to the reyOne web app. It talks to the **same backend
and database** (your dedicated server) and only shows the modules that are
enabled for your company *and* allowed for the signed-in user's role.

## What it does

| Area | On the phone |
|---|---|
| Attendance | Daily sheet for employees and labour — big P / H / A / L buttons; pick a site to see only the people posted there; labour with "Take daily attendance" off are not listed |
| Projects | Assigned projects with progress; tick tasks off (moves progress); raise and approve requests |
| Site Inspection | Start from checklist templates, Pass / Fail / N/A, camera photos, record & assign issues, close |
| My Issues | Issues assigned to you — start, mark resolved (inspector is notified to verify) |
| Materials | Raise material requests, approve/reject (approvers), record site consumption |
| Queries | Raise, assign, reply in a thread, attach photos, mark resolved |
| Dashboard | Owners/admins (company-wide roles): money this month, client dues, attendance today, active projects, handovers and payments due — view only |
| Notifications | In-app list (tap opens the related item) + push notifications when Firebase is set up |

## Offline use

Sites often have no signal. The app keeps the last copy of every screen it
loaded, and anything changed without a connection — attendance marks,
check-in / check-out (with the real time), photos, inspection updates,
material requests, queries — is saved in an outbox on the phone and sent in
order once the phone is back online (automatically, or **Send now** on Home).
Items the server rejects when sent are listed on Home so nothing is lost
silently. Signing out clears the saved copies and the outbox.

## GPS + selfie attendance

When *Settings → Attendance → Employee self check-in* is on, the company can
also require **GPS location** and a **selfie**. The phone's position is
compared with the site's location (set on the project: *Edit project → Site
location*); away from the site the check-in is either flagged "Outside site"
or refused, as chosen in Settings. The web attendance sheet shows the
distance, a map link and the selfie.

## Activation (per company)

The app works only when **Settings → Modules → Mobile App** is enabled on that
company's server. Every request carries `X-Client: mobile`; if the module is
off, sign-in is refused with a clear message.

## Build

Requires Flutter 3.50+ (Dart 3.14+).

```bash
cd mobile
flutter pub get
flutter run                      # device / emulator
flutter build apk --release      # Android
flutter build ipa --release      # iOS (on macOS)
```

## Connecting to a company

One app serves every company, each on its own domain. On first launch the user
connects to their company in one of three ways:

1. **Scan QR code** — shown on the web app under *Settings → Mobile app*.
2. **Enter code** — the `RY1-…` connection code from the same page
   (base64url JSON `{ "u": serverUrl, "n": companyName }`).
3. Type the server address (e.g. `erp.yourcompany.com`).

The app calls `GET /api/v1/public/instance` to confirm it is a reyOne server
and that the Mobile App module is on, then shows the company name before
sign-in. Use **HTTPS** — Android and iOS block plain HTTP by default.

## Push notifications (optional)

Without Firebase the app still works and shows notifications in-app.
To enable push:

1. Create a Firebase project, add an Android app (`com.reyone.reyone_mobile`)
   and/or iOS app; place `google-services.json` in `android/app/` and
   `GoogleService-Info.plist` in `ios/Runner/`. The Android build applies the
   Google Services Gradle plugin automatically when `google-services.json`
   is present. Use one Firebase project for the app; every company server
   uses a service-account key from that same project.
2. On the server, create a Firebase service-account key and set **one** of:
   - `FCM_SERVICE_ACCOUNT=/path/to/service-account.json`
   - `FCM_SERVICE_ACCOUNT_JSON='{"project_id": ...}'`
3. Restart the API. Devices register their token after sign-in; every in-app
   notification (approvals, queries, issues, material requests, reminders) is
   also pushed to the user's phones. While the app is open a banner appears
   with an **Open** button; tapping a push opens the related screen.
4. Check it on the web: *Settings → Mobile app → Push notifications* shows
   the status and has **Send test to my phone**.

## Structure

```
lib/core/      api client (token refresh, X-Client header), session (modules +
               permissions), theme, formatting, shared widgets, photos, push
lib/screens/   login, home, attendance, projects, inspections, materials,
               queries, notifications
```
