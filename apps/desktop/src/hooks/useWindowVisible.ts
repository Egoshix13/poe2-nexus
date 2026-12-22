import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isTauriRuntime, subscribeOverlayVisibility } from '../lib/bridge';

/**
 * Tracks whether the current desktop window is actually visible on screen.
 *
 * In WebView2 on Windows, `document.hidden` stays `false` when the main window is
 * hidden to tray or minimized. Rust emits `nexus://overlay-visibility` (`{ label?, visible }`)
 * for `main`, `overlay`, and `hud` whenever visibility transitions occur.
 * Falls back to `document.visibilitychange` in browser dev mode.
 */
export function useWindowVisible(initialVisible = true): boolean {
  const [visible, setVisible] = useState<boolean>(() => {
    if (!initialVisible) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    return true;
  });

  useEffect(() => {
    let disposed = false;
    let unsub: (() => void) | null = null;

    if (isTauriRuntime()) {
      let currentLabel: string | null = null;
      try {
        currentLabel = getCurrentWindow().label;
      } catch {
        currentLabel = null;
      }

      void subscribeOverlayVisibility((payload) => {
        if (disposed || !payload || typeof payload.visible !== 'boolean') return;
        if (payload.label && currentLabel && payload.label !== currentLabel) return;
        setVisible(payload.visible);
      })
        .then((fn) => {
          if (disposed) fn();
          else unsub = fn;
        })
        .catch(() => {});
    }

    const onVisibilityChange = () => {
      if (disposed) return;
      if (!isTauriRuntime()) {
        setVisible(!document.hidden);
      } else if (document.hidden) {
        setVisible(false);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      disposed = true;
      if (unsub) unsub();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  return visible;
}
