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
    let soundEnabled = true;
    const timers = new Map<string, number>();

    void loadSettings()
      .then((s) => {
        if (!disposed) soundEnabled = s.soundEnabled;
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
      if (s) soundEnabled = mergeSettings(s).soundEnabled;
    });

    register<AlertNotification>('nexus://toast', (notif) => {
      if (!notif) return;
      if (soundEnabled) playAlertChime(notif.severity);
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
          className={`rounded-lg border border-[var(--nx-border-strong)] border-l-2 bg-[#1a1a18]/96 px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur-md ${
            n.severity === 'critical'
              ? 'border-l-[#d85c5c]'
              : n.severity === 'profit'
                ? 'border-l-[#4eae80]'
                : n.severity === 'warning'
                  ? 'border-l-[#d69a47]'
                  : 'border-l-[#c99c5e]'
          }`}
        >
          <div className="flex items-center gap-2 text-[12px] font-semibold text-[#ece9e2]">
            {n.kind === 'blood_moon' ? (
              <Flame className="h-3.5 w-3.5 shrink-0 text-[#d85c5c]" />
            ) : n.kind === 'price_alert' ? (
              <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#4eae80]" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#c99c5e]" />
            )}
            <span>{n.title}</span>
          </div>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[#b5b0a6]">{n.message}</p>
        </div>
      ))}
    </div>
  );
};
