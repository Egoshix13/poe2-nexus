import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ALVA_LEAGUES,
  BRAND,
  COW_LEAGUES,
  DEFAULT_SETTINGS,
  SUPPORTED_TRADE2_LOCALES,
  getDictionary,
  type AlvaLeague,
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
  RotateCcw,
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
  type DesktopAppSettings,
  type DetectedPoe2Paths,
  type Pob2InstallInfoPayload,
  type ReleaseCheckResult,
} from '../../lib/bridge';
import { HotkeyRecorderInput, normalizeHotkeyKey } from './HotkeyRecorderInput';

interface SettingsViewProps {
  settings: DesktopAppSettings;
  onSave: (next: DesktopAppSettings) => Promise<string[]>;
  releaseInfo?: ReleaseCheckResult | null;
  onReleaseInfoUpdate?: (info: ReleaseCheckResult) => void;
  onOpenUpdateModal?: () => void;
}

function validateWorkerUrlInput(raw: string, isFr: boolean): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 256) {
    return isFr
      ? 'L’URL du Worker dépasse la longueur maximale (256).'
      : 'Worker URL exceeds maximum length (256).';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) {
      return isFr
        ? 'L’URL ne doit pas contenir d’identifiants intégrés.'
        : 'URL must not contain embedded credentials.';
    }
    if (parsed.search || parsed.hash || (parsed.pathname && parsed.pathname !== '/')) {
      return isFr
        ? 'L’URL du Worker doit être une origine simple sans chemin, requête ni fragment.'
        : 'Worker URL must be a base origin without path, query, or fragment.';
    }
    const isLocal =
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '::1' ||
      parsed.hostname === '[::1]';
    if (parsed.protocol === 'https:') return null;
    if (parsed.protocol === 'http:' && isLocal) return null;
    return isFr
      ? 'Seules les URL HTTPS (ou http://localhost / http://127.0.0.1 en dev) sont autorisées.'
      : 'Only HTTPS URLs (or http://localhost / http://127.0.0.1 for dev) are permitted.';
  } catch {
    return isFr ? 'Syntaxe d’URL invalide.' : 'Invalid URL syntax.';
  }
}

function validateHotkeyCombo(combo: string): boolean {
  const trimmed = combo.trim();
  if (!trimmed) return true;
  const parts = trimmed
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length < 2) return false;
  const modifiers = new Set(['alt', 'ctrl', 'control', 'shift', 'super', 'cmd', 'command', 'meta']);
  const finalKey = parts[parts.length - 1];
  if (modifiers.has(finalKey)) return false;
  return parts.slice(0, -1).some((p) => modifiers.has(p));
}

function validatePob2PathInput(raw: string, isFr: boolean): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[\x00-\x1f;]/.test(trimmed)) {
    return isFr
      ? 'Le chemin contient des caractères interdits.'
      : 'Path contains forbidden characters.';
  }
  if (/^\\\\|^\/\/|^\\\\\?\\|^\\\\\.\\/.test(trimmed)) {
    return isFr
      ? 'Les chemins réseau (UNC) et périphériques ne sont pas autorisés pour PoB2.'
      : 'Network (UNC) and device paths are not allowed for PoB2.';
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
  const [draft, setDraft] = useState<DesktopAppSettings>(settings);
  const [budgetDraftStr, setBudgetDraftStr] = useState(
    String(settings.upgradeBudgetDivine ?? 2)
  );
  const draftRef = useRef<DesktopAppSettings>(draft);
  draftRef.current = draft;
  const lastSettingsRef = useRef<DesktopAppSettings>(settings);
  const mountedRef = useRef(true);
  const [saving, setSaving] = useState(false);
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

  const savedFlashTimerRef = useRef<number | null>(null);
  const diagCopiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (savedFlashTimerRef.current !== null) window.clearTimeout(savedFlashTimerRef.current);
      if (diagCopiedTimerRef.current !== null) window.clearTimeout(diagCopiedTimerRef.current);
    };
  }, []);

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
    if (diagCopiedTimerRef.current !== null) window.clearTimeout(diagCopiedTimerRef.current);
    diagCopiedTimerRef.current = window.setTimeout(() => {
      setDiagCopied(false);
      diagCopiedTimerRef.current = null;
    }, 1800);
  };

  const bugReportUrl = `${BRAND.issuesUrl}?template=bug_report.yml&title=${encodeURIComponent(
    `[v${BRAND.version}] `
  )}`;

  useEffect(() => {
    const prev = lastSettingsRef.current;
    lastSettingsRef.current = settings;
    const isClean = JSON.stringify(draftRef.current) === JSON.stringify(prev);
    if (isClean) {
      setDraft(settings);
      setBudgetDraftStr(String(settings.upgradeBudgetDivine ?? 2));
      return;
    }
    setDraft((cur) => ({
      ...cur,
      hud:
        cur.hud.x === prev.hud.x &&
        cur.hud.y === prev.hud.y &&
        cur.hud.enabled === prev.hud.enabled
          ? { ...cur.hud, x: settings.hud.x, y: settings.hud.y, enabled: settings.hud.enabled }
          : cur.hud,
    }));
  }, [settings]);

  // Detect PoE2 docs/log paths when user edits those fields (debounced)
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
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [draft.poe2DocsPath, draft.clientLogPath]);

  // Detect PoB2 once on mount (and explicitly after save) — never re-runs on unsaved keystrokes!
  useEffect(() => {
    let active = true;
    void detectPob2Info()
      .then((res) => {
        if (active) setDetectedPob2(res);
      })
      .catch(() => {
        if (active) setDetectedPob2(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const isFr = draft.locale === 'fr';
  const t = getDictionary(draft.locale);
  const urlValidationError = validateWorkerUrlInput(draft.workerUrl, isFr);

  // Detect duplicate hotkey conflicts across all 5 slots
  const hotkeyConflicts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const combo of Object.values(draft.hotkeys)) {
      const norm = normalizeHotkeyKey(combo);
      if (!norm) continue;
      counts.set(norm, (counts.get(norm) ?? 0) + 1);
    }
    const conflicts = new Set<string>();
    for (const [k, combo] of Object.entries(draft.hotkeys)) {
      const norm = normalizeHotkeyKey(combo);
      if (norm && (counts.get(norm) ?? 0) > 1) conflicts.add(k);
    }
    return conflicts;
  }, [draft.hotkeys]);

  const isDirty = useMemo(
    () =>
      JSON.stringify(draft) !== JSON.stringify(settings) ||
      Number(budgetDraftStr) !== (settings.upgradeBudgetDivine ?? 2),
    [draft, settings, budgetDraftStr]
  );

  const handleDiscard = () => {
    setDraft(settings);
    setBudgetDraftStr(String(settings.upgradeBudgetDivine ?? 2));
    setSaveWarnings([]);
  };

  const handleSave = async () => {
    if (saving) return;
    const warnings: string[] = [];
    if (urlValidationError) {
      setSaveWarnings([urlValidationError]);
      return;
    }
    const pobInstallErr = validatePob2PathInput(draft.pob2InstallDir || '', isFr);
    const pobBuildsErr = validatePob2PathInput(draft.pob2BuildsPath || '', isFr);
    if (pobInstallErr) {
      setSaveWarnings([pobInstallErr]);
      return;
    }
    if (pobBuildsErr) {
      setSaveWarnings([pobBuildsErr]);
      return;
    }
    if (hotkeyConflicts.size > 0) {
      setSaveWarnings([
        isFr
          ? 'Conflit de raccourcis détecté : deux actions utilisent la même combinaison.'
          : 'Duplicate hotkey conflict detected: two actions share the same shortcut.',
      ]);
      return;
    }
    for (const [k, combo] of Object.entries(draft.hotkeys)) {
      if (!validateHotkeyCombo(combo)) {
        warnings.push(
          isFr
            ? `Raccourci « ${k} » (${combo}) rejeté : doit inclure Alt/Ctrl/Shift + une touche.`
            : `Hotkey "${k}" (${combo}) rejected: must include Alt/Ctrl/Shift/Super plus a main key.`
        );
      }
    }
    if (warnings.length > 0) {
      setSaveWarnings(warnings);
      return;
    }
    const parsedBudget = Number(budgetDraftStr);
    const clampedBudget =
      Number.isFinite(parsedBudget) && parsedBudget > 0
        ? Math.max(0.1, Math.min(1000, parsedBudget))
        : 2;

    const normalizedDraft: DesktopAppSettings = {
      ...draft,
      workerUrl: draft.workerUrl.trim(),
      pob2InstallDir: (draft.pob2InstallDir || '').trim(),
      pob2BuildsPath: (draft.pob2BuildsPath || '').trim(),
      upgradeBudgetDivine: clampedBudget,
    };

    setSaving(true);
    try {
      const backendWarnings = await onSave(normalizedDraft);
      if (!mountedRef.current) return;
      setDraft(normalizedDraft);
      setBudgetDraftStr(String(clampedBudget));
      setSaveWarnings(backendWarnings);
      setSavedFlash(true);
      if (savedFlashTimerRef.current !== null) window.clearTimeout(savedFlashTimerRef.current);
      savedFlashTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setSavedFlash(false);
        savedFlashTimerRef.current = null;
      }, 1800);
      void detectPob2Info()
        .then((res) => {
          if (mountedRef.current) setDetectedPob2(res);
        })
        .catch(() => {});
    } catch (err) {
      if (mountedRef.current) setSaveWarnings([String(err)]);
    } finally {
      if (mountedRef.current) setSaving(false);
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
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#111110] text-xs text-[#ece9e2]">
      {/* Header Bar */}
      <div className="flex h-[54px] shrink-0 items-center justify-between border-b border-[rgba(245,240,230,0.08)] bg-[#161614] px-6">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-[15px] font-semibold text-[#ece9e2]">
            {t.settings.title}
          </h1>
          <span className="hidden text-[12px] text-[#938e85] md:inline">{t.settings.subtitle}</span>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="nx-btn-primary flex h-8 items-center gap-1.5 px-4 text-[12px] disabled:opacity-50"
        >
          {savedFlash ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
          {savedFlash ? t.settings.saved : t.settings.save}
        </button>
      </div>

      {saveWarnings.length > 0 && (
        <div className="mx-auto mt-3 w-full max-w-5xl rounded-lg border border-[#d69a47]/40 bg-[#d69a47]/12 px-4 py-2.5 text-[11.5px] text-[#ecc280]">
          {saveWarnings.map((w, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#d69a47]" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto grid max-w-5xl grid-cols-1 gap-4 lg:grid-cols-2">
          {/* General & Defaults */}
          <section className="space-y-4 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-5">
            <h2 className="font-display text-[13.5px] font-semibold text-[#ece9e2]">
              {t.settings.general}
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-[#938e85]">{t.settings.language}</span>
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
                <span className="text-[11px] text-[#938e85]">{t.settings.defaultCurrency}</span>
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
                <span className="text-[11px] text-[#938e85]">{t.settings.defaultWarLeague}</span>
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
                <span className="text-[11px] text-[#938e85]">{t.settings.defaultAlvaLeague}</span>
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

          {/* Cloudflare Worker Collector & Trade2 */}
          <section className="space-y-4 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-5">
            <h2 className="font-display text-[13.5px] font-semibold text-[#ece9e2]">
              {t.settings.cloudSection}
            </h2>

            <label className="block space-y-1">
              <span className="text-[11px] text-[#938e85]">{t.settings.workerUrlLabel}</span>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  value={draft.workerUrl}
                  onChange={(e) => setDraft({ ...draft, workerUrl: e.target.value })}
                  placeholder={t.settings.workerUrlPlaceholder}
                  className="nx-input h-8 flex-1 px-2.5 font-mono-num text-[11px] placeholder:text-[#747068]"
                />
                <button
                  type="button"
                  onClick={() => void handleTestWorker()}
                  className="nx-btn-primary h-8 px-3 text-[11px]"
                >
                  {t.settings.testWorker}
                </button>
              </div>
            </label>

            {urlValidationError && (
              <div className="rounded-md border border-[#d85c5c]/35 bg-[#d85c5c]/10 px-3 py-1.5 font-mono-num text-[11px] text-[#f2b3b3]">
                {urlValidationError}
              </div>
            )}

            {workerTest.status !== 'idle' && (
              <div
                className={`rounded-md border px-3 py-2 font-mono-num text-[11px] ${
                  workerTest.status === 'ok'
                    ? 'border-[#4eae80]/35 bg-[#4eae80]/10 text-[#7fd1a8]'
                    : workerTest.status === 'testing'
                      ? 'border-[rgba(245,240,230,0.1)] bg-[rgba(245,240,230,0.04)] text-[#b5b0a6]'
                      : 'border-[#d85c5c]/35 bg-[#d85c5c]/12 text-[#f2b3b3]'
                }`}
              >
                {workerTest.status === 'testing'
                  ? isFr
                    ? 'Test de connexion au Worker…'
                    : 'Pinging worker…'
                  : workerTest.detail}
              </div>
            )}

            <div className="rounded-md border border-[#4eae80]/25 bg-[#4eae80]/[0.07] p-3.5">
              <div className="flex items-center gap-2 text-[11.5px] font-semibold text-[#7fd1a8]">
                <ShieldCheck className="h-3.5 w-3.5" />
                {t.settings.tosTitle}
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[#b5b0a6]">
                {t.settings.tosBody}
              </p>
            </div>

            {/* Smart Trade2 Sliding-Window Headroom, Upgrade Budget & Locales */}
            <div className="space-y-3 rounded-md border border-[rgba(245,240,230,0.07)] bg-[#131311] p-3.5">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <span className="text-[11.5px] text-[#ece9e2]">
                  {draft.locale === 'fr'
                    ? 'Marge intelligente Trade2 (garde ~25 % libre pour le navigateur avec file auto)'
                    : 'Smart Trade2 browser headroom (reserves ~25% quota with automatic queuing)'}
                </span>
                <input
                  type="checkbox"
                  checked={draft.respectHalfRateLimit ?? true}
                  onChange={(e) =>
                    setDraft({ ...draft, respectHalfRateLimit: e.target.checked })
                  }
                  className="h-3.5 w-3.5 shrink-0 accent-[#c99c5e]"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11.5px] text-[#b5b0a6]">
                  {draft.locale === 'fr'
                    ? 'Budget upgrade par défaut (Build Planner / Alva)'
                    : 'Default upgrade budget (Build Planner / Alva)'}
                </span>
                <label className="flex items-center gap-1.5 rounded-md border border-[rgba(245,240,230,0.12)] bg-[#1a1a18] px-2.5 py-1 font-mono-num text-[11.5px]">
                  <input
                    type="number"
                    min={0.1}
                    max={1000}
                    step={0.5}
                    value={budgetDraftStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setBudgetDraftStr(raw);
                      const v = Number(raw);
                      if (raw !== '' && Number.isFinite(v) && v >= 0.1 && v <= 1000) {
                        setDraft({ ...draft, upgradeBudgetDivine: v });
                      }
                    }}
                    onBlur={() => {
                      const v = Number(budgetDraftStr);
                      const clamped =
                        Number.isFinite(v) && v > 0 ? Math.max(0.1, Math.min(1000, v)) : 2;
                      setBudgetDraftStr(String(clamped));
                      setDraft({ ...draft, upgradeBudgetDivine: clamped });
                    }}
                    className="w-14 bg-transparent text-right font-semibold text-[#ece9e2] outline-none"
                  />
                  <span className="text-[#c99c5e]">Div</span>
                </label>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[11px] text-[#938e85]">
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
                        className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono-num text-[10.5px] transition-colors ${
                          checked
                            ? 'border-[#c99c5e]/50 bg-[#c99c5e]/15 text-[#eed49f]'
                            : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = new Set<Trade2Locale>([
                              'en',
                              'fr',
                              ...(current as Trade2Locale[]),
                            ]);
                            if (e.target.checked) next.add(loc);
                            else next.delete(loc);
                            setDraft({ ...draft, tradeStatsLocales: Array.from(next) });
                          }}
                          className="h-3 w-3 accent-[#c99c5e]"
                        />
                        <span className="uppercase">{loc}</span>
                        {!cfg.regionalHostVerified && (
                          <span className="text-[9px] text-[#ecc280]">(EN)</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Hotkeys & Overlay */}
          <section className="space-y-4 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-[13.5px] font-semibold text-[#ece9e2]">
                {t.settings.overlaySection}
              </h2>
              <div className="flex items-center gap-2.5">
                <span className="text-[11px] text-[#747068]">
                  {isFr
                    ? 'Clique sur un champ puis appuie sur ta combinaison'
                    : 'Click any shortcut to record keys'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setDraft({ ...draft, hotkeys: { ...DEFAULT_SETTINGS.hotkeys } })
                  }
                  className="nx-btn flex h-7 items-center gap-1 px-2 text-[10.5px]"
                >
                  <RotateCcw className="h-3 w-3" />
                  {isFr ? 'Par défaut' : 'Reset defaults'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {(
                [
                  ['toggleOverlay', t.settings.hotkeyToggleOverlay],
                  ['openWarMap', t.settings.hotkeyWarMap],
                  ['openAlva', t.settings.hotkeyAlva],
                  ['priceCheck', t.settings.hotkeyPriceCheck],
                  ['toggleHud', t.settings.hotkeyHud],
                ] as const
              ).map(([key, label]) => (
                <HotkeyRecorderInput
                  key={key}
                  label={label}
                  value={draft.hotkeys[key]}
                  defaultValue={DEFAULT_SETTINGS.hotkeys[key]}
                  conflict={hotkeyConflicts.has(key)}
                  locale={draft.locale}
                  onChange={(nextCombo) =>
                    setDraft({
                      ...draft,
                      hotkeys: { ...draft.hotkeys, [key]: nextCombo },
                    })
                  }
                />
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 pt-1 md:grid-cols-2">
              <div className="space-y-3 rounded-md border border-[rgba(245,240,230,0.07)] bg-[#131311] p-4">
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-[#ece9e2]">{t.settings.hudEnabled}</span>
                  <input
                    type="checkbox"
                    checked={draft.hud.enabled}
                    onChange={(e) =>
                      setDraft({ ...draft, hud: { ...draft.hud, enabled: e.target.checked } })
                    }
                    className="h-3.5 w-3.5 accent-[#c99c5e]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-[#ece9e2]">{t.settings.hudLocked}</span>
                  <input
                    type="checkbox"
                    checked={draft.hud.locked}
                    onChange={(e) =>
                      setDraft({ ...draft, hud: { ...draft.hud, locked: e.target.checked } })
                    }
                    className="h-3.5 w-3.5 accent-[#c99c5e]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-[#ece9e2]">{t.settings.hudShowSessionTimer}</span>
                  <input
                    type="checkbox"
                    checked={draft.hud.showSessionTimer ?? true}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        hud: { ...draft.hud, showSessionTimer: e.target.checked },
                      })
                    }
                    className="h-3.5 w-3.5 accent-[#c99c5e]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-[#ece9e2]">{t.settings.hudShowFactions}</span>
                  <input
                    type="checkbox"
                    checked={draft.hud.showFactions ?? true}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        hud: { ...draft.hud, showFactions: e.target.checked },
                      })
                    }
                    className="h-3.5 w-3.5 accent-[#c99c5e]"
                  />
                </label>
                <label className="block space-y-1.5 pt-1">
                  <div className="flex justify-between font-mono-num text-[11px] text-[#938e85]">
                    <span className="font-sans">{t.settings.hudOpacity}</span>
                    <span className="text-[#ece9e2]">{Math.round(draft.hud.opacity * 100)}%</span>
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

              <div className="space-y-3 rounded-md border border-[rgba(245,240,230,0.07)] bg-[#131311] p-4">
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-[#ece9e2]">{t.settings.toastsEnabled}</span>
                  <input
                    type="checkbox"
                    checked={draft.toastsEnabled}
                    onChange={(e) => setDraft({ ...draft, toastsEnabled: e.target.checked })}
                    className="h-3.5 w-3.5 accent-[#c99c5e]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-[#ece9e2]">{t.settings.soundEnabled}</span>
                  <input
                    type="checkbox"
                    checked={draft.soundEnabled}
                    onChange={(e) => setDraft({ ...draft, soundEnabled: e.target.checked })}
                    className="h-3.5 w-3.5 accent-[#c99c5e]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="text-[#ece9e2]">
                    {isFr
                      ? 'Vérifier les mises à jour PoE2 Nexus automatiquement'
                      : 'Automatically check for PoE2 Nexus updates'}
                  </span>
                  <input
                    type="checkbox"
                    checked={draft.autoCheckUpdates ?? true}
                    onChange={(e) =>
                      setDraft({ ...draft, autoCheckUpdates: e.target.checked })
                    }
                    className="h-3.5 w-3.5 accent-[#c99c5e]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="text-[#ece9e2]">
                    {isFr
                      ? 'Minimiser dans la zone de notification (Tray) à la fermeture'
                      : 'Minimize to system tray when closing window'}
                  </span>
                  <input
                    type="checkbox"
                    checked={draft.minimizeToTray ?? true}
                    onChange={(e) =>
                      setDraft({ ...draft, minimizeToTray: e.target.checked })
                    }
                    className="h-3.5 w-3.5 shrink-0 accent-[#c99c5e]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="text-[#ece9e2]">
                    {isFr
                      ? `Déclencher ${draft.hotkeys.priceCheck || 'Price Check'} uniquement dans PoE2`
                      : `Only trigger ${draft.hotkeys.priceCheck || 'Price Check'} while PoE2 is focused`}
                  </span>
                  <input
                    type="checkbox"
                    checked={draft.priceCheckOnlyInGame ?? true}
                    onChange={(e) =>
                      setDraft({ ...draft, priceCheckOnlyInGame: e.target.checked })
                    }
                    className="h-3.5 w-3.5 shrink-0 accent-[#c99c5e]"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* Local PoE2 Paths */}
          <section className="space-y-4 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-5 lg:col-span-2">
            <h2 className="flex items-center gap-2 font-display text-[13.5px] font-semibold text-[#ece9e2]">
              <FolderSearch className="h-4 w-4 text-[#c99c5e]" />
              {t.settings.localPathsSection}
            </h2>
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-[#938e85]">{t.settings.poe2DocsPathLabel}</span>
                <input
                  type="text"
                  value={draft.poe2DocsPath}
                  onChange={(e) => setDraft({ ...draft, poe2DocsPath: e.target.value })}
                  placeholder={detectedPaths?.poe2DocsDir || 'Documents\\My Games\\Path of Exile 2'}
                  className="nx-input h-8 w-full px-2.5 font-mono-num text-[11px]"
                />
                {detectedPaths && (
                  <div className="font-mono-num text-[10px] text-[#747068]">
                    {isFr ? 'Détecté' : 'Detected'}: {detectedPaths.poe2DocsDir} (
                    {detectedPaths.docsExists
                      ? isFr
                        ? 'Trouvé'
                        : 'Found'
                      : isFr
                        ? 'Introuvable'
                        : 'Not found'}
                    )
                  </div>
                )}
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-[#938e85]">{t.settings.clientLogPathLabel}</span>
                <input
                  type="text"
                  value={draft.clientLogPath}
                  onChange={(e) => setDraft({ ...draft, clientLogPath: e.target.value })}
                  placeholder={
                    detectedPaths?.clientLogPath || 'Auto-detect Steam / GGG Client.txt'
                  }
                  className="nx-input h-8 w-full px-2.5 font-mono-num text-[11px]"
                />
                {detectedPaths && (
                  <div className="font-mono-num text-[10px] text-[#747068]">
                    {isFr ? 'Détecté' : 'Detected'}:{' '}
                    {detectedPaths.clientLogPath || (isFr ? 'Non détecté' : 'Not detected')}
                  </div>
                )}
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-[#938e85]">
                  {isFr
                    ? 'Dossier Path of Building 2 (optionnel, auto-détecté)'
                    : 'Path of Building 2 install folder (optional, auto-detected)'}
                </span>
                <input
                  type="text"
                  value={draft.pob2InstallDir ?? ''}
                  onChange={(e) => setDraft({ ...draft, pob2InstallDir: e.target.value })}
                  placeholder={
                    detectedPob2?.installDir || '%APPDATA%\\Path of Building Community (PoE2)'
                  }
                  className="nx-input h-8 w-full px-2.5 font-mono-num text-[11px]"
                />
                {detectedPob2 && (
                  <div className="font-mono-num text-[10px] text-[#747068]">
                    {detectedPob2.installed && detectedPob2.hasLua51
                      ? `✓ ${isFr ? 'Prêt' : 'Ready'} (${detectedPob2.installDir})`
                      : isFr
                        ? 'Non détecté (installe PoB2 pour les deltas DPS/EHP headless)'
                        : 'Not detected (install PoB2 for headless DPS/EHP deltas)'}
                  </div>
                )}
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-[#938e85]">
                  {isFr
                    ? 'Dossier Builds XML PoB2 (optionnel, auto-détecté)'
                    : 'PoB2 Builds XML folder (optional, auto-detected)'}
                </span>
                <input
                  type="text"
                  value={draft.pob2BuildsPath ?? ''}
                  onChange={(e) => setDraft({ ...draft, pob2BuildsPath: e.target.value })}
                  placeholder={
                    detectedPob2?.buildsDir || 'Documents\\Path of Building (PoE2)\\Builds'
                  }
                  className="nx-input h-8 w-full px-2.5 font-mono-num text-[11px]"
                />
                {detectedPob2 && (
                  <div className="font-mono-num text-[10px] text-[#747068]">
                    {isFr ? 'Détecté' : 'Detected'}:{' '}
                    {detectedPob2.buildsDir || (isFr ? 'Non détecté' : 'Not detected')} (
                    {detectedPob2.localChangesCount}{' '}
                    {isFr ? 'modif(s) locale(s)' : 'local diff(s)'})
                  </div>
                )}
              </label>
            </div>
          </section>

          {/* About, Updates & Community */}
          <section className="space-y-3 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-[#ece9e2]">
                  <span className="font-display">{t.settings.aboutSection}</span>
                  <span className="rounded-md border border-[rgba(245,240,230,0.09)] bg-[#131311] px-2 py-0.5 font-mono-num text-[10.5px] font-normal text-[#938e85]">
                    {BRAND.displayName} v{BRAND.version}
                  </span>
                  {updateCheckState.status === 'ok' &&
                    updateCheckState.info &&
                    (updateCheckState.info.updateAvailable ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenUpdateModal) onOpenUpdateModal();
                          else void openPoeUrl(updateCheckState.info!.releaseUrl).catch(() => {});
                        }}
                        className="flex items-center gap-1 rounded-md border border-[#4eae80]/45 bg-[#4eae80]/14 px-2.5 py-0.5 text-[11px] font-medium text-[#7fd1a8] hover:bg-[#4eae80]/22"
                      >
                        <ArrowUpCircle className="h-3.5 w-3.5" />
                        {t.settings.updateAvailable}: v{updateCheckState.info.latestVersion} ·{' '}
                        {draft.locale === 'fr' ? 'Installer' : t.settings.downloadUpdate}
                      </button>
                    ) : (
                      <span className="rounded-md border border-[#4eae80]/30 bg-[#4eae80]/10 px-2 py-0.5 text-[11px] font-medium text-[#7fd1a8]">
                        ✓ {t.settings.upToDate}
                      </span>
                    ))}
                  {updateCheckState.status === 'err' && (
                    <span className="text-[11px] font-normal text-[#747068]">
                      {t.settings.updateCheckFailed}
                    </span>
                  )}
                </div>
                <p className="text-[11.5px] text-[#938e85]">{t.settings.aboutDesc}</p>
                <p className="text-[11px] text-[#938e85]">{t.settings.gggNotice}</p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCheckUpdates()}
                  disabled={updateCheckState.status === 'checking'}
                  className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11px]"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${updateCheckState.status === 'checking' ? 'animate-spin' : ''}`}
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
                  className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11px]"
                >
                  {diagCopied ? (
                    <Check className="h-3.5 w-3.5 text-[#4eae80]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {diagCopied ? t.settings.diagnosticsCopied : t.settings.copyDiagnosticsButton}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void openPoeUrl(bugReportUrl).catch(() => {})}
                  title={bugReportUrl}
                  className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11px]"
                >
                  <Bug className="h-3.5 w-3.5 text-[#d69a47]" />
                  <span>{t.settings.reportBugButton}</span>
                  <ExternalLink className="h-3 w-3 opacity-60" />
                </button>

                <button
                  type="button"
                  onClick={() => void openPoeUrl(BRAND.githubUrl).catch(() => {})}
                  title={BRAND.githubUrl}
                  className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11px]"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3.5 w-3.5 fill-current">
                    <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.09 3.29 9.4 7.86 10.92.58.11.79-.25.79-.55 0-.27-.01-1.18-.02-2.14-3.2.69-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.4-5.25 5.68.41.36.78 1.06.78 2.14 0 1.54-.01 2.79-.01 3.17 0 .31.21.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
                  </svg>
                  <span>{t.settings.githubButton}</span>
                  <ExternalLink className="h-3 w-3 opacity-60" />
                </button>

                <button
                  type="button"
                  onClick={() => void openPoeUrl(BRAND.kofiUrl).catch(() => {})}
                  title={`${BRAND.kofiUrl} — Help fund Windows SmartScreen signing & Cloud Bot`}
                  className="flex h-8 items-center gap-1.5 rounded-md border border-[#c99c5e]/40 bg-[#c99c5e]/12 px-3 text-[11px] font-medium text-[#eed49f] transition-colors hover:bg-[#c99c5e]/20"
                >
                  <Heart className="h-3.5 w-3.5 text-[#c99c5e]" />
                  <span>{t.settings.supportButton}</span>
                  <ExternalLink className="h-3 w-3 opacity-60" />
                </button>

                <button
                  type="button"
                  onClick={() => void openPoeUrl(BRAND.githubSponsorsUrl).catch(() => {})}
                  title={BRAND.githubSponsorsUrl}
                  className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11px]"
                >
                  <Heart className="h-3.5 w-3.5 text-[#d85c5c]" />
                  <span>Sponsors</span>
                  <ExternalLink className="h-3 w-3 opacity-60" />
                </button>

                <button
                  type="button"
                  onClick={() => void openPoeUrl(BRAND.discordUrl).catch(() => {})}
                  title={BRAND.discordUrl}
                  className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11px]"
                >
                  <svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    className="h-3.5 w-3.5 fill-current"
                  >
                    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
                  </svg>
                  <span>{t.settings.discordButton}</span>
                  <ExternalLink className="h-3 w-3 opacity-60" />
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Sticky Unsaved Changes Bar */}
      {isDirty && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[#c99c5e]/40 bg-[#1a1814] px-6 py-2.5 shadow-[0_-8px_24px_rgba(0,0,0,0.4)]">
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#eed49f]">
            <span className="h-2 w-2 rounded-full bg-[#c99c5e]" />
            <span>
              {isFr ? 'Modifications non sauvegardées' : 'You have unsaved changes'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleDiscard}
              className="nx-btn h-8 px-3 text-[11.5px]"
            >
              {isFr ? 'Annuler' : 'Discard'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="nx-btn-gold flex h-8 items-center gap-1.5 px-4 text-[11.5px] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {t.settings.save}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
