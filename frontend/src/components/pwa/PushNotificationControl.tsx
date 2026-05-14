import { useEffect, useState } from 'react';
import { Bell, BellOff, Send } from 'lucide-react';
import { notificationsApi, type PushNotificationConfig } from '../../lib/api';
import {
  getExistingPushSubscription,
  isBrowserPushSupported,
  requestBrowserPushSubscription,
  unsubscribeBrowserPush,
} from '../../lib/pushNotifications';
import { useNotification } from '../../context/NotificationContext';

export function PushNotificationControl() {
  const { notify } = useNotification();
  const [config, setConfig] = useState<PushNotificationConfig | null>(null);
  const [supported] = useState(() => isBrowserPushSupported());
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() => (
    isBrowserPushSupported() ? Notification.permission : 'unsupported'
  ));
  const [subscribed, setSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    if (!supported) return () => {
      active = false;
    };

    const load = async () => {
      try {
        const [serverConfig, subscription] = await Promise.all([
          notificationsApi.pushConfig(),
          getExistingPushSubscription(),
        ]);
        if (!active) return;
        setConfig(serverConfig);
        setPermission(Notification.permission);
        setSubscribed(Boolean(subscription));
      } catch {
        if (active) setConfig(null);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [supported]);

  const enablePush = async () => {
    if (!config?.enabled || !config.public_key) {
      notify('warning', 'Push unavailable', 'Server push keys are not configured.');
      return;
    }

    setLoading(true);
    try {
      const payload = await requestBrowserPushSubscription(config.public_key);
      await notificationsApi.subscribePush(payload);
      setPermission(Notification.permission);
      setSubscribed(true);
      notify('success', 'Push enabled', 'Browser notifications are active for this device.');
    } catch (error) {
      setPermission(isBrowserPushSupported() ? Notification.permission : 'unsupported');
      notify('warning', 'Push not enabled', error instanceof Error ? error.message : 'Could not enable notifications.');
    } finally {
      setLoading(false);
    }
  };

  const disablePush = async () => {
    setLoading(true);
    try {
      const endpoint = await unsubscribeBrowserPush();
      await notificationsApi.unsubscribePush(endpoint ?? undefined);
      setSubscribed(false);
      notify('info', 'Push disabled', 'This device will no longer receive browser notifications.');
    } catch {
      notify('warning', 'Push update failed', 'Could not disable browser notifications for this device.');
    } finally {
      setLoading(false);
    }
  };

  const sendTest = async () => {
    setLoading(true);
    try {
      await notificationsApi.testPush();
      notify('success', 'Test sent', 'A push notification was queued for this device.');
    } catch {
      notify('warning', 'Test failed', 'Could not send a test push notification.');
    } finally {
      setLoading(false);
    }
  };

  if (!supported) {
    return (
      <div className="rounded-lg border border-arena-border/70 bg-arena-surface/40 px-3 py-2 text-xs text-slate-500">
        Browser push is not supported here.
      </div>
    );
  }

  if (config && !config.enabled) {
    return (
      <div className="rounded-lg border border-warning-500/25 bg-warning-500/10 px-3 py-2 text-xs text-warning-300">
        Push keys are not configured on the server.
      </div>
    );
  }

  const blocked = permission === 'denied';

  return (
    <div className="rounded-lg border border-arena-border/75 bg-arena-surface/45 px-3 py-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-white">Browser Push</p>
          <p className="text-2xs text-slate-500">
            {blocked ? 'Permission blocked in browser settings.' : subscribed ? 'Enabled on this device.' : 'Get alerts outside the app.'}
          </p>
        </div>
        <button
          type="button"
          onClick={subscribed ? disablePush : enablePush}
          disabled={loading || blocked}
          className="inline-flex items-center gap-1.5 rounded-md border border-arena-border px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:text-white hover:border-white/20 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {subscribed ? <BellOff size={13} /> : <Bell size={13} />}
          {loading ? 'Saving' : subscribed ? 'Disable' : 'Enable'}
        </button>
      </div>
      {subscribed && (
        <button
          type="button"
          onClick={sendTest}
          disabled={loading}
          className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300 hover:text-cyan-200 disabled:opacity-50"
        >
          <Send size={12} />
          Send test
        </button>
      )}
    </div>
  );
}
