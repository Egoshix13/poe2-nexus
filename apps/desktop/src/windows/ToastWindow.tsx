import React, { useEffect, useState } from 'react';
import type { AlertNotification, AppSettings } from '@poe2-nexus/shared';
import { Flame, ShieldAlert, TrendingUp } from 'lucide-react';
import { hideToastWindow, loadSettings, subscribeTauriEvent } from '../lib/bridge';
import { playAlertChime } from '../lib/sound';

export const ToastWindow: React.FC = () => {
  const [toasts, setToasts] = useState<AlertNotification[]>([]);

  useEffect(() => {
    let soundEnabled = true;
    void loadSettings().then((s) => {
      soundEnabled = s.soundEnabled;
    });

    const unsubs: (() => void)[] = [];
    void subscribeTauriEvent<AppSettings>('nexus://settings-updated', (s) => {
      if (s) soundEnabled = s.soundEnabled;
    }).then((fn) => unsubs.push(fn));

    void subscribeTauriEvent<AlertNotification>('nexus://toast', (notif) => {
      if (!notif) return;
      if (soundEnabled) playAlertChime(notif.severity);
      setToasts((prev) => [notif, ...prev.filter((x) => x.id !== notif.id)].slice(0, 4));
      window.setTimeout(() => {
        setToasts((prev) => {
          const next = prev.filter((x) => x.id !== notif.id);
          if (next.length === 0) void hideToastWindow();
          return next;
        });
      }, 6500);
    }).then((fn) => unsubs.push(fn));

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, []);

  return (
    <div className="flex h-full w-full flex-col justify-end gap-2 p-2.5 select-none">
      {toasts.map((n) => (
        <div
          key={n.id}
          className={`border border-white/10 border-l-2 bg-[#09090b]/96 px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur-md ${
            n.severity === 'critical'
              ? 'border-l-[#d94848]'
              : n.severity === 'profit'
                ? 'border-l-[#3db885]'
                : 'border-l-[#c8a258]'
          }`}
        >
          <div className="flex items-center gap-2 font-display text-[11px] font-bold tracking-wider text-[#e4c580] uppercase">
            {n.kind === 'blood_moon' ? (
              <Flame className="h-3.5 w-3.5 text-[#d94848]" />
            ) : n.kind === 'price_alert' ? (
              <TrendingUp className="h-3.5 w-3.5 text-[#3db885]" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-[#c8a258]" />
            )}
            <span>{n.title}</span>
          </div>
          <p className="mt-1 text-[11px] text-stone-200">{n.message}</p>
        </div>
      ))}
    </div>
  );
};
