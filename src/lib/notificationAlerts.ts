import type { AppNotification, NotificationCategory } from '../types';

const SOUND_PREF_KEY = 'tukiosco_notif_sound_enabled';
const BROWSER_PREF_KEY = 'tukiosco_notif_browser_enabled';

export type BrowserNotificationPermissionState =
  | 'granted'
  | 'default'
  | 'denied'
  | 'unsupported';

let sharedAudioContext: AudioContext | null = null;
let audioGestureInitialized = false;
let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

function ensureAudioContext(): AudioContext | null {
  const Ctx = getAudioContextConstructor();
  if (!Ctx) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new Ctx();
  }
  return sharedAudioContext;
}

export async function ensureNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !window.isSecureContext ||
    !('serviceWorker' in navigator)
  ) {
    return null;
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .getRegistration('/')
      .then(async (existing) => {
        if (existing) return existing;
        return navigator.serviceWorker.register('/sw.js', { scope: '/' });
      })
      .catch(() => null);
  }
  return swRegistrationPromise;
}

export function initNotificationAudioUnlock(): () => void {
  if (typeof window === 'undefined' || audioGestureInitialized) {
    return () => {};
  }
  audioGestureInitialized = true;

  // Registro silencioso del SW minimalista para que Android Chrome pueda emitir avisos
  void ensureNotificationServiceWorker();

  const cleanup = () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('touchstart', unlock);
    window.removeEventListener('keydown', unlock);
  };

  const unlock = () => {
    try {
      const ctx = ensureAudioContext();
      if (!ctx) {
        cleanup();
        return;
      }
      if (ctx.state === 'running') {
        cleanup();
        return;
      }
      if (ctx.state === 'suspended') {
        void ctx
          .resume()
          .then(() => {
            if (ctx.state === 'running') {
              cleanup();
            }
          })
          .catch(() => {});
      }
    } catch {
      // Ignore browser autoplay restrictions
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });

  return () => {
    audioGestureInitialized = false;
    cleanup();
  };
}

export function getNotificationSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_PREF_KEY);
    return raw !== '0';
  } catch {
    return true;
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage limits
  }
}

export function getBrowserAlertsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(BROWSER_PREF_KEY);
    return raw !== '0';
  } catch {
    return true;
  }
}

export function setBrowserAlertsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BROWSER_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage limits
  }
}

export function getBrowserNotificationPermission(): BrowserNotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return window.Notification.permission;
  } catch {
    return 'unsupported';
  }
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const perm = await new Promise<NotificationPermission>((resolve) => {
      const maybePromise = window.Notification.requestPermission((cbResult) => {
        resolve(cbResult);
      });
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(resolve).catch(() => resolve(window.Notification.permission));
      }
    });
    if (perm === 'granted') {
      void ensureNotificationServiceWorker();
    }
    return perm;
  } catch {
    return getBrowserNotificationPermission();
  }
}

/**
 * Plays a gentle 2-note synthesized chime via Web Audio API without external
 * audio assets or Safari/Chrome codec incompatibilities, plus optional mobile haptic.
 */
export async function playNotificationChime(
  category: NotificationCategory = 'sale'
): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(category === 'alert' ? [65, 45, 65] : [35]);
    }
  } catch {
    // Ignore vibration blocked errors
  }

  try {
    const ctx = ensureAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    if (ctx.state !== 'running') {
      return false;
    }

    const now = ctx.currentTime;
    const tones =
      category === 'alert'
        ? [880, 659.25, 880] // clear alert cadence for low stock / urgent alerts
        : category === 'supplier' || category === 'fiado'
          ? [523.25, 659.25] // warm C5 -> E5
          : [587.33, 880]; // bright D5 -> A5

    tones.forEach((freq, idx) => {
      const start = now + idx * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(category === 'alert' ? 0.095 : 0.075, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.17);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.18);
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Fires an OS/Browser notification using ServiceWorkerRegistration.showNotification
 * when available (required by Android Chrome) with safe fallback to window.Notification
 * wrapped against cross-origin/iframe/Safari TypeErrors.
 */
export async function showNativeBrowserNotification(
  note: Pick<AppNotification, 'id' | 'title' | 'body' | 'targetTab'>
): Promise<boolean> {
  if (getBrowserNotificationPermission() !== 'granted') {
    return false;
  }

  try {
    const reg = await ensureNotificationServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(note.title, {
        body: note.body,
        icon: '/favicon.svg',
        badge: '/favicon.svg',
        tag: `tukiosco-${note.id}`,
        data: { targetTab: note.targetTab },
        silent: true,
      });
      return true;
    }
  } catch {
    // Fall back to direct constructor
  }

  try {
    const n = new window.Notification(note.title, {
      body: note.body,
      icon: '/favicon.svg',
      tag: `tukiosco-${note.id}`,
      silent: true,
    });
    window.setTimeout(() => n.close(), 6500);
    return true;
  } catch {
    // Expected on mobile Chrome without active SW or restricted frames
    return false;
  }
}

/**
 * Given the previous seen IDs set and the incoming notification list, returns
 * genuinely new unread items that arrived after initial hydration, and updates
 * the seen set in-place so reloads never spam popups.
 */
export function detectNewNotifications(
  incoming: AppNotification[],
  seenIds: Set<string>,
  hydrated: boolean
): AppNotification[] {
  if (!hydrated) {
    for (const item of incoming) {
      seenIds.add(item.id);
    }
    return [];
  }

  const freshUnread: AppNotification[] = [];
  for (const item of incoming) {
    if (!seenIds.has(item.id)) {
      seenIds.add(item.id);
      if (!item.read) {
        freshUnread.push(item);
      }
    }
  }
  return freshUnread;
}
