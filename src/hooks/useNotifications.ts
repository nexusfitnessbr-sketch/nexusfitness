import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import type {
  CentralAreaKey,
  NotificationsFeedResponse,
  PlatformNotificationItem,
} from '../types/nexus';

export const NOTIFICATIONS_UPDATED_EVENT = 'nexus:notifications-updated';

export function emitNotificationsUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT));
  }
}

export function useNotifications() {
  const { user, authReady, getIdToken } = useAuth();
  const [notifications, setNotifications] = useState<PlatformNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [activeCategories, setActiveCategories] = useState<CentralAreaKey[]>([]);
  const [expiredCategories, setExpiredCategories] = useState<CentralAreaKey[]>([]);
  const [isVip, setIsVip] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    async (silent = false) => {
      if (!authReady) return;
      if (!user) {
        setNotifications([]);
        setUnreadCount(0);
        setActiveCategories([]);
        setExpiredCategories([]);
        setIsVip(false);
        setLoading(false);
        return;
      }

      if (!silent) setLoading(true);
      setError(null);
      try {
        const token = await getIdToken();
        if (!token) {
          setLoading(false);
          return;
        }
        const resp = await fetch('/api/notifications/mine', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const contentType = resp.headers.get('content-type') || '';
        if (!resp.ok || !contentType.includes('application/json')) {
          throw new Error('Não foi possível carregar as notificações.');
        }
        const data = (await resp.json()) as NotificationsFeedResponse;
        setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
        setUnreadCount(typeof data.unreadCount === 'number' ? data.unreadCount : 0);
        setActiveCategories(Array.isArray(data.activeCategories) ? data.activeCategories : []);
        setExpiredCategories(Array.isArray(data.expiredCategories) ? data.expiredCategories : []);
        setIsVip(Boolean(data.isVip));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao buscar notificações.');
      } finally {
        setLoading(false);
      }
    },
    [authReady, getIdToken, user]
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!user) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refresh(true);
      }
    };
    const onExternalUpdate = () => {
      void refresh(true);
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, onExternalUpdate);
    return () => {
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, onExternalUpdate);
    };
  }, [refresh, user]);

  const markAsRead = useCallback(
    async (id: string) => {
      if (!user) return;
      const target = notifications.find((n) => n.id === id);
      if (target?.read) return;

      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read: true, readAt: nowIso } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));

      try {
        const token = await getIdToken();
        if (!token) return;
        const resp = await fetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.ok) {
          emitNotificationsUpdated();
        }
      } catch {
        // Re-sync silently on error
        void refresh(true);
      }
    },
    [getIdToken, notifications, refresh, user]
  );

  const markAllAsRead = useCallback(async () => {
    if (!user || unreadCount === 0) return;
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((n) => (n.read ? n : { ...n, read: true, readAt: nowIso }))
    );
    setUnreadCount(0);

    try {
      const token = await getIdToken();
      if (!token) return;
      const resp = await fetch('/api/notifications/read-all', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        emitNotificationsUpdated();
      }
    } catch {
      void refresh(true);
    }
  }, [getIdToken, refresh, unreadCount, user]);

  return {
    notifications,
    unreadCount,
    activeCategories,
    expiredCategories,
    isVip,
    loading,
    error,
    refresh,
    markAsRead,
    markAllAsRead,
  };
}
