"use client";

let context: AudioContext | null = null;
let ringtoneTimer: ReturnType<typeof setInterval> | null = null;

function getContext() {
  context ??= new window.AudioContext();
  return context;
}

function tone(frequency: number, duration = 0.18) {
  const audio = getContext();
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.18, audio.currentTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + duration);
  oscillator.connect(gain);
  gain.connect(audio.destination);
  oscillator.start();
  oscillator.stop(audio.currentTime + duration + 0.02);
}

export async function unlockUrgentAudio() {
  if (typeof window === "undefined" || !("AudioContext" in window)) return false;
  const audio = getContext();
  await audio.resume();
  tone(660, 0.12);
  return true;
}

export function startUrgentRingtone() {
  if (typeof window === "undefined" || !context) return;
  void context.resume().then(() => {
    if (ringtoneTimer) return;
    const ring = () => { tone(660, 0.22); setTimeout(() => tone(880, 0.28), 260); };
    ring();
    ringtoneTimer = setInterval(ring, 1800);
  }).catch(() => undefined);
}

export function stopUrgentRingtone() {
  if (ringtoneTimer) clearInterval(ringtoneTimer);
  ringtoneTimer = null;
  if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(0);
}
