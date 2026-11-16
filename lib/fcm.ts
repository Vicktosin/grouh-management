import { cert, getApps, initializeApp, type ServiceAccount } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { db } from "@/lib/db";

export type FcmAlert = { title: string; body: string; taskId: string };

function getAdminApp() {
  const serviceAccountText = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!serviceAccountText) return null;
  const existing = getApps().find((app) => app.name === "grouh-management-fcm");
  if (existing) return existing;
  try {
    const raw = JSON.parse(serviceAccountText) as { project_id?: string; private_key?: string; client_email?: string };
    const serviceAccount: ServiceAccount = {
      projectId: process.env.FIREBASE_PROJECT_ID ?? raw.project_id,
      privateKey: raw.private_key?.replace(/\\n/g, "\n"),
      clientEmail: raw.client_email,
    };
    if (!serviceAccount.projectId || !serviceAccount.privateKey || !serviceAccount.clientEmail) return null;
    return initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.projectId }, "grouh-management-fcm");
  } catch {
    return null;
  }
}

export async function sendNativeUrgentPush(staffId: string, alert: FcmAlert) {
  const app = getAdminApp();
  if (!app) return { sent: 0, configured: false };
  const devices = await db.fcmDevice.findMany({ where: { staffId }, select: { id: true, token: true } });
  if (!devices.length) return { sent: 0, configured: true };

  let sent = 0;
  for (let offset = 0; offset < devices.length; offset += 500) {
    const batch = devices.slice(offset, offset + 500);
    const result = await getMessaging(app).sendEachForMulticast({
      tokens: batch.map((device) => device.token),
      data: {
        title: alert.title,
        body: alert.body,
        taskId: alert.taskId,
        url: `/tasks?incomingTask=${encodeURIComponent(alert.taskId)}`,
      },
      android: { priority: "high", ttl: 60 * 60 * 1000 },
    });
    sent += result.successCount;
    const staleIds = result.responses.flatMap((response, index) => {
      const code = response.error?.code;
      return code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token" ? [batch[index].id] : [];
    });
    if (staleIds.length) await db.fcmDevice.deleteMany({ where: { id: { in: staleIds } } });
  }
  return { sent, configured: true };
}
