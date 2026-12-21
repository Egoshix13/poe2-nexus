import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  getDictionary,
  type Locale,
  type OAuthStatus,
  type Poe2BuildFile,
  type PoeCharacterSummary,
  type PoeCloudItemFilter,
  type PoeTradeLeague,
} from '@poe2-nexus/shared';
import {
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  copyClipboardText,
  disconnectOAuth,
  fetchPoeCharacterDetail,
  fetchPoeCharacters,
  fetchPoeCloudFilters,
  fetchTrade2Leagues,
  getOAuthStatus,
  openPoeUrl,
  saveLocalFilter,
  startOAuthLogin,
  subscribeTauriEvent,
  type DesktopAppSettings,
} from '../../lib/bridge';

interface AccountViewProps {
  settings: DesktopAppSettings;
  onSaveSettings: (next: DesktopAppSettings) => Promise<string[]>;
  onOAuthStatusChanged: (status: OAuthStatus) => void;
  onExportCharacterToBuild: (build: Poe2BuildFile) => void;
  locale: Locale;
}

type AccountSubTab = 'characters' | 'cloud-filters' | 'leagues';

export const AccountView: React.FC<AccountViewProps> = ({
  settings,
  onSaveSettings,
  onOAuthStatusChanged,
  onExportCharacterToBuild,
  locale,
}) => {
  const t = getDictionary(locale);
  const isFr = locale === 'fr';

  const [subTab, setSubTab] = useState<AccountSubTab>('characters');
  const [status, setStatus] = useState<OAuthStatus>({
    connected: false,
    scopes: [],
    encryptedStorage: 'Windows DPAPI (CryptProtectData)',
  });
  const [clientId, setClientId] = useState(settings.oauthClientId);
  const [redirectPortStr, setRedirectPortStr] = useState(
    String(settings.oauthRedirectPort || 48291)
  );
  const redirectPort = Math.max(1024, Math.min(65535, Number(redirectPortStr) || 48291));
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [exportingChar, setExportingChar] = useState<string | null>(null);
  const [installingFilterId, setInstallingFilterId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  const [characters, setCharacters] = useState<PoeCharacterSummary[]>([]);
  const [cloudFilters, setCloudFilters] = useState<PoeCloudItemFilter[]>([]);
  const [leagues, setLeagues] = useState<PoeTradeLeague[]>([]);

  const mountedRef = useRef(true);
  const refreshSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setClientId(settings.oauthClientId);
    setRedirectPortStr(String(settings.oauthRedirectPort || 48291));
  }, [settings.oauthClientId, settings.oauthRedirectPort]);

  const refreshAll = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    setLoading(true);
    try {
      const [st, lg] = await Promise.all([
        getOAuthStatus(),
        fetchTrade2Leagues(settings.workerUrl),
      ]);
      if (!mountedRef.current || seq !== refreshSeqRef.current) return;
      setStatus(st);
      onOAuthStatusChanged(st);
      setLeagues(lg);
      if (st.connected) {
        const [chars, flts] = await Promise.all([
          fetchPoeCharacters().catch(() => []),
          fetchPoeCloudFilters().catch(() => []),
        ]);
        if (!mountedRef.current || seq !== refreshSeqRef.current) return;
        setCharacters(chars);
        setCloudFilters(flts);
      } else {
        setCharacters([]);
        setCloudFilters([]);
      }
    } catch (err) {
      if (mountedRef.current && seq === refreshSeqRef.current) setBanner(String(err));
    } finally {
      if (mountedRef.current && seq === refreshSeqRef.current) setLoading(false);
    }
  }, [settings.workerUrl, onOAuthStatusChanged]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Keep AccountView synced when OAuth status changes from another window
  useEffect(() => {
    let active = true;
    let unsub: (() => void) | null = null;
    void subscribeTauriEvent<unknown>('nexus://oauth-status-updated', () => {
      if (active) void refreshAll();
    })
      .then((fn) => {
        if (!active) fn();
        else unsub = fn;
      })
      .catch(() => {});
    return () => {
      active = false;
      unsub?.();
    };
  }, [refreshAll]);

  const redirectUri = `http://127.0.0.1:${redirectPort}/oauth/callback`;

  const handleConnect = async () => {
    const trimmed = clientId.trim();
    if (!trimmed) {
      setBanner(
        isFr
          ? 'Saisis d’abord ton Client ID public GGG OAuth 2.1 enregistré.'
          : 'Enter your registered GGG OAuth 2.1 Public Client ID first.'
      );
      return;
    }
    if (connecting) return;
    setConnecting(true);
    setBanner(null);
    try {
      await onSaveSettings({
        ...settings,
        oauthClientId: trimmed,
        oauthRedirectPort: redirectPort,
      });
      const st = await startOAuthLogin(trimmed, redirectPort);
      if (!mountedRef.current) return;
      setStatus(st);
      onOAuthStatusChanged(st);
      setBanner(
        isFr
          ? `Connecté en tant que ${st.accountName || 'Compte Path of Exile'} (coffre DPAPI actif).`
          : `Connected as ${st.accountName || 'Path of Exile Account'} (DPAPI vault active).`
      );
      await refreshAll();
    } catch (err) {
      if (mountedRef.current) setBanner(String(err));
    } finally {
      if (mountedRef.current) setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    if (disconnecting) return;
    setDisconnecting(true);
    try {
      await disconnectOAuth();
      if (!mountedRef.current) return;
      const next: OAuthStatus = {
        connected: false,
        scopes: [],
        encryptedStorage: status.encryptedStorage,
      };
      setStatus(next);
      onOAuthStatusChanged(next);
      setCharacters([]);
      setCloudFilters([]);
      setBanner(
        isFr
          ? 'Déconnecté et coffre OAuth chiffré effacé.'
          : 'Disconnected and wiped encrypted OAuth vault.'
      );
    } catch (err) {
      if (mountedRef.current) setBanner(String(err));
    } finally {
      if (mountedRef.current) setDisconnecting(false);
    }
  };

  const handleExportChar = async (char: PoeCharacterSummary) => {
    if (exportingChar) return;
    setExportingChar(char.name);
    try {
      const detail = await fetchPoeCharacterDetail(char.name);
      if (!mountedRef.current) return;
      const characterObj = (detail.character || detail) as Record<string, unknown>;
      const passivesRaw = (characterObj.passives || {}) as Record<string, unknown>;
      const hashes = Array.isArray(passivesRaw.hashes)
        ? (passivesRaw.hashes as Array<string | number>).map(String)
        : [];
      const build: Poe2BuildFile = {
        name: `${char.name} (${char.class} Lv${char.level})`,
        author: status.accountName || 'PoE2 Account',
        ascendancy: char.class,
        description: `Imported from PoE2 League: ${char.league}`,
        passives: hashes,
        skills: [],
        inventory_slots: [],
      };
      onExportCharacterToBuild(build);
    } catch (err) {
      if (mountedRef.current) {
        setBanner(
          isFr
            ? `Erreur d’export personnage : ${String(err)}`
            : `Character export error: ${String(err)}`
        );
      }
    } finally {
      if (mountedRef.current) setExportingChar(null);
    }
  };

  const handleInstallCloudFilter = async (f: PoeCloudItemFilter) => {
    if (!f.filter) {
      setBanner(
        isFr
          ? `Le filtre « ${f.filter_name} » ne contient pas de source brute dans la réponse.`
          : `Filter "${f.filter_name}" has no raw filter body in list response.`
      );
      return;
    }
    if (installingFilterId) return;
    setInstallingFilterId(f.id);
    try {
      const cleaned = f.filter_name
        .trim()
        .replace(/\.filter$/i, '')
        .replace(/[^A-Za-z0-9 _\-().]/g, '_')
        .replace(/\.{2,}/g, '_')
        .replace(/^\.+|\.+$/g, '')
        .slice(0, 80);
      const safeName = `${cleaned || 'poe2_cloud_filter'}.filter`;
      await saveLocalFilter(settings.poe2DocsPath, safeName, f.filter);
      if (mountedRef.current) {
        setBanner(
          locale === 'fr'
            ? `Filtre cloud « ${safeName} » installé dans ton dossier PoE2 local.`
            : `Installed cloud filter "${safeName}" into your local PoE2 folder.`
        );
      }
    } catch (err) {
      if (mountedRef.current) setBanner(String(err));
    } finally {
      if (mountedRef.current) setInstallingFilterId(null);
    }
  };

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-[#111110] p-4 text-xs text-[#ece9e2]">
      {/* Header Bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-[14px] font-semibold text-[#ece9e2]">
            {t.account.title}
          </h1>
          <span
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-[11px] font-medium ${
              status.connected
                ? 'border-[#4eae80]/40 bg-[#4eae80]/14 text-[#7fd1a8]'
                : 'border-[rgba(245,240,230,0.09)] bg-[rgba(245,240,230,0.03)] text-[#938e85]'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                status.connected ? 'bg-[#4eae80]' : 'bg-[#747068]'
              }`}
            />
            {status.connected
              ? `${status.accountName || t.account.statusConnected}`
              : t.account.statusDisconnected}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void refreshAll()}
          disabled={loading}
          className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {t.account.refreshAccount}
        </button>
      </div>

      {banner && (
        <div className="flex shrink-0 items-center justify-between rounded-lg border border-[#c99c5e]/35 bg-[#1a1a18] px-4 py-2 text-[11.5px] text-[#eed49f]">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="rounded-md px-1.5 text-[#938e85] hover:text-[#ece9e2]"
          >
            ×
          </button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 overflow-y-auto lg:grid-cols-12">
        {/* Left Column (5/12): OAuth 2.1 PKCE Vault Configuration */}
        <section className="flex flex-col gap-3.5 lg:col-span-5">
          <div className="space-y-3 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-4">
            <div className="flex items-center gap-2 font-display text-[13px] font-semibold text-[#ece9e2]">
              <KeyRound className="h-3.5 w-3.5 text-[#c99c5e]" />
              GGG OAuth 2.1 (PKCE S256)
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] text-[#938e85]">{t.account.clientIdLabel}</span>
              <input
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="e.g. poe2nexus"
                className="nx-input h-8 w-full px-2.5 font-mono-num text-xs"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] text-[#938e85]">{t.account.redirectPortLabel}</span>
              <input
                type="number"
                min={1024}
                max={65535}
                value={redirectPortStr}
                onChange={(e) => setRedirectPortStr(e.target.value)}
                onBlur={() => setRedirectPortStr(String(redirectPort))}
                className="nx-input h-8 w-full px-2.5 font-mono-num text-xs"
              />
            </label>

            <div className="space-y-1">
              <span className="text-[11px] text-[#747068]">{t.account.redirectUriHelper}</span>
              <div className="flex items-center gap-1.5 rounded-md border border-[rgba(245,240,230,0.09)] bg-[#131311] px-2.5 py-1.5 font-mono-num text-[11px] text-[#eed49f]">
                <span className="min-w-0 flex-1 truncate">{redirectUri}</span>
                <button
                  type="button"
                  aria-label="Copy redirect URI"
                  onClick={() => {
                    void copyClipboardText(redirectUri).catch(() => {});
                    setCopiedUri(true);
                    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
                    copyTimerRef.current = window.setTimeout(() => {
                      setCopiedUri(false);
                      copyTimerRef.current = null;
                    }, 1400);
                  }}
                  className="text-[#938e85] hover:text-[#ece9e2]"
                >
                  {copiedUri ? (
                    <Check className="h-3.5 w-3.5 text-[#4eae80]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={connecting}
                onClick={() => void handleConnect()}
                className="nx-btn-primary flex h-8 flex-1 items-center justify-center gap-1.5 px-3 text-[11.5px]"
              >
                <LogIn className="h-3.5 w-3.5" />
                {connecting ? t.account.connecting : t.account.connectBtn}
              </button>
              {status.connected && (
                <button
                  type="button"
                  disabled={disconnecting}
                  onClick={() => void handleDisconnect()}
                  className="flex h-8 items-center gap-1.5 rounded-md border border-[#d85c5c]/45 bg-[#d85c5c]/14 px-3 text-[11.5px] font-medium text-[#f2b3b3] transition-colors hover:bg-[#d85c5c]/22 disabled:opacity-45"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {t.account.disconnectBtn}
                </button>
              )}
            </div>
          </div>

          {/* Windows DPAPI Vault Info */}
          <div className="rounded-lg border border-[#4eae80]/30 bg-[#4eae80]/[0.07] p-4">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-[#7fd1a8]">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              {status.encryptedStorage}
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#b5b0a6]">
              {t.account.vaultNote}
            </p>
            {status.connected && (
              <div className="mt-2.5 space-y-0.5 border-t border-[#4eae80]/20 pt-2 font-mono-num text-[10.5px] text-[#ece9e2]">
                <div>
                  {isFr ? 'Compte' : 'Account'}: {status.accountName}
                </div>
                {status.guild && (
                  <div>
                    {isFr ? 'Guilde' : 'Guild'}: {status.guild}
                  </div>
                )}
                <div>Scopes: {status.scopes.join(', ')}</div>
              </div>
            )}
          </div>

          {/* GGG OAuth Setup Guide */}
          <div className="rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-4">
            <div className="font-display text-[12.5px] font-semibold text-[#ece9e2]">
              {t.account.oauthSetupTitle}
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#938e85]">
              {t.account.oauthSetupBody}
            </p>
            <button
              type="button"
              onClick={() =>
                void openPoeUrl('https://www.pathofexile.com/developer/docs/authorization').catch(
                  () => {}
                )
              }
              className="nx-btn mt-3 flex items-center gap-1.5 px-3 py-1.5 text-[11px]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {t.account.openDevDocs}
            </button>
          </div>
        </section>

        {/* Right Column (7/12): Characters, Cloud Filters & Live PoE2 1.0 Leagues */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] lg:col-span-7">
          <div className="flex shrink-0 items-center justify-between border-b border-[rgba(245,240,230,0.08)] bg-[#161614] px-4 py-2">
            <div className="nx-segment">
              {(
                [
                  ['characters', t.account.tabCharacters, characters.length],
                  ['cloud-filters', t.account.tabCloudFilters, cloudFilters.length],
                  ['leagues', t.account.tabLeagues, leagues.length],
                ] as const
              ).map(([id, label, count]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSubTab(id)}
                  className={`nx-segment-btn ${subTab === id ? 'nx-segment-btn-active' : ''}`}
                >
                  {label} <span className="font-mono-num opacity-65">({count})</span>
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {subTab === 'characters' && (
              <>
                {characters.length === 0 ? (
                  <div className="rounded-lg border border-[rgba(245,240,230,0.07)] bg-[#131311] p-5 text-[#938e85]">
                    <div className="flex items-center gap-2 font-medium text-[#ece9e2]">
                      <Users className="h-4 w-4 text-[#c99c5e]" />
                      {t.account.tabCharacters}
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed">
                      {t.account.noCharacters}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[rgba(245,240,230,0.06)] overflow-hidden rounded-lg border border-[rgba(245,240,230,0.08)]">
                    {characters.map((ch) => (
                      <div
                        key={ch.id || ch.name}
                        className="flex items-center justify-between gap-3 bg-[#131311] px-4 py-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <UserCheck className="h-3.5 w-3.5 text-[#c99c5e]" />
                            <span className="font-semibold text-[#ece9e2]">{ch.name}</span>
                            <span className="font-mono-num text-[11px] text-[#eed49f]">
                              Lv {ch.level}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#747068]">
                            {ch.class} · {ch.league}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={exportingChar === ch.name}
                          onClick={() => void handleExportChar(ch)}
                          className="nx-btn-primary px-3 py-1.5 text-[11px]"
                        >
                          {t.account.exportToBuild}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {subTab === 'cloud-filters' && (
              <>
                {cloudFilters.length === 0 ? (
                  <div className="rounded-lg border border-[rgba(245,240,230,0.07)] bg-[#131311] p-5 text-[#938e85]">
                    <div className="flex items-center gap-2 font-medium text-[#ece9e2]">
                      <Cloud className="h-4 w-4 text-[#c99c5e]" />
                      {t.account.tabCloudFilters}
                    </div>
                    <p className="mt-1.5 text-[11.5px]">
                      {isFr
                        ? 'Connecte ton compte via OAuth 2.1 (account:item_filter) pour synchroniser tes filtres cloud Path of Exile 2.'
                        : 'Connect via OAuth 2.1 (account:item_filter) to sync filters with your Path of Exile 2 account.'}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[rgba(245,240,230,0.06)] overflow-hidden rounded-lg border border-[rgba(245,240,230,0.08)]">
                    {cloudFilters.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between gap-3 bg-[#131311] px-4 py-3"
                      >
                        <div>
                          <div className="font-semibold text-[#ece9e2]">{f.filter_name}</div>
                          <div className="font-mono-num text-[10.5px] text-[#747068]">
                            {f.realm || 'poe2'} · {f.version || '—'} ·{' '}
                            {f.description || (isFr ? 'Sans description' : 'No description')}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={installingFilterId === f.id}
                          onClick={() => void handleInstallCloudFilter(f)}
                          className="nx-btn flex items-center gap-1.5 px-3 py-1.5 text-[11px]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {t.account.downloadFilter}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {subTab === 'leagues' && (
              <div className="divide-y divide-[rgba(245,240,230,0.06)] overflow-hidden rounded-lg border border-[rgba(245,240,230,0.08)]">
                {leagues.map((lg) => (
                  <div
                    key={lg.id}
                    className="flex items-center justify-between bg-[#131311] px-4 py-3"
                  >
                    <div>
                      <div className="font-semibold text-[#ece9e2]">{lg.text || lg.id}</div>
                      <div className="font-mono-num text-[10.5px] text-[#747068]">
                        Realm: {lg.realm} ·{' '}
                        {isFr
                          ? 'Ligue officielle GGG Trade2 active'
                          : 'Live Official GGG Trade2 League'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void openPoeUrl(
                          `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(lg.id)}`
                        ).catch(() => {})
                      }
                      className="nx-btn flex items-center gap-1.5 px-3 py-1 text-[11px]"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Trade2
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
