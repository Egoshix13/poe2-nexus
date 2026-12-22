import React, { useEffect, useRef, useState } from 'react';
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
import { useDialogFocus } from '../../hooks/useDialogFocus';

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
  const mountedRef = useRef(true);
  const unlockTimerRef = useRef<number | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(open && Boolean(releaseInfo), dialogRef);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (unlockTimerRef.current !== null) window.clearTimeout(unlockTimerRef.current);
    };
  }, []);

  // Reset transient state & clear unlock timer whenever modal opens/closes or target release changes
  useEffect(() => {
    if (unlockTimerRef.current !== null) {
      window.clearTimeout(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
    setInstalling(false);
    setProgress(null);
    setError(null);
  }, [open, releaseInfo?.latestVersion]);

  useEffect(() => {
    if (!open || installing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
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
    })
      .then((fn) => {
        if (!active) fn();
        else unsub = fn;
      })
      .catch(() => {});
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
    setProgress({
      stage: 'downloading',
      downloadedBytes: 0,
      totalBytes: releaseInfo.fileSizeBytes ?? 0,
      pct: 0,
    });
    try {
      await installLatestUpdate(
        releaseInfo.downloadUrl,
        releaseInfo.expectedSha256,
        releaseInfo.latestVersion
      );
      // If the installer launched asynchronously or UAC was cancelled without killing the process,
      // unlock the modal cleanly after a brief pause so the user is never trapped.
      if (!mountedRef.current) return;
      if (unlockTimerRef.current !== null) window.clearTimeout(unlockTimerRef.current);
      unlockTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setInstalling(false);
        unlockTimerRef.current = null;
      }, 3000);
    } catch (err) {
      if (mountedRef.current) {
        setError(String(err));
        setInstalling(false);
      }
    }
  };

  const clampedPct = progress
    ? Math.min(100, Math.max(4, Number.isFinite(progress.pct) ? progress.pct : 0))
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (!installing && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={isFr ? 'Mise à jour disponible' : 'Update Available'}
        className="nx-card w-full max-w-md border-gain/30 bg-surface p-5 outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-gain/30 bg-gain/14 text-gain-hi">
              <ArrowUpCircle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-title font-semibold text-ink">
                {isFr ? 'Mise à jour disponible' : 'Update available'}
              </h2>
              <p className="font-mono-num text-body text-gain-hi">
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
              className="rounded-md p-1.5 text-ink-3 transition-colors hover:bg-raised hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {releaseInfo.notes && (
          <div className="mt-4 max-h-40 overflow-y-auto rounded-lg border border-line bg-inset p-3 text-body leading-relaxed whitespace-pre-wrap text-ink-2">
            {releaseInfo.notes}
          </div>
        )}

        <div className="mt-3.5 flex items-center gap-2 rounded-md border border-gain/25 bg-gain/[0.08] px-3 py-2 text-body text-gain-hi">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-gain" />
          {releaseInfo.expectedSha256 ? (
            <span className="truncate font-mono-num">
              SHA-256: {releaseInfo.expectedSha256.slice(0, 16)}…{releaseInfo.expectedSha256.slice(-8)}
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
            <div className="flex items-center justify-between text-body">
              <span className="text-ink">
                {progress.stage === 'verifying'
                  ? isFr
                    ? 'Vérification SHA-256...'
                    : 'Verifying SHA-256 integrity...'
                  : progress.stage === 'launching'
                    ? isFr
                      ? 'Installation silencieuse et relance...'
                      : 'Installing silently and relaunching...'
                    : isFr
                      ? `Téléchargement… ${Math.min(100, Math.round(progress.pct))}%`
                      : `Downloading… ${Math.min(100, Math.round(progress.pct))}%`}
              </span>
              {progress.totalBytes > 0 && (
                <span className="font-mono-num text-body text-ink-3">
                  {formatMb(progress.downloadedBytes)} / {formatMb(progress.totalBytes)}
                </span>
              )}
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-gain transition-all duration-200"
                style={{ width: `${clampedPct}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-md border border-loss/35 bg-loss/12 px-3 py-2 text-body text-loss-hi">
            {error}
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void openPoeUrl(releaseInfo.releaseUrl).catch(() => {})}
            className="nx-btn flex h-8.5 items-center gap-1.5 px-3 text-lead"
          >
            <span>GitHub</span>
            <ExternalLink className="h-3 w-3 opacity-70" />
          </button>

          {canAutoInstall && (
            <button
              type="button"
              disabled={installing}
              onClick={() => void handleInstall()}
              className="flex h-8.5 items-center gap-1.5 rounded-md border border-gain/50 bg-gain px-4 text-lead font-semibold text-accent-ink transition-colors hover:bg-gain-hi disabled:opacity-55"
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
                    ? 'Mettre à jour et relancer'
                    : 'Update & relaunch'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
