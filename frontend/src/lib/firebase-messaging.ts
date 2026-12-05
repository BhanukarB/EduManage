"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { deleteToken, getMessaging, getToken, isSupported } from "firebase/messaging";
import { api } from "@/lib/api";

const LAST_REGISTERED_TOKEN_KEY = "cm_fcm_registered_token";

function getFirebaseConfig(): Record<string, string> | null {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim();
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  const messagingSenderId = process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim();
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim();

  if (!apiKey || !projectId || !messagingSenderId || !appId) {
    return null;
  }

  return {
    apiKey,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() || "",
    projectId,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() || "",
    messagingSenderId,
    appId,
  };
}

function getOrInitApp(): FirebaseApp | null {
  const config = getFirebaseConfig();
  if (!config) return null;
  return getApps().length > 0 ? getApp() : initializeApp(config);
}

export function getBrowserNotificationPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || (!window.isSecureContext || !("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window))) {
    return "unsupported";
  }
  return Notification.permission;
}

interface RegistrationResult {
  permission: NotificationPermission | "unsupported";
  registered: boolean;
}

let pending: Promise<RegistrationResult> | undefined;
let signingOut = false;
let initializedMessaging: ReturnType<typeof getMessaging> | undefined;

async function removeRegistration(token: string): Promise<void> {
  await api("notification/update_fcm_token", {
    method: "DELETE",
    body: JSON.stringify({ fcmToken: token }),
  });
}

async function register(permission: NotificationPermission | "unsupported"): Promise<RegistrationResult> {
  if (permission === "unsupported" || !(await isSupported().catch(() => false))) {
    return { permission: "unsupported", registered: false };
  }
  const previous = localStorage.getItem(LAST_REGISTERED_TOKEN_KEY);
  if (permission !== "granted") {
    if (previous) {
      await removeRegistration(previous);
      localStorage.removeItem(LAST_REGISTERED_TOKEN_KEY);
    }
    return { permission, registered: false };
  }
  const app = getOrInitApp();
  const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY?.trim();
  if (!app || !vapidKey) throw new Error("Missing push configuration");
  await navigator.serviceWorker.register("/sw.js");
  const registration = await navigator.serviceWorker.ready;
  const messaging = getMessaging(app);
  const options = { vapidKey, serviceWorkerRegistration: registration };
  let token: string;
  try {
    token = await getToken(messaging, options);
  } catch (error: unknown) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "messaging/token-update-failed" ||
        !/not found|not registered|unregistered/i.test(error.message)) throw error;
    // A retired FCM registration needs a fresh push subscription.
    await (await registration.pushManager.getSubscription())?.unsubscribe();
    token = await getToken(messaging, options);
  }
  initializedMessaging = messaging;
  if (!token) throw new Error("Push registration unavailable");
  if (previous && previous !== token) await removeRegistration(previous);
  await api("notification/update_fcm_token", {
    method: "PUT",
    body: JSON.stringify({ fcmToken: token, deviceType: "web" }),
  });
  localStorage.setItem(LAST_REGISTERED_TOKEN_KEY, token);
  return { permission, registered: true };
}

export async function requestAndRegisterFcmToken(prompt = false): Promise<RegistrationResult> {
  let permission = getBrowserNotificationPermission();
  // iOS requires requesting permission directly inside the tap handler.
  if (prompt && permission === "default") permission = await Notification.requestPermission();
  if (signingOut) return { permission, registered: false };
  pending ??= register(permission).finally(() => { pending = undefined; });
  return pending;
}

export async function deregisterPush(): Promise<void> {
  signingOut = true;
  await pending?.catch(() => {});
  const token = localStorage.getItem(LAST_REGISTERED_TOKEN_KEY);
  try {
    if (token) await removeRegistration(token);
  } finally {
    try {
      if (initializedMessaging) await deleteToken(initializedMessaging);
    } finally {
      const worker = await navigator.serviceWorker?.getRegistration("/");
      const subscription = await worker?.pushManager?.getSubscription();
      await subscription?.unsubscribe();
      localStorage.removeItem(LAST_REGISTERED_TOKEN_KEY);
    }
  }
}
