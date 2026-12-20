import React, { useEffect, useState } from 'react';
import {
  ALVA_LEAGUES,
  BRAND,
  COW_LEAGUES,
  SUPPORTED_TRADE2_LOCALES,
  getDictionary,
  type AlvaLeague,
  type AppSettings,
  type CoWLeague,
  type CurrencyRef,
  type Locale,
  type Trade2Locale,
} from '@poe2-nexus/shared';
import {
  AlertTriangle,
  ArrowUpCircle,
  Bug,
  Check,
  Copy,
  ExternalLink,
  FolderSearch,
  Heart,
  RefreshCw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import {
  checkLatestRelease,
  copyClipboardText,
  detectPob2Info,
  detectPoe2Paths,
  openPoeUrl,
  testWorkerConnection,
  type DetectedPoe2Paths,
  type Pob2InstallInfoPayload,
  type ReleaseCheckResult,
} from '../../lib/bridge';

interface SettingsViewProps {
  settings: AppSettings;
  onSave: (next: AppSettings) => Promise<string[]>;
  releaseInfo?: ReleaseCheckResult | null;
  onReleaseInfoUpdate?: (info: ReleaseCheckResult) => void;
  onOpenUpdateModal?: () => void;
}

function validateWorkerUrlInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 256) {
    return 'Worker URL exceeds maximum length (256).';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) {
      return 'URL must not contain embedded credentials.';
    }
    if (parsed.search || parsed.hash || (parsed.pathname && parsed.pathname !== '/')) {
      return 'Worker URL must be a base origin without path, query, or fragment.';
    }
    const isLocal =
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '::1' ||
      parsed.hostname === '[::1]';
    if (parsed.protocol === 'https:') return null;
    if (parsed.protocol === 'http:' && isLocal) return null;
    return 'Only HTTPS URLs (or http://localhost / http://127.0.0.1 for dev) are permitted.';
  } catch {
    return 'Invalid URL syntax.';
  }
}

function validateHotkeyCombo(combo: string): boolean {
  const trimmed = combo.trim();
  if (!trimmed) return true; // empty = disabled
  const parts = trimmed.split('+').map((p) => p.trim().toLowerCase()).filter(Boolean);
  if (parts.length < 2) return false;
  const modifiers = new Set(['alt', 'ctrl', 'control', 'shift', 'super', 'cmd', 'command', 'meta']);
  const finalKey = parts[parts.length - 1];
  if (modifiers.has(finalKey)) return false;
  return parts.slice(0, -1).some((p) => modifiers.has(p));
}

function validatePob2PathInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[\x00-\x1f;]/.test(trimmed)) return 'Path contains forbidden characters.';
  if (/^\\\\|^\/\/|^\\\\\?\\|^\\\\\.\\/.test(trimmed)) {
    return 'Network (UNC) and device paths are not allowed for PoB2.';
  }
  return null;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onSave,
  releaseInfo,
  onReleaseInfoUpdate,
  onOpenUpdateModal,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const lastSettingsRef = React.useRef<AppSettings>(settings);
  const [savedFlash, setSavedFlash] = useState(false);
  const [saveWarnings, setSaveWarnings] = useState<string[]>([]);
  const [workerTest, setWorkerTest] = useState<{
    status: 'idle' | 'testing' | 'ok' | 'err';
    detail?: string;
  }>({ status: 'idle' });
  const [detectedPaths, setDetectedPaths] = useState<DetectedPoe2Paths | null>(null);
  const [detectedPob2, setDetectedPob2] = useState<Pob2InstallInfoPayload | null>(null);
  const [updateCheckState, setUpdateCheckState] = useState<{
    status: 'idle' | 'checking' | 'ok' | 'err';
    info?: ReleaseCheckResult;
  }>(() => (releaseInfo ? { status: 'ok', info: releaseInfo } : { status: 'idle' }));
  const [diagCopied, setDiagCopied] = useState(false);

  useEffect(() => {
    if (releaseInfo) {
      setUpdateCheckState({ status: 'ok', info: releaseInfo });
    }
  }, [releaseInfo]);

  const handleCheckUpdates = async () => {
    setUpdateCheckState({ status: 'checking', info: updateCheckState.info });
    try {
      const info = await checkLatestRelease();
      setUpdateCheckState({ status: 'ok', info });
      onReleaseInfoUpdate?.(info);
    } catch {
      setUpdateCheckState({ status: 'err', info: updateCheckState.info });
    }
  };

  const handleCopyDiagnostics = async () => {
    const diagLines = [
      `App: ${BRAND.displayName} v${BRAND.version}`,
      `Locale: ${draft.locale}`,
      `War League: ${draft.defaultWarLeague} | Alva League: ${draft.defaultAlvaLeague}`,
      `Worker Configured: ${draft.workerUrl.trim() ? 'yes' : 'no (Direct GGG)'}`,
      `PoE2 Docs Detected: ${detectedPaths ? (detectedPaths.docsExists ? 'yes' : 'no') : 'unknown'}`,
      `Client.txt Detected: ${detectedPaths ? (detectedPaths.clientLogPath ? 'yes' : 'no') : 'unknown'}`,
      `Viewport: ${window.innerWidth}x${window.innerHeight} @ ${window.devicePixelRatio || 1}x`,
    ].join('\n');
    await copyClipboardText(diagLines).catch(() => {});
    setDiagCopied(true);
    setTimeout(() => setDiagCopied(false), 1800);
  };

  const bugReportUrl = `${BRAND.issuesUrl}?template=bug_report.yml&title=${encodeURIComponent(
    `[v${BRAND.version}] `
  )}`;

  useEffect(() => {
    const prev = lastSettingsRef.current;
    lastSettingsRef.current = settings;
    // Only sync fields the user hasn't locally modified (prevents HUD drag/quick-toggle from wiping form edits)
    setDraft((cur) => {
      const isClean = JSON.stringify(cur) === JSON.stringify(prev);
      if (isClean) return settings;
      return {
        ...cur,
        hud:
          cur.hud.x === prev.hud.x && cur.hud.y === prev.hud.y && cur.hud.enabled === prev.hud.enabled
            ? { ...cur.hud, x: settings.hud.x, y: settings.hud.y, enabled: settings.hud.enabled }
            : cur.hud,
      };
    });
  }, [settings]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void detectPoe2Paths(draft.poe2DocsPath, draft.clientLogPath)
        .then((res) => {
          if (active) setDetectedPaths(res);
        })
        .catch(() => {
          if (active) setDetectedPaths(null);
        });
      void detectPob2Info()
        .then((res) => {
          if (active) setDetectedPob2(res);
        })
        .catch(() => {
          if (active) setDetectedPob2(null);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [draft.poe2DocsPath, draft.clientLogPath, draft.pob2InstallDir, draft.pob2BuildsPath]);

  const t = getDictionary(draft.locale);
  const urlValidationError = validateWorkerUrlInput(draft.workerUrl);

  const handleSave = async () => {
    const warnings: string[] = [];
    if (urlValidationError) {
      setSaveWarnings([urlValidationError]);
      return;
    }
    const pobInstallErr = validatePob2PathInput(draft.pob2InstallDir || '');
    const pobBuildsErr = validatePob2PathInput(draft.pob2BuildsPath || '');
    if (pobInstallErr) {
      setSaveWarnings([pobInstallErr]);
      return;
    }
    if (pobBuildsErr) {
      setSaveWarnings([pobBuildsErr]);
      return;
    }
    for (const [k, combo] of Object.entries(draft.hotkeys)) {
      if (!validateHotkeyCombo(combo)) {
        warnings.push(`Hotkey "${k}" (${combo}) rejected: must include Alt/Ctrl/Shift/Super plus a main key.`);
      }
    }
    if (warnings.length > 0) {
      setSaveWarnings(warnings);
      return;
    }
    const normalizedDraft: AppSettings = {
      ...draft,
      workerUrl: draft.workerUrl.trim(),
      pob2InstallDir: (draft.pob2InstallDir || '').trim(),
      pob2BuildsPath: (draft.pob2BuildsPath || '').trim(),
      upgradeBudgetDivine: Math.max(0.1, Math.min(1000, Number.isFinite(draft.upgradeBudgetDivine) ? (draft.upgradeBudgetDivine ?? 2) : 2)),
    };

    try {
      const backendWarnings = await onSave(normalizedDraft);
      setDraft(normalizedDraft);
      setSaveWarnings(backendWarnings);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1800);
      void detectPob2Info()
        .then((res) => setDetectedPob2(res))
        .catch(() => {});
    } catch (err) {
      setSaveWarnings([String(err)]);
    }
  };

  const handleTestWorker = async () => {
    if (!draft.workerUrl.trim()) {
      setWorkerTest({ status: 'err', detail: t.settings.workerOffline });
      return;
    }
    if (urlValidationError) {
      setWorkerTest({ status: 'err', detail: urlValidationError });
      return;
    }
    setWorkerTest({ status: 'testing' });
    const res = await testWorkerConnection(draft.workerUrl);
    setWorkerTest({
      status: res.ok ? 'ok' : 'err',
      detail: res.ok
        ? `${t.settings.workerOk} (${res.detail})`
        : `${t.settings.workerOffline}: ${res.detail}`,
    });
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#111315] text-xs">
      {/* Clean Header Bar */}
      <div className="flex h-[52px] shrink-0 items-center justify-between border-b border-[#2a2f35] bg-[#16191c]/85 px-6">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-sm font-bold tracking-[0.1em] text-[#eceef0] uppercase">
            {t.settings.title}
          </h1>
          <span className="hidden text-[11.5px] text-zinc-400 md:inline">{t.settings.subtitle}</span>
        </div>
        <button
          type="button"
          onClick={handleSave}
          className="nx-btn-gold flex h-8 items-center gap-1.5 px-4 text-[11px] font-semibold tracking-wider uppercase"
        >
          {savedFlash ? (
            <Check className="h-3.5 w-3.5 text-[#4ea87b]" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          {savedFlash ? t.settings.saved : t.settings.save}
        </button>
      </div>

      {saveWarnings.length > 0 && (
        <div className="mx-auto mt-3 w-full max-w-5xl rounded-[2px] border border-amber-500/40 bg-[#1e1917] px-4 py-2.5 text-[11px] text-amber-200">
          {saveWarnings.map((w, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#d4933b]" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Breathable Floating Rounded Cards */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto grid max-w-5xl grid-cols-1 gap-4 lg:grid-cols-2">
          {/* General & Defaults */}
          <section className="space-y-4 rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-5">
            <h2 className="font-mono-num text-[10.5px] font-semibold tracking-[0.12em] text-[#d8dee4] uppercase">
              {t.settings.general}
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-zinc-400">{t.settings.language}</span>
                <select
                  value={draft.locale}
                  onChange={(e) => setDraft({ ...draft, locale: e.target.value as Locale })}
                  className="nx-select h-8 w-full px-2.5 text-xs"
                >
                  <option value="en">English (Default)</option>
                  <option value="fr">Français</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-zinc-400">{t.settings.defaultCurrency}</span>
                <select
                  value={draft.defaultCurrencyRef}
                  onChange={(e) =>
                    setDraft({ ...draft, defaultCurrencyRef: e.target.value as CurrencyRef })
                  }
                  className="nx-select h-8 w-full px-2.5 text-xs"
                >
                  <option value="divine">Divine Orb</option>
                  <option value="exalted">Exalted Orb</option>
                  <option value="chaos">Chaos Orb</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-zinc-400">{t.settings.defaultWarLeague}</span>
                <select
                  value={draft.defaultWarLeague}
                  onChange={(e) =>
                    setDraft({ ...draft, defaultWarLeague: e.target.value as CoWLeague })
                  }
                  className="nx-select h-8 w-full px-2.5 text-xs"
                >
                  {COW_LEAGUES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-zinc-400">{t.settings.defaultAlvaLeague}</span>
                <select
                  value={draft.defaultAlvaLeague}
                  onChange={(e) =>
                    setDraft({ ...draft, defaultAlvaLeague: e.target.value as AlvaLeague })
                  }
                  className="nx-select h-8 w-full px-2.5 text-xs"
                >
                  {ALVA_LEAGUES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {/* Cloudflare Worker Collector */}
          <section className="space-y-4 rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-5">
            <h2 className="font-mono-num text-[10.5px] font-semibold tracking-[0.12em] text-[#d8dee4] uppercase">
              {t.settings.cloudSection}
            </h2>

            <label className="block space-y-1">
              <span className="text-[11px] text-zinc-400">{t.settings.workerUrlLabel}</span>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  value={draft.workerUrl}
                  onChange={(e) => setDraft({ ...draft, workerUrl: e.target.value })}
                  placeholder={t.settings.workerUrlPlaceholder}
                  className="nx-input h-8 flex-1 px-2.5 font-mono-num text-[11px] placeholder:text-zinc-600"
                />
                <button
                  type="button"
                  onClick={handleTestWorker}
                  className="nx-btn-gold h-8 px-3 text-[10px] font-semibold tracking-wider uppercase"
                >
                  {t.settings.testWorker}
                </button>
              </div>
            </label>

            {urlValidationError && (
              <div className="border-l-2 border-l-[#d94c3d] bg-[#d94c3d]/10 px-3 py-1.5 font-mono-num text-[11px] text-rose-200">
                {urlValidationError}
              </div>
            )}

            {workerTest.status !== 'idle' && (
              <div
                className={`border-l-2 px-3 py-2 font-mono-num text-[11px] ${
                  workerTest.status === 'ok'
                    ? 'border-l-[#4ea87b] bg-[#4ea87b]/10 text-[#4ea87b]'
                    : workerTest.status === 'testing'
                      ? 'border-l-stone-500 bg-white/5 text-zinc-300'
                      : 'border-l-[#d94c3d] bg-[#d94c3d]/12 text-rose-200'
                }`}
              >
                {workerTest.status === 'testing' ? 'PINGING WORKER...' : workerTest.detail}
              </div>
            )}

            <div className="rounded-[2px] border border-[#4ea87b]/25 bg-[#4ea87b]/[0.06] p-3.5">
              <div className="flex items-center gap-2 font-mono-num text-[10px] font-semibold tracking-wider text-[#4ea87b] uppercase">
                <ShieldCheck className="h-3.5 w-3.5" />
                {t.settings.tosTitle}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-300">{t.settings.tosBody}</p>
            </div>

            {/* Trade2 50% Soft Rate-Limit Budget, Extra Locales & Upgrade Budget */}
            <div className="space-y-3 rounded-[2px] border border-[#2a2f35] bg-[#0f1113] p-3.5">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-200">
                  {draft.locale === 'fr'
                    ? 'Plafond Trade2 à 50 % (garde 50 % libre pour le navigateur)'
                    : 'Soft-cap Trade2 at 50% rate limit (keeps browser snappy)'}
                </span>
                <input
                  type="checkbox"
                  checked={draft.respectHalfRateLimit ?? true}
                  onChange={(e) =>
                    setDraft({ ...draft, respectHalfRateLimit: e.target.checked })
                  }
                  className="h-3.5 w-3.5 accent-[#c94a38]"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-300">
                  {draft.locale === 'fr'
                    ? 'Budget upgrade par défaut (Build Planner / Alva)'
                    : 'Default upgrade budget (Build Planner / Alva)'}
                </span>
                <label className="flex items-center gap-1.5 rounded-[2px] border border-[#323840] bg-[#1a1d21] px-2 py-1 font-mono-num text-[11px]">
                  <input
                    type="number"
                    min={0.1}
                    max={1000}
                    step={0.5}
                    value={draft.upgradeBudgetDivine ?? 2}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') return;
                      const v = Number(raw);
                      if (Number.isFinite(v)) {
                        setDraft({
                          ...draft,
                          upgradeBudgetDivine: Math.max(0.1, Math.min(1000, v)),
                        });
                      }
                    }}
                    className="w-14 bg-transparent text-right font-semibold text-[#eceef0] outline-none"
                  />
                  <span className="text-[#d8dee4]">Div</span>
                </label>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[10.5px] text-zinc-400">
                  {draft.locale === 'fr'
                    ? 'Langues client Trade2 supplémentaires (EN + FR toujours actifs)'
                    : 'Extra Trade2 client stat languages (EN + FR always active)'}
                </span>
                <div className="flex flex-wrap gap-2">
                  {(['de', 'es', 'ru', 'pt', 'ko'] as Trade2Locale[]).map((loc) => {
                    const current = Array.isArray(draft.tradeStatsLocales)
                      ? draft.tradeStatsLocales
                      : ['en', 'fr'];
                    const checked = current.includes(loc);
                    const cfg = SUPPORTED_TRADE2_LOCALES[loc];
                    return (
                      <label
                        key={loc}
                        title={
                          cfg.regionalHostVerified
                            ? cfg.statsUrl
                            : 'Routes to EN host (ko regional host unreachable on global DNS)'
                        }
                        className={`flex cursor-pointer items-center gap-1.5 rounded-[2px] border px-2 py-1 font-mono-num text-[10px] ${
                          checked
                            ? 'border-[#c94a38]/50 bg-[#c94a38]/15 text-[#eceef0]'
                            : 'border-[#323840] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = new Set<Trade2Locale>(['en', 'fr', ...(current as Trade2Locale[])]);
                            if (e.target.checked) next.add(loc);
                            else next.delete(loc);
                            setDraft({ ...draft, tradeStatsLocales: Array.from(next) });
                          }}
                          className="h-3 w-3 accent-[#c94a38]"
                        />
                        <span className="uppercase">{loc}</span>
                        {!cfg.regionalHostVerified && (
                          <span className="text-[8.5px] text-amber-300/80">(EN)</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Hotkeys & Overlay */}
          <section className="space-y-4 rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-mono-num text-[10px] font-semibold tracking-[0.14em] text-[#d8dee4] uppercase">
                {t.settings.overlaySection}
              </h2>
              <span className="text-[10px] text-zinc-500">{t.settings.hotkeyRuleHint}</span>
            </div>

            <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {(
                [
                  ['toggleOverlay', t.settings.hotkeyToggleOverlay],
                  ['openWarMap', t.settings.hotkeyWarMap],
                  ['openAlva', t.settings.hotkeyAlva],
                  ['priceCheck', t.settings.hotkeyPriceCheck],
                  ['toggleHud', t.settings.hotkeyHud],
                ] as const
              ).map(([key, label]) => {
                const valid = validateHotkeyCombo(draft.hotkeys[key]);
                return (
                  <label key={key} className="flex h-full flex-col justify-between space-y-1">
                    <span className="text-[10px] leading-tight tracking-wider text-zinc-500 uppercase">
                      {label}
                    </span>
                    <input
                      type="text"
                      value={draft.hotkeys[key]}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          hotkeys: { ...draft.hotkeys, [key]: e.target.value },
                        })
                      }
                      className={`nx-input h-8 w-full px-2.5 font-mono-num text-xs ${
                        valid ? 'text-[#e6e8ea]' : 'border-[#d94c3d] text-rose-300'
                      }`}
                    />
                  </label>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-4 pt-1 md:grid-cols-2">
              <div className="space-y-3 rounded-[2px] border border-[#2a2f35] bg-[#0f1113] p-4">
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-zinc-200">{t.settings.hudEnabled}</span>
                  <input
                    type="checkbox"
                    checked={draft.hud.enabled}
                    onChange={(e) =>
                      setDraft({ ...draft, hud: { ...draft.hud, enabled: e.target.checked } })
                    }
                    className="h-3.5 w-3.5 accent-[#c94a38]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-zinc-200">{t.settings.hudLocked}</span>
                  <input
                    type="checkbox"
                    checked={draft.hud.locked}
                    onChange={(e) =>
                      setDraft({ ...draft, hud: { ...draft.hud, locked: e.target.checked } })
                    }
                    className="h-3.5 w-3.5 accent-[#c94a38]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-zinc-200">{t.settings.hudShowSessionTimer}</span>
                  <input
                    type="checkbox"
                    checked={draft.hud.showSessionTimer ?? true}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        hud: { ...draft.hud, showSessionTimer: e.target.checked },
                      })
                    }
                    className="h-3.5 w-3.5 accent-[#c94a38]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-zinc-200">{t.settings.hudShowFactions}</span>
                  <input
                    type="checkbox"
                    checked={draft.hud.showFactions ?? true}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        hud: { ...draft.hud, showFactions: e.target.checked },
                      })
                    }
                    className="h-3.5 w-3.5 accent-[#c94a38]"
                  />
                </label>
                <label className="block space-y-1.5 pt-1">
                  <div className="flex justify-between font-mono-num text-[10px] text-zinc-400">
                    <span>{t.settings.hudOpacity}</span>
                    <span className="text-[#e6e8ea]">{Math.round(draft.hud.opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={1}
                    step={0.05}
                    value={draft.hud.opacity}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        hud: { ...draft.hud, opacity: Number(e.target.value) },
                      })
                    }
                    className="nx-range w-full"
                  />
                </label>
              </div>

              <div className="space-y-3 rounded-[2px] border border-[#2a2f35] bg-[#0f1113] p-4">
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-zinc-200">{t.settings.toastsEnabled}</span>
                  <input
                    type="checkbox"
                    checked={draft.toastsEnabled}
                    onChange={(e) => setDraft({ ...draft, toastsEnabled: e.target.checked })}
                    className="h-3.5 w-3.5 accent-[#c94a38]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-zinc-200">{t.settings.soundEnabled}</span>
                  <input
                    type="checkbox"
                    checked={draft.soundEnabled}
                    onChange={(e) => setDraft({ ...draft, soundEnabled: e.target.checked })}
                    className="h-3.5 w-3.5 accent-[#c94a38]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-zinc-200">
                    {draft.locale === 'fr'
                      ? 'Vérifier les mises à jour PoE2 Nexus automatiquement'
                      : 'Automatically check for PoE2 Nexus updates'}
                  </span>
                  <input
                    type="checkbox"
                    checked={draft.autoCheckUpdates ?? true}
                    onChange={(e) =>
                      setDraft({ ...draft, autoCheckUpdates: e.target.checked })
                    }
                    className="h-3.5 w-3.5 accent-[#c94a38]"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* Local PoE2 Paths */}
          <section className="space-y-4 rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-5 lg:col-span-2">
            <h2 className="flex items-center gap-1.5 font-mono-num text-[10.5px] font-semibold tracking-[0.12em] text-[#d8dee4] uppercase">
              <FolderSearch className="h-3.5 w-3.5" />
              {t.settings.localPathsSection}
            </h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-zinc-400">{t.settings.poe2DocsPathLabel}</span>
                <input
                  type="text"
                  value={draft.poe2DocsPath}
                  onChange={(e) => setDraft({ ...draft, poe2DocsPath: e.target.value })}
                  placeholder={detectedPaths?.poe2DocsDir || 'Documents\\My Games\\Path of Exile 2'}
                  className="nx-input h-8 w-full px-2.5 font-mono-num text-[11px]"
                />
                {detectedPaths && (
                  <div className="font-mono-num text-[10px] text-zinc-500">
                    Detected: {detectedPaths.poe2DocsDir} (
                    {detectedPaths.docsExists ? 'Found' : 'Not found'})
                  </div>
                )}
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-zinc-400">{t.settings.clientLogPathLabel}</span>
                <input
                  type="text"
                  value={draft.clientLogPath}
                  onChange={(e) => setDraft({ ...draft, clientLogPath: e.target.value })}
                  placeholder={detectedPaths?.clientLogPath || 'Auto-detect Steam / GGG Client.txt'}
                  className="nx-input h-8 w-full px-2.5 font-mono-num text-[11px]"
                />
                {detectedPaths && (
                  <div className="font-mono-num text-[10px] text-zinc-500">
                    Detected: {detectedPaths.clientLogPath || 'Not detected'}
                  </div>
                )}
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-zinc-400">
                  {draft.locale === 'fr'
                    ? 'Dossier Path of Building 2 (optionnel, auto-détecté)'
                    : 'Path of Building 2 install folder (optional, auto-detected)'}
                </span>
                <input
                  type="text"
                  value={draft.pob2InstallDir ?? ''}
                  onChange={(e) => setDraft({ ...draft, pob2InstallDir: e.target.value })}
                  placeholder={detectedPob2?.installDir || '%APPDATA%\\Path of Building Community (PoE2)'}
                  className="nx-input h-8 w-full px-2.5 font-mono-num text-[11px]"
                />
                {detectedPob2 && (
                  <div className="font-mono-num text-[10px] text-zinc-500">
                    {detectedPob2.installed && detectedPob2.hasLua51
                      ? `✓ Ready (${detectedPob2.installDir})`
                      : 'Not detected (install PoB2 for headless DPS/EHP deltas)'}
                  </div>
                )}
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-zinc-400">
                  {draft.locale === 'fr'
                    ? 'Dossier Builds XML PoB2 (optionnel, auto-détecté)'
                    : 'PoB2 Builds XML folder (optional, auto-detected)'}
                </span>
                <input
                  type="text"
                  value={draft.pob2BuildsPath ?? ''}
                  onChange={(e) => setDraft({ ...draft, pob2BuildsPath: e.target.value })}
                  placeholder={detectedPob2?.buildsDir || 'Documents\\Path of Building (PoE2)\\Builds'}
                  className="nx-input h-8 w-full px-2.5 font-mono-num text-[11px]"
                />
                {detectedPob2 && (
                  <div className="font-mono-num text-[10px] text-zinc-500">
                    Detected: {detectedPob2.buildsDir || 'Not detected'} (
                    {detectedPob2.localChangesCount} local diff(s))
                  </div>
                )}
              </label>
            </div>
          </section>

          {/* About, Updates & Community */}
          <section className="space-y-3 rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 font-mono-num text-[10px] font-semibold tracking-[0.14em] text-[#d8dee4] uppercase">
                  <span>{t.settings.aboutSection}</span>
                  <span className="border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[9.5px] text-zinc-400">
                    {BRAND.displayName} v{BRAND.version}
                  </span>
                  {updateCheckState.status === 'ok' && updateCheckState.info && (
                    updateCheckState.info.updateAvailable ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenUpdateModal) onOpenUpdateModal();
                          else void openPoeUrl(updateCheckState.info!.releaseUrl);
                        }}
                        className="flex items-center gap-1 rounded-[2px] border border-[#4ea87b]/50 bg-[#4ea87b]/15 px-2 py-0.5 text-[9.5px] text-[#4ea87b] hover:bg-[#4ea87b]/25"
                      >
                        <ArrowUpCircle className="h-3 w-3" />
                        {t.settings.updateAvailable}: v{updateCheckState.info.latestVersion} ·{' '}
                        {draft.locale === 'fr' ? 'Installer' : t.settings.downloadUpdate}
                      </button>
                    ) : (
                      <span className="border border-[#4ea87b]/30 bg-[#4ea87b]/10 px-1.5 py-0.5 text-[9.5px] text-[#4ea87b]">
                        ✓ {t.settings.upToDate}
                      </span>
                    )
                  )}
                  {updateCheckState.status === 'err' && (
                    <span className="text-[9.5px] text-zinc-500">
                      {t.settings.updateCheckFailed}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-zinc-400">{t.settings.aboutDesc}</p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCheckUpdates()}
                  disabled={updateCheckState.status === 'checking'}
                  className="flex h-7 items-center gap-1.5 border border-white/12 bg-white/[0.03] px-2.5 font-mono-num text-[10px] font-medium tracking-wider text-zinc-300 uppercase transition-colors hover:border-[#c94a38]/50 hover:text-[#e6e8ea] disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${updateCheckState.status === 'checking' ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {updateCheckState.status === 'checking'
                      ? t.settings.checkingUpdates
                      : t.settings.checkUpdatesButton}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyDiagnostics()}
                  className="flex h-7 items-center gap-1.5 border border-white/12 bg-white/[0.03] px-2.5 font-mono-num text-[10px] font-medium tracking-wider text-zinc-300 uppercase transition-colors hover:border-[#c94a38]/50 hover:text-[#e6e8ea]"
                >
                  {diagCopied ? (
                    <Check className="h-3 w-3 text-[#4ea87b]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>
                    {diagCopied ? t.settings.diagnosticsCopied : t.settings.copyDiagnosticsButton}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void openPoeUrl(bugReportUrl)}
                  title={bugReportUrl}
                  className="flex h-7 items-center gap-1.5 border border-white/12 bg-white/[0.03] px-2.5 font-mono-num text-[10px] font-medium tracking-wider text-zinc-300 uppercase transition-colors hover:border-[#d4933b]/55 hover:text-amber-200"
                >
                  <Bug className="h-3 w-3" />
                  <span>{t.settings.reportBugButton}</span>
                  <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                </button>

                <button
                  type="button"
                  onClick={() => void openPoeUrl(BRAND.githubUrl)}
                  title={BRAND.githubUrl}
                  className="flex h-7 items-center gap-1.5 border border-white/12 bg-white/[0.03] px-2.5 font-mono-num text-[10px] font-medium tracking-wider text-zinc-300 uppercase transition-colors hover:border-white/30 hover:text-white"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3.5 w-3.5 fill-current">
                    <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.09 3.29 9.4 7.86 10.92.58.11.79-.25.79-.55 0-.27-.01-1.18-.02-2.14-3.2.69-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.4-5.25 5.68.41.36.78 1.06.78 2.14 0 1.54-.01 2.79-.01 3.17 0 .31.21.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
                  </svg>
                  <span>{t.settings.githubButton}</span>
                  <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                </button>

                <button
                  type="button"
                  onClick={() => void openPoeUrl(BRAND.kofiUrl)}
                  title={`${BRAND.kofiUrl} — Help fund Windows SmartScreen signing & Cloud Bot`}
                  className="flex h-7 items-center gap-1.5 rounded-[2px] border border-[#c94a38]/40 bg-[#c94a38]/[0.1] px-2.5 font-mono-num text-[10px] font-medium tracking-wider text-[#e6e8ea] uppercase transition-colors hover:border-[#e06451]/70 hover:bg-[#c94a38]/20 hover:text-[#eceef0]"
                >
                  <Heart className="h-3 w-3 text-[#e6e8ea]" />
                  <span>{t.settings.supportButton}</span>
                  <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                </button>

                <button
                  type="button"
                  onClick={() => void openPoeUrl(BRAND.githubSponsorsUrl)}
                  title={BRAND.githubSponsorsUrl}
                  className="flex h-7 items-center gap-1.5 rounded-[2px] border border-pink-400/35 bg-pink-500/[0.08] px-2.5 font-mono-num text-[10px] font-medium tracking-wider text-pink-200 uppercase transition-colors hover:border-pink-400/70 hover:bg-pink-500/18"
                >
                  <Heart className="h-3 w-3 text-pink-300" />
                  <span>Sponsors</span>
                  <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                </button>

                <button
                  type="button"
                  onClick={() => void openPoeUrl(BRAND.discordUrl)}
                  title={BRAND.discordUrl}
                  className="flex h-7 items-center gap-1.5 border border-white/12 bg-white/[0.03] px-2.5 font-mono-num text-[10px] font-medium tracking-wider text-zinc-300 uppercase transition-colors hover:border-[#5865F2]/60 hover:bg-[#5865F2]/15 hover:text-indigo-200"
                >
                  <svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    className="h-3.5 w-3.5 fill-current"
                  >
                    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
                  </svg>
                  <span>{t.settings.discordButton}</span>
                  <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
