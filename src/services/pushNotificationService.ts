import { doc, setDoc } from 'firebase/firestore';
import { getApps } from 'firebase/app';
import { db } from '../lib/firebase';
import { CallSession } from '../types';

const CALL_PUSH_OPT_IN_KEY = 'familyhub_call_push_enabled';

export type CallPushPermissionState = NotificationPermission | 'unsupported';

export function isPushNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isServiceWorkerSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
}

export function getCallNotificationPermission(): CallPushPermissionState {
  if (!isPushNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export function isCallPushEnabled(): boolean {
  if (!isPushNotificationSupported() || Notification.permission !== 'granted') return false;
  try {
    const saved = localStorage.getItem(CALL_PUSH_OPT_IN_KEY);
    return saved !== 'false';
  } catch {
    return true;
  }
}

export function getConfiguredVapidKey(): string {
  try {
    const env = typeof import.meta !== 'undefined' ? (import.meta as any).env : undefined;
    if (env && typeof env.VITE_FIREBASE_VAPID_KEY === 'string') {
      return env.VITE_FIREBASE_VAPID_KEY.trim();
    }
  } catch {}
  return '';
}

export async function ensureCallServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isServiceWorkerSupported()) return null;

  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) return existing;

    // Fallback registration when VitePWA devOptions is disabled in development preview
    const reg = await navigator.serviceWorker.register('/sw-notifications.js', { scope: '/' });
    return reg;
  } catch {
    try {
      return await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
    } catch {
      return null;
    }
  }
}

async function registerFcmToken(
  reg: ServiceWorkerRegistration | null,
  uid?: string
): Promise<boolean> {
  const vapidKey = getConfiguredVapidKey();
  if (!reg || !vapidKey || !uid || getApps().length === 0) return false;

  try {
    const messagingMod = await import('firebase/messaging');
    const supported = await messagingMod.isSupported().catch(() => false);
    if (!supported) return false;

    const messaging = messagingMod.getMessaging(getApps()[0]);
    const token = await messagingMod.getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: reg,
    });
    if (!token) return false;

    await setDoc(
      doc(db, 'users', uid, 'private', 'pushSubscription'),
      {
        fcmToken: token,
        platform: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 140) : 'web',
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    ).catch(() => {});
    return true;
  } catch (err) {
    console.warn('Optional FCM push token registration skipped:', err);
    return false;
  }
}

export async function syncPushSubscriptionIfGranted(uid?: string): Promise<boolean> {
  if (!isPushNotificationSupported() || Notification.permission !== 'granted') return false;
  const reg = await ensureCallServiceWorker();
  return registerFcmToken(reg, uid);
}

export async function requestCallNotificationPermission(uid?: string): Promise<{
  permission: CallPushPermissionState;
  fcmTokenRegistered: boolean;
}> {
  if (!isPushNotificationSupported()) {
    return { permission: 'unsupported', fcmTokenRegistered: false };
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission === 'granted') {
    try {
      localStorage.setItem(CALL_PUSH_OPT_IN_KEY, 'true');
      localStorage.setItem('familyhub_push_notifs', 'true');
    } catch {}
  }

  let fcmTokenRegistered = false;
  if (permission === 'granted') {
    const reg = await ensureCallServiceWorker();
    fcmTokenRegistered = await registerFcmToken(reg, uid);
  }

  return { permission, fcmTokenRegistered };
}

export async function showIncomingCallNotification(
  call: CallSession,
  callerPhotoUrl?: string
): Promise<boolean> {
  if (!isPushNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  const title = call.isGroup
    ? `${call.chatName || 'Family Group'} · ${call.callerName}`
    : call.callerName || 'Incoming Call';
  const body = `${call.isGroup ? 'Group ' : ''}${call.type === 'video' ? 'Video' : 'Voice'} Call on FamilyHub`;
  const icon = callerPhotoUrl || '/pwa-192x192.png';

  const reg = await ensureCallServiceWorker();
  if (reg && 'showNotification' in reg) {
    try {
      await reg.showNotification(title, {
        body,
        icon,
        badge: '/pwa-192x192.png',
        tag: `call_${call.id}`,
        renotify: true,
        requireInteraction: true,
        vibrate: [240, 120, 240, 120, 240],
        data: {
          callId: call.id,
          url: `/?incomingCall=${encodeURIComponent(call.id)}`,
        },
        actions: [
          { action: 'accept', title: 'Answer' },
          { action: 'decline', title: 'Decline' },
        ],
      } as any);
      return true;
    } catch {}
  }

  try {
    const n = new Notification(title, {
      body,
      icon,
      tag: `call_${call.id}`,
      requireInteraction: true,
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

export async function dismissIncomingCallNotification(callId: string): Promise<void> {
  if (!callId || !isServiceWorkerSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) return;
    if (typeof reg.getNotifications === 'function') {
      const active = await reg.getNotifications({ tag: `call_${callId}` });
      active.forEach((n) => n.close());
    }
    reg.active?.postMessage({ type: 'CLOSE_CALL_NOTIFICATION', callId });
  } catch {}
}

export function subscribeCallNotificationActions(
  onAction: (callId: string, action: 'accept' | 'decline' | 'open') => void
): () => void {
  if (!isServiceWorkerSupported()) return () => {};

  const handleMessage = (event: MessageEvent) => {
    const msg = event.data;
    if (msg?.type === 'CALL_NOTIFICATION_ACTION' && msg.callId) {
      const act = msg.action === 'accept' || msg.action === 'decline' ? msg.action : 'open';
      onAction(msg.callId, act);
    }
  };

  navigator.serviceWorker.addEventListener('message', handleMessage);
  return () => {
    navigator.serviceWorker.removeEventListener('message', handleMessage);
  };
}
