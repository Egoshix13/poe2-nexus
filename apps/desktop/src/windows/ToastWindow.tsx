import React, { useEffect, useState } from 'react';
import type { AlertNotification, AppSettings } from '@poe2-nexus/shared';
import { Flame, ShieldAlert, TrendingUp } from 'lucide-react';
import { hideToastWindow, loadSettings, mergeSettings, subscribeTauriEvent } from '../lib/bridge';
import { playAlertChime } from '../lib/sound';

export const ToastWindow: React.FC = () => {
  const [toasts, setToasts] = useState<AlertNotification[]>([]);
  const hadToastRef = React.useRef(false);

  useEffect(() => {
    if (toasts.length > 0) {
      hadToastRef.current = true;
    } else if (hadToastRef.current) {
      hadToastRef.current = false;
      void hideToastWindow().catch(() => {});
    }
  }, [toasts.length]);

  useEffect(() => {
    let disposed = false;
    let currentSettings = mergeSettings(null);
    const timers = new Map<string, number>();

    void loadSettings()
      .then((s) => {
        if (!disposed) currentSettings = s;
      })
      .catch(() => {});

    const unsubs: (() => void)[] = [];
    const register = <T,>(ev: string, fn: (payload: T) => void) => {
      void subscribeTauriEvent<T>(ev, fn)
        .then((unsub) => {
          if (disposed) unsub();
          else unsubs.push(unsub);
        })
        .catch(() => {});
    };

    register<Partial<AppSettings>>('nexus://settings-updated', (s) => {
      if (s) currentSettings = mergeSettings(s, currentSettings);
    });

    register<AlertNotification>('nexus://toast', (notif) => {
      if (!notif) return;
      if (currentSettings.soundEnabled) playAlertChime(notif.severity);
      setToasts((prev) => [notif, ...prev.filter((x) => x.id !== notif.id)].slice(0, 4));
      const existing = timers.get(notif.id);
      if (existing) window.clearTimeout(existing);
      const tId = window.setTimeout(() => {
        timers.delete(notif.id);
        setToasts((prev) => prev.filter((x) => x.id !== notif.id));
      }, 6500);
      timers.set(notif.id, tId);
    });

    return () => {
      disposed = true;
      timers.forEach((tId) => window.clearTimeout(tId));
      timers.clear();
      unsubs.forEach((fn) => fn());
    };
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex h-full w-full flex-col justify-end gap-2 p-2.5 select-none"
    >
      {toasts.map((n) => (
        <div
          key={n.id}
          className={`rounded-lg border border-line-strong border-l-2 bg-surface/96 px-3.5 py-2.5 text-body shadow-2xl backdrop-blur-md ${
            n.severity === 'critical'
              ? 'border-l-loss'
              : n.severity === 'profit'
                ? 'border-l-gain'
                : n.severity === 'warning'
                  ? 'border-l-warn'
                  : 'border-l-accent'
          }`}
        >
          <div className="flex items-center gap-2 text-lead font-semibold text-ink">
            {n.kind === 'blood_moon' ? (
              <Flame className="h-3.5 w-3.5 shrink-0 text-loss" />
            ) : n.kind === 'price_alert' ? (
              <TrendingUp className="h-3.5 w-3.5 shrink-0 text-gain" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-accent" />
            )}
            <span>{n.title}</span>
          </div>
          <p className="mt-1 text-body leading-relaxed text-ink-2">{n.message}</p>
        </div>
      ))}
    </div>
  );
};
