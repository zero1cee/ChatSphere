import type { NotificationDTO } from '@chatsphere/shared';

const DESKTOP_ALERTS_KEY = 'chatsphere.desktopNotifications';

export function isConversationMuted(mutedUntil: string | null | undefined): boolean {
  if (!mutedUntil) {
    return false;
  }

  return new Date(mutedUntil).getTime() > Date.now();
}

export function formatMutedLabel(mutedUntil: string | null | undefined): string | null {
  if (!isConversationMuted(mutedUntil) || !mutedUntil) {
    return null;
  }

  const date = new Date(mutedUntil);
  if (date.getUTCFullYear() >= 9000) {
    return 'Muted until you turn it back on';
  }

  return `Muted until ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

export function supportsDesktopNotifications(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isDesktopNotificationsEnabled(): boolean {
  if (!supportsDesktopNotifications() || Notification.permission !== 'granted') {
    return false;
  }

  try {
    return window.localStorage.getItem(DESKTOP_ALERTS_KEY) === 'true';
  } catch {
    return false;
  }
}

export async function setDesktopNotificationsEnabled(enabled: boolean): Promise<boolean> {
  if (!supportsDesktopNotifications()) {
    return false;
  }

  if (!enabled) {
    try {
      window.localStorage.setItem(DESKTOP_ALERTS_KEY, 'false');
    } catch {
      // Ignore storage failures.
    }
    return false;
  }

  const permission =
    Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();

  const active = permission === 'granted';
  try {
    window.localStorage.setItem(DESKTOP_ALERTS_KEY, active ? 'true' : 'false');
  } catch {
    // Ignore storage failures.
  }

  return active;
}

function describeNotification(notification: NotificationDTO): { title: string; body: string } {
  const payload = notification.payload;

  switch (notification.type) {
    case 'MESSAGE':
      return {
        title: payload.conversationTitle || payload.actorName || 'ChatSphere',
        body: payload.actorName
          ? `${payload.actorName}: ${payload.preview ?? 'Sent an attachment'}`
          : (payload.preview ?? 'New message'),
      };
    case 'GROUP_ADDED':
      return {
        title: payload.conversationTitle ?? 'Group update',
        body: `${payload.actorName ?? 'Someone'} added you to the group.`,
      };
    case 'GROUP_REMOVED':
      return {
        title: payload.conversationTitle ?? 'Group update',
        body: `${payload.actorName ?? 'An admin'} removed you from the group.`,
      };
    case 'GROUP_ROLE_CHANGED':
      return {
        title: payload.conversationTitle ?? 'Group update',
        body: payload.role
          ? `Your role changed to ${payload.role.toLowerCase()}.`
          : 'Your group role changed.',
      };
    default:
      return { title: 'ChatSphere', body: 'New notification' };
  }
}

export function showDesktopNotification(
  notification: NotificationDTO,
  onSelect: (conversationId: string) => void,
): void {
  if (!isDesktopNotificationsEnabled() || document.visibilityState === 'visible') {
    return;
  }

  const { title, body } = describeNotification(notification);
  const instance = new Notification(title, {
    body,
    tag: notification.conversationId ?? notification.id,
  });

  instance.onclick = () => {
    window.focus();
    instance.close();
    if (notification.conversationId) {
      onSelect(notification.conversationId);
    }
  };
}
