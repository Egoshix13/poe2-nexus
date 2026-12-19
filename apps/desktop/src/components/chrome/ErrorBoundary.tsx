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
      ? 'flex h-full w-full items-center justify-center bg-[#0b0c10] p-6 text-xs text-stone-200'
      : 'flex h-screen w-screen items-center justify-center bg-[#060608] p-6 text-xs text-stone-200';
    return (
      <div className={containerClass}>
        <div className="w-full max-w-lg border border-rose-500/40 bg-[#0b0a0c] p-6 shadow-2xl">
          <div className="flex items-center gap-2 font-display text-sm font-bold tracking-wider text-[#e4c580] uppercase">
            <AlertTriangle className="h-4 w-4 text-rose-400" />
            {BRAND.displayName} — Recovery Mode
          </div>
          <p className="mt-2 text-stone-400">
            An unexpected UI error occurred. Your local SQLite data, builds, and loot filters are
            completely safe.
          </p>
          <pre className="mt-3 max-h-32 overflow-auto border border-white/10 bg-[#060608] p-2.5 font-mono-num text-[10.5px] text-rose-200">
            {msg}
          </pre>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                this.props.inline ? this.setState({ error: null, copied: false }) : window.location.reload()
              }
              className="nx-btn-gold flex h-8 items-center gap-1.5 px-3.5 font-mono-num text-[10.5px] font-semibold uppercase"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {this.props.inline ? 'Retry View' : 'Reload App'}
            </button>
            <button
              type="button"
              onClick={() => {
                void copyClipboardText(`${BRAND.displayName} v${BRAND.version} — ${msg}`);
                this.setState({ copied: true });
              }}
              className="nx-btn flex h-8 items-center gap-1.5 px-3 font-mono-num text-[10.5px] uppercase"
            >
              <Copy className="h-3 w-3" />
              {this.state.copied ? 'Copied!' : 'Copy Error'}
            </button>
            <button
              type="button"
              onClick={() => void openPoeUrl(BRAND.discordUrl)}
              className="nx-btn flex h-8 items-center gap-1.5 px-3 font-mono-num text-[10.5px] uppercase"
            >
              <ExternalLink className="h-3 w-3" />
              Discord Support
            </button>
          </div>
        </div>
      </div>
    );
  }
}
