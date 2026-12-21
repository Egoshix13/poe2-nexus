import React from 'react';
import { BRAND } from '@poe2-nexus/shared';
import { AlertTriangle, Copy, ExternalLink, RefreshCw, X } from 'lucide-react';
import {
  copyClipboardText,
  hidePriceCheckWindow,
  hideToastWindow,
  openPoeUrl,
  subscribeOverlayVisibility,
  subscribeTauriEvent,
} from '../../lib/bridge';

interface State {
  error: Error | null;
  copied: boolean;
}

interface Props {
  children: React.ReactNode;
  inline?: boolean;
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, copied: false };

  static getDerivedStateFromError(error: Error): State {
    return { error, copied: false };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[PoE2 Nexus] Unhandled UI error:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    const msg = `${this.state.error.name}: ${this.state.error.message}`;
    const containerClass = this.props.inline
      ? 'flex h-full w-full items-center justify-center bg-[#111110] p-6 text-xs text-[#ece9e2]'
      : 'flex h-screen w-screen items-center justify-center bg-[#111110] p-6 text-xs text-[#ece9e2]';
    return (
      <div className={containerClass}>
        <div className="nx-card w-full max-w-lg border-[#d85c5c]/35 p-6">
          <div className="flex items-center gap-2.5 font-display text-sm font-semibold text-[#ece9e2]">
            <AlertTriangle className="h-4 w-4 text-[#d85c5c]" />
            {BRAND.displayName} — Recovery Mode
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-[#938e85]">
            An unexpected UI error occurred. Your local SQLite data, builds, and loot filters are
            completely safe.
          </p>
          <pre className="mt-3 max-h-32 overflow-auto rounded-md border border-[var(--nx-border)] bg-[#131311] p-3 font-mono-num text-[11px] text-[#f0b4b4]">
            {msg}
          </pre>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                this.props.inline ? this.setState({ error: null, copied: false }) : window.location.reload()
              }
              className="nx-btn-gold flex h-8 items-center gap-1.5 px-3.5 text-[12px]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {this.props.inline ? 'Retry view' : 'Reload app'}
            </button>
            <button
              type="button"
              onClick={() => {
                void copyClipboardText(`${BRAND.displayName} v${BRAND.version} — ${msg}`).catch(() => {});
                this.setState({ copied: true });
              }}
              className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[12px]"
            >
              <Copy className="h-3.5 w-3.5" />
              {this.state.copied ? 'Copied' : 'Copy error'}
            </button>
            <button
              type="button"
              onClick={() => void openPoeUrl(BRAND.discordUrl).catch(() => {})}
              className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[12px]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Discord support
            </button>
          </div>
        </div>
      </div>
    );
  }
}

interface SecondaryProps {
  mode: 'hud' | 'toast' | 'pricecheck';
  children: React.ReactNode;
}

interface SecondaryState {
  error: Error | null;
  retryCount: number;
  circuitOpen: boolean;
}

const MAX_AUTO_RETRIES = 3;
const RETRY_WINDOW_MS = 10_000;

/**
 * Compact, self-healing error boundary for transparent secondary overlay windows
 * so a render error never traps a giant Recovery Mode screen or click-through banner
 * over Path of Exile 2, and never permanently bricks toast notifications.
 */
export class SecondaryErrorBoundary extends React.Component<SecondaryProps, SecondaryState> {
  state: SecondaryState = { error: null, retryCount: 0, circuitOpen: false };
  private lastCrashAt = 0;
  private autoResetTimer: number | null = null;
  private unsubs: (() => void)[] = [];
  private disposed = false;

  static getDerivedStateFromError(error: Error): Partial<SecondaryState> {
    return { error };
  }

  private clearAutoResetTimer(): void {
    if (this.autoResetTimer !== null) {
      window.clearTimeout(this.autoResetTimer);
      this.autoResetTimer = null;
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[PoE2 Nexus:${this.props.mode}] Secondary window error:`, error, info.componentStack);
    const now = Date.now();
    const withinWindow = now - this.lastCrashAt <= RETRY_WINDOW_MS;
    const nextRetries = withinWindow ? this.state.retryCount + 1 : 1;
    this.lastCrashAt = now;
    const tripped = nextRetries > MAX_AUTO_RETRIES;

    this.setState({ retryCount: nextRetries, circuitOpen: tripped });
    this.clearAutoResetTimer();

    if (this.props.mode === 'toast') {
      void hideToastWindow().catch(() => {});
      if (!tripped) {
        // Auto-reset error state shortly after hiding so future toasts are never permanently bricked
        this.autoResetTimer = window.setTimeout(() => {
          this.autoResetTimer = null;
          if (!this.disposed) this.setState({ error: null });
        }, 350);
      }
      return;
    }

    if (this.props.mode === 'hud') {
      if (!tripped) {
        // Auto-recover locked/click-through HUD after short backoff
        this.autoResetTimer = window.setTimeout(() => {
          this.autoResetTimer = null;
          if (!this.disposed) this.setState({ error: null });
        }, 1200 * nextRetries);
      }
    }
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.state.error && this.props.mode === 'pricecheck') {
      e.preventDefault();
      this.setState({ error: null, retryCount: 0, circuitOpen: false });
      void hidePriceCheckWindow().catch(() => {});
    }
  };

  componentDidMount(): void {
    this.disposed = false;
    if (this.props.mode === 'pricecheck') {
      window.addEventListener('keydown', this.handleKeyDown);
    } else if (this.props.mode === 'hud') {
      void subscribeOverlayVisibility((payload) => {
        if (this.disposed || payload.label !== 'hud') return;
        if (payload.visible && (this.state.error || this.state.circuitOpen)) {
          this.clearAutoResetTimer();
          this.lastCrashAt = 0;
          this.setState({ error: null, retryCount: 0, circuitOpen: false });
        }
      })
        .then((fn) => {
          if (this.disposed) fn();
          else this.unsubs.push(fn);
        })
        .catch(() => {});
    } else if (this.props.mode === 'toast') {
      void subscribeTauriEvent('nexus://toast', () => {
        if (this.disposed) return;
        if (this.state.error && Date.now() - this.lastCrashAt > 2000) {
          this.clearAutoResetTimer();
          this.setState({ error: null, retryCount: 0, circuitOpen: false });
        }
      })
        .then((fn) => {
          if (this.disposed) fn();
          else this.unsubs.push(fn);
        })
        .catch(() => {});
    }
  }

  componentWillUnmount(): void {
    this.disposed = true;
    this.clearAutoResetTimer();
    if (this.props.mode === 'pricecheck') {
      window.removeEventListener('keydown', this.handleKeyDown);
    }
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    if (this.props.mode === 'toast') {
      return null;
    }

    const msg = `${this.state.error.name}: ${this.state.error.message}`;

    if (this.props.mode === 'hud') {
      // Collapse completely if circuit breaker trips so a locked click-through HUD never traps a banner over PoE2
      if (this.state.circuitOpen) {
        return null;
      }
      return (
        <div className="flex h-full w-full items-start justify-start p-1.5 select-none">
          <div className="flex w-full items-center justify-between gap-2 rounded-[10px] border border-[#d85c5c]/45 bg-[#141412]/95 px-3 py-2 text-[11px] text-[#ece9e2] shadow-xl">
            <span className="flex min-w-0 items-center gap-1.5 truncate text-[#f0b4b4]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#d85c5c]" />
              <span className="truncate">HUD recovering…</span>
            </span>
            <button
              type="button"
              onClick={() => {
                this.clearAutoResetTimer();
                this.setState({ error: null, retryCount: 0, circuitOpen: false });
              }}
              className="nx-btn shrink-0 px-2 py-0.5 text-[10px]"
            >
              Retry
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="flex h-screen w-screen flex-col overflow-hidden rounded-[10px] border border-[#d85c5c]/45 bg-[#141412]/98 p-4 text-xs text-[#ece9e2] shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-display text-[13px] font-semibold text-[#f0b4b4]">
            <AlertTriangle className="h-4 w-4 text-[#d85c5c]" />
            Price Check Recovery
          </span>
          <button
            type="button"
            aria-label="Close popup"
            onClick={() => {
              this.setState({ error: null });
              void hidePriceCheckWindow().catch(() => {});
            }}
            className="rounded-md p-1 text-[#938e85] hover:bg-[#232320] hover:text-[#ece9e2]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <pre className="mt-2.5 max-h-28 overflow-auto rounded-md border border-[var(--nx-border)] bg-[#111110] p-2.5 font-mono-num text-[10.5px] text-[#f0b4b4]">
          {msg}
        </pre>
        <div className="mt-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            className="nx-btn-gold flex h-7 items-center gap-1.5 px-3 text-[11px]"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
          <button
            type="button"
            onClick={() => {
              this.setState({ error: null });
              void hidePriceCheckWindow().catch(() => {});
            }}
            className="nx-btn h-7 px-3 text-[11px]"
          >
            Close (ESC)
          </button>
        </div>
      </div>
    );
  }
}
