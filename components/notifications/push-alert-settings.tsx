"use client";

import { useEffect, useState } from "react";
import { unlockUrgentAudio } from "@/lib/urgent-audio";

function decodeKey(value: string) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(window.atob(base64), (char) => char.charCodeAt(0));
}

export function PushAlertSettings() {
  const [configured, setConfigured] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [audioReady, setAudioReady] = useState(false);
  const [nativeAndroid, setNativeAndroid] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    type AndroidBridge = { requestFullScreenIntentPermission: () => void };
    const detectNativeApp = () => setNativeAndroid(Boolean((window as Window & { GrouhAndroid?: AndroidBridge }).GrouhAndroid));
    const detectionTimer = window.setTimeout(detectNativeApp, 0);
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return () => window.clearTimeout(detectionTimer);
    void Promise.all([
      fetch("/api/push/vapid-public-key").then((r) => r.json()),
      fetch("/api/push/subscriptions").then((r) => r.json()),
    ]).then(async ([vapid, subscription]) => {
      setConfigured(Boolean(vapid.configured));
      setEnabled(Boolean(subscription.enabled));
      const registration = await navigator.serviceWorker.register("/sw.js");
      const existing = await registration.pushManager.getSubscription();
      if (existing) setEnabled(true);
    }).catch(() => setMessage("Could not check push alert status."));
    return () => window.clearTimeout(detectionTimer);
  }, []);

  async function enablePush() {
    setBusy(true);
    setMessage("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Allow notifications in Android settings to receive alerts.");
      const vapid = await fetch("/api/push/vapid-public-key").then((r) => r.json());
      if (!vapid.configured || !vapid.publicKey) throw new Error("The server still needs its VAPID push keys.");
      const registration = await navigator.serviceWorker.register("/sw.js");
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(vapid.publicKey) });
      const saved = await fetch("/api/push/subscriptions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(subscription) });
      if (!saved.ok) throw new Error((await saved.json()).error || "Could not save this phone.");
      setEnabled(true);
      setMessage("Push alerts are enabled on this device.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not enable alerts.");
    } finally {
      setBusy(false);
    }
  }

  async function enableAudio() {
    try {
      const ok = await unlockUrgentAudio();
      setAudioReady(ok);
      setMessage(ok ? "Call-style ringtone is enabled while the app is open." : "This browser does not support the alert sound.");
    } catch {
      setMessage("Tap again to allow the alert sound.");
    }
  }

  function allowNativeCallAlerts() {
    type AndroidBridge = { requestFullScreenIntentPermission: () => void };
    const bridge = (window as Window & { GrouhAndroid?: AndroidBridge }).GrouhAndroid;
    bridge?.requestFullScreenIntentPermission();
  }

  return (
    <section className="rounded-xl p-6 mt-6" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
      <h2 className="text-sm font-semibold" style={{ color: "var(--text)" }}>Urgent phone alerts</h2>
      <p className="text-sm mt-2" style={{ color: "var(--text-muted)" }}>
        {nativeAndroid
          ? "This phone rings for your urgent tasks at their set time, even when Grouh is closed: a full-screen incoming-call screen with your ringtone (or a ringing notification if Android doesn't allow full-screen). An urgent task set for right now reaches a closed app within about 15 minutes."
          : "Push notifications can arrive while Grouh is closed. Android controls their sound and lock-screen display. For a full-screen, call-style alert with your phone's ringtone, use the Grouh Android app."}
      </p>
      {nativeAndroid && <p className="text-xs mt-2" style={{ color: "var(--text-subtle)" }}>{"If you force-stop Grouh in Android settings, alerts can't arrive until you open the app again. Battery savers may also delay them."}</p>}
      {!nativeAndroid && !configured && <p className="text-xs mt-3" style={{ color: "#c99a1a" }}>Push is not configured on the server yet. Add VAPID keys to the deployment environment first.</p>}
      <div className="flex flex-wrap gap-3 mt-4">
        {!nativeAndroid && <button onClick={() => void enablePush()} disabled={busy || !configured} className="px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50" style={{ background: "var(--accent)", color: "white" }}>
          {busy ? "Enabling…" : enabled ? "Enable this phone" : "Enable push on this phone"}
        </button>}
        <button onClick={() => void enableAudio()} className="px-4 py-2 rounded-lg text-sm" style={{ background: "var(--surface-2)", color: "var(--text)", border: "1px solid var(--border)" }}>
          {audioReady ? "Ringtone ready" : "Enable call-style ringtone"}
        </button>
        {nativeAndroid && <button onClick={allowNativeCallAlerts} className="px-4 py-2 rounded-lg text-sm" style={{ background: "var(--surface-2)", color: "var(--text)", border: "1px solid var(--border)" }}>Allow Android lock-screen alerts</button>}
      </div>
      {message && <p role="status" className="text-xs mt-3" style={{ color: "var(--text-muted)" }}>{message}</p>}
      {enabled && !nativeAndroid && <p className="text-xs mt-3" style={{ color: "var(--text-subtle)" }}>For lock-screen alerts, allow notifications and vibration for Grouh in Android settings. Full-screen call-style alerts require the native Android app.</p>}
    </section>
  );
}
