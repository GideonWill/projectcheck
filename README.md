# Project Status Check System

Mobile-first PWA for tracking curtain and blind projects from **measurement → estimate → installation**.

## Stack
- Next.js (App Router) + TypeScript + Tailwind CSS
- Firebase Authentication, Cloud Firestore, and Cloud Storage
- SheetJS (`xlsx`), `pdfjs-dist`, `html5-qrcode`, `qrcode`, `@anthropic-ai/sdk`
- Timezone: `Africa/Accra` · Currency: `GHS`

## Firebase setup

1. Create a Firebase project and register a web app in the Firebase Console.
2. Enable **Authentication → Email/Password**, create a **Cloud Firestore** database, and enable **Cloud Storage**.
3. Copy `.env.example` to `.env.local` and fill in the web-app config values from **Project settings → Your apps**.
4. Create a service-account key in **Project settings → Service accounts** and set its client email and private key in the server-only `FIREBASE_ADMIN_*` variables. Keep the private key secret.
5. Deploy `firestore.rules` and `storage.rules` from this project, or paste each file into the matching Firebase Console Rules editor and publish them.
6. Install dependencies and start the app:
   ```bash
   npm install
   npm run dev
   ```
7. (Optional) Seed development accounts and Dr Frank's sample job (`CUR-001`):
   ```bash
   node --env-file=.env.local scripts/seed-sample.mjs
   ```
   Sample logins use `Password123!`; change these credentials before using any shared or production project.

If you are not seeding sample accounts, create the first user in Firebase Authentication and add a Firestore document at `profiles/{uid}` with fields `id`, `name`, and `role: "admin"`. The admin page can then create the rest of the team accounts.

This Firebase setup starts with fresh Firestore data and new Firebase Authentication accounts. It does not import Supabase records or credentials.

## Team workflow

- Measurement creates the job, then estimators quote and approve it.
- Preparation users can view approved jobs and complete the packing checklist; installers can complete the checklist for approved or installed jobs.
- Each job QR code links directly to its job page. If a team member is signed out, they are sent to sign in and then returned to that job.
- Print QR labels from the deployed Vercel production URL. A QR printed from localhost or a preview deployment will link to that address, and existing QR labels containing only a job code must be reprinted.
- Create an individual account for each team member and assign the appropriate role from the Admin page.

## Deploy to Vercel
1. Import the repository into Vercel.
2. Add all Firebase web configuration variables, the server-only Firebase Admin credentials, and `ANTHROPIC_API_KEY` from `.env.example`.
3. Deploy with `npm run build`.
