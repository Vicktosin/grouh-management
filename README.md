This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## PWA and urgent task alerts

Mark a task **urgent** to alert its assignee now, or pick a time to alert them later.

- **Android app** (`android/`, recommended for phones): the phone sets its own alarms from `/api/tasks/alarms`. At the alarm time it shows a full-screen incoming-call screen with the phone ringtone, even when the app is closed. An alert for "right now" reaches a closed app within about 15 minutes. No Firebase is needed. See `android/README.md`.
- **Open website / PWA**: the incoming-task screen with ringtone appears in the app. Web push (VAPID keys) can notify a closed PWA.

Server settings: `CRON_SECRET`, plus optionally `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (`npx web-push generate-vapid-keys`). The alarm scheduler (`/api/cron/urgent-alarms`, every minute) is set up with `prisma/sql/urgent-alarm-scheduler.sql` in Supabase. Database changes are in `prisma/sql/` and only add tables and columns. Don't run `db push` against production.
