import React, { useEffect, useState } from 'react';
import type { Locale } from '@poe2-nexus/shared';
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  installLatestUpdate,
  isTauriRuntime,
  openPoeUrl,
  subscribeTauriEvent,
  type ReleaseCheckResult,
  type UpdateProgressEvent,
} from '../../lib/bridge';

interface UpdateModalProps {
  open: boolean;
  releaseInfo: ReleaseCheckResult | null;
  locale: Locale;
  onClose: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  releaseInfo,
  locale,
  onClose,
}) => {
  const isFr = locale === 'fr';
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || installing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, installing, onClose]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    let unsub: (() => void) | null = null;
    void subscribeTauriEvent<UpdateProgressEvent>('nexus://update-progress', (ev) => {
      if (active && ev) setProgress(ev);
    }).then((fn) => {
      if (!active) fn();
      else unsub = fn;
    });
    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [open]);

  if (!open || !releaseInfo) return null;

  const canAutoInstall = Boolean(
    isTauriRuntime() &&
      releaseInfo.downloadUrl &&
      releaseInfo.downloadUrl.toLowerCase().endsWith('-setup.exe') &&
      releaseInfo.expectedSha256
  );

  const handleInstall = async () => {
    if (!releaseInfo.downloadUrl || !releaseInfo.expectedSha256) return;
    setError(null);
    setInstalling(true);
    setProgress({ stage: 'downloading', downloadedBytes: 0, totalBytes: releaseInfo.fileSizeBytes ?? 0, pct: 0 });
    try {
      await installLatestUpdate(
        releaseInfo.downloadUrl,
        releaseInfo.expectedSha256,
        releaseInfo.latestVersion
      );
    } catch (err) {
      setError(String(err));
      setInstalling(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (!installing && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isFr ? 'Mise à jour disponible' : 'Update Available'}
        className="w-full max-w-md rounded-[2px] border border-[#4ea87b]/35 bg-[#10131b] p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-[2px] border border-[#4ea87b]/40 bg-[#4ea87b]/15 text-[#8be9c0]">
              <ArrowUpCircle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold tracking-wider text-[#eceef0] uppercase">
                {isFr ? 'Mise à jour disponible' : 'Update Available'}
              </h2>
              <p className="font-mono-num text-[11px] text-[#8be9c0]">
                v{releaseInfo.currentVersion} → v{releaseInfo.latestVersion}
                {releaseInfo.fileSizeBytes ? ` · ${formatMb(releaseInfo.fileSizeBytes)}` : ''}
              </p>
            </div>
          </div>
          {!installing && (
            <button
              type="button"
              aria-label={isFr ? 'Fermer' : 'Close'}
              onClick={onClose}
              className="rounded-[2px] p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {releaseInfo.notes && (
          <div className="mt-4 max-h-40 overflow-y-auto rounded-[2px] border border-[#2a2f35] bg-[#0f1113] p-3 font-mono-num text-[10.5px] leading-relaxed whitespace-pre-wrap text-zinc-300">
            {releaseInfo.notes}
          </div>
        )}

        <div className="mt-3.5 flex items-center gap-2 rounded-[2px] border border-[#4ea87b]/25 bg-[#4ea87b]/[0.07] px-3 py-2 font-mono-num text-[10px] text-emerald-200">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#4ea87b]" />
          {releaseInfo.expectedSha256 ? (
            <span className="truncate">
              SHA-256 : {releaseInfo.expectedSha256.slice(0, 16)}…{releaseInfo.expectedSha256.slice(-8)}
            </span>
          ) : (
            <span>
              {isFr
                ? 'Empreinte SHA-256 absente — téléchargement manuel GitHub recommandé.'
                : 'SHA-256 digest unavailable — open GitHub release manually.'}
            </span>
          )}
        </div>

        {progress && installing && (
          <div className="mt-4 space-y-1.5">
            <div className="flex items-center justify-between font-mono-num text-[10.5px]">
              <span className="text-[#eceef0]">
                {progress.stage === 'verifying'
                  ? isFr
                    ? 'Vérification cryptographique SHA-256...'
                    : 'Verifying SHA-256 integrity...'
                  : progress.stage === 'launching'
                    ? isFr
                      ? 'Installation silencieuse & relance...'
                      : 'Installing silently & relaunching...'
                    : isFr
                      ? `Téléchargement... ${progress.pct}%`
                      : `Downloading... ${progress.pct}%`}
              </span>
              {progress.totalBytes > 0 && (
                <span className="text-zinc-400">
                  {formatMb(progress.downloadedBytes)} / {formatMb(progress.totalBytes)}
                </span>
              )}
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#4ea87b] to-[#7ce8b8] transition-all duration-200"
                style={{ width: `${Math.max(4, progress.pct)}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-[2px] border border-rose-500/35 bg-rose-950/30 px-3 py-2 font-mono-num text-[10.5px] text-rose-200">
            {error}
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void openPoeUrl(releaseInfo.releaseUrl)}
            className="flex h-8.5 items-center gap-1.5 rounded-[2px] border border-white/[0.1] bg-[#22262b] px-3 text-[11px] font-medium text-zinc-200 transition-colors hover:border-[#c94a38]/45 hover:text-[#eceef0]"
          >
            <span>GitHub</span>
            <ExternalLink className="h-3 w-3 opacity-70" />
          </button>

          {canAutoInstall && (
            <button
              type="button"
              disabled={installing}
              onClick={() => void handleInstall()}
              className="flex h-8.5 items-center gap-1.5 rounded-[2px] border border-[#4ea87b]/55 bg-[#4ea87b]/22 px-4 text-[11px] font-semibold text-emerald-100 transition-colors hover:bg-[#4ea87b]/32 disabled:opacity-60"
            >
              {progress?.stage === 'launching' ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>
                {installing
                  ? isFr
                    ? 'Installation...'
                    : 'Updating...'
                  : isFr
                    ? 'Mettre à jour & relancer'
                    : 'Update & Relaunch'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
