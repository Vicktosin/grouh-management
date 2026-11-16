import * as webpush from "web-push";
import { db } from "@/lib/db";

export type UrgentPush = { title: string; body: string; taskId: string };

function configureWebPush() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@grouhacademy.com", publicKey, privateKey);
  return true;
}

export function pushIsConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

export async function sendUrgentPush(staffId: string, payload: UrgentPush) {
  if (!configureWebPush()) return { sent: 0, configured: false };
  // Someone with the Android app gets the native alert there; skip their
  // Android browser subscriptions so that phone doesn't ring twice.
  const hasAndroidApp = (await db.fcmDevice.count({ where: { staffId } })) > 0;
  const subscriptions = await db.pushSubscription.findMany({
    where: { staffId, ...(hasAndroidApp && { isAndroid: false }) },
  });
  const message = JSON.stringify({ ...payload, url: `/tasks?incomingTask=${encodeURIComponent(payload.taskId)}` });
  let sent = 0;
  await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, message, { TTL: 60 * 60, urgency: "high" });
      sent += 1;
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await db.pushSubscription.delete({ where: { id: subscription.id } }).catch(() => undefined);
      }
    }
  }));
  return { sent, configured: true };
}
