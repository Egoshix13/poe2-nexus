import React from 'react';
import { BRAND } from '@poe2-nexus/shared';
import { AlertTriangle, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { copyClipboardText, openPoeUrl } from '../../lib/bridge';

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
