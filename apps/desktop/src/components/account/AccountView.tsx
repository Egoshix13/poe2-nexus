import React, { useCallback, useEffect, useState } from 'react';
import {
  getDictionary,
  type AppSettings,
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
  disconnectOAuth,
  fetchPoeCharacterDetail,
  fetchPoeCharacters,
  fetchPoeCloudFilters,
  fetchTrade2Leagues,
  getOAuthStatus,
  openPoeUrl,
  saveLocalFilter,
  startOAuthLogin,
} from '../../lib/bridge';

interface AccountViewProps {
  settings: AppSettings;
  onSaveSettings: (next: AppSettings) => Promise<string[]>;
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
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  const [characters, setCharacters] = useState<PoeCharacterSummary[]>([]);
  const [cloudFilters, setCloudFilters] = useState<PoeCloudItemFilter[]>([]);
  const [leagues, setLeagues] = useState<PoeTradeLeague[]>([]);

  useEffect(() => {
    setClientId(settings.oauthClientId);
    setRedirectPortStr(String(settings.oauthRedirectPort || 48291));
  }, [settings.oauthClientId, settings.oauthRedirectPort]);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [st, lg] = await Promise.all([
        getOAuthStatus(),
        fetchTrade2Leagues(settings.workerUrl),
      ]);
      setStatus(st);
      onOAuthStatusChanged(st);
      setLeagues(lg);
      if (st.connected) {
        const [chars, flts] = await Promise.all([
          fetchPoeCharacters().catch(() => []),
          fetchPoeCloudFilters().catch(() => []),
        ]);
        setCharacters(chars);
        setCloudFilters(flts);
      } else {
        setCharacters([]);
        setCloudFilters([]);
      }
    } catch (err) {
      setBanner(String(err));
    } finally {
      setLoading(false);
    }
  }, [settings.workerUrl, onOAuthStatusChanged]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const redirectUri = `http://127.0.0.1:${redirectPort}/oauth/callback`;

  const handleConnect = async () => {
    const trimmed = clientId.trim();
    if (!trimmed) {
      setBanner('Enter your registered GGG OAuth 2.1 Public Client ID first.');
      return;
    }
    setConnecting(true);
    setBanner(null);
    try {
      await onSaveSettings({
        ...settings,
        oauthClientId: trimmed,
        oauthRedirectPort: redirectPort,
      });
      const st = await startOAuthLogin(trimmed, redirectPort);
      setStatus(st);
      onOAuthStatusChanged(st);
      setBanner(`Connected as ${st.accountName || 'Path of Exile Account'} (DPAPI vault active).`);
      await refreshAll();
    } catch (err) {
      setBanner(String(err));
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      await disconnectOAuth();
      const next: OAuthStatus = {
        connected: false,
        scopes: [],
        encryptedStorage: status.encryptedStorage,
      };
      setStatus(next);
      onOAuthStatusChanged(next);
      setCharacters([]);
      setCloudFilters([]);
      setBanner('Disconnected and wiped encrypted OAuth vault.');
    } catch (err) {
      setBanner(String(err));
    }
  };

  const handleExportChar = async (char: PoeCharacterSummary) => {
    try {
      const detail = await fetchPoeCharacterDetail(char.name);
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
      setBanner(`Character export error: ${String(err)}`);
    }
  };

  const handleInstallCloudFilter = async (f: PoeCloudItemFilter) => {
    if (!f.filter) {
      setBanner(`Filter "${f.filter_name}" has no raw filter body in list response.`);
      return;
    }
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
      setBanner(
        locale === 'fr'
          ? `Filtre cloud « ${safeName} » installé dans ton dossier PoE2 local.`
          : `Installed cloud filter "${safeName}" into your local PoE2 folder.`
      );
    } catch (err) {
      setBanner(String(err));
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#070708] text-xs">
      {/* 38px Header */}
      <div className="flex h-[38px] shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0a0a0c] px-3">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display text-xs font-bold tracking-[0.14em] text-[#e4c580] uppercase">
            {t.account.title}
          </h1>
          <span
            className={`flex items-center gap-1.5 border px-2 py-0.5 font-mono-num text-[10px] uppercase ${
              status.connected
                ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                : 'border-white/10 bg-white/[0.03] text-stone-400'
            }`}
          >
            <span className={`h-1.5 w-1.5 ${status.connected ? 'bg-[#3db885]' : 'bg-stone-500'}`} />
            {status.connected
              ? `${status.accountName || t.account.statusConnected}`
              : t.account.statusDisconnected}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void refreshAll()}
          className="flex h-6.5 items-center gap-1.5 border border-white/12 px-2.5 text-[10px] font-semibold text-stone-300 uppercase hover:border-[#c8a258] hover:text-[#e4c580]"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          {t.account.refreshAccount}
        </button>
      </div>

      {banner && (
        <div className="flex items-center justify-between border-b border-[#c8a258]/35 bg-[#15120a] px-3 py-1.5 font-mono-num text-[11px] text-[#f2dfb3]">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner(null)} className="text-stone-400 hover:text-white">
            ×
          </button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-white/[0.08] overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Left Column (5/12): OAuth 2.1 PKCE Vault Configuration */}
        <section className="space-y-4 p-5 lg:col-span-5">
          <div className="flex items-center gap-2 font-mono-num text-[10px] font-semibold tracking-wider text-[#c8a258] uppercase">
            <KeyRound className="h-3.5 w-3.5" />
            01 · GGG OAuth 2.1 (PKCE S256 Loopback)
          </div>

          <div className="space-y-3 border border-white/10 bg-[#0b0b0e] p-4">
            <label className="block space-y-1">
              <span className="text-[11px] text-stone-400">{t.account.clientIdLabel}</span>
              <input
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="e.g. poe2nexus"
                className="nx-input h-8 w-full px-2.5 font-mono-num text-xs"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] text-stone-400">{t.account.redirectPortLabel}</span>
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
              <span className="text-[10px] text-stone-500">{t.account.redirectUriHelper}</span>
              <div className="flex items-center gap-1.5 border border-white/10 bg-[#050507] px-2.5 py-1.5 font-mono-num text-[11px] text-[#e4c580]">
                <span className="min-w-0 flex-1 truncate">{redirectUri}</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(redirectUri);
                    setCopiedUri(true);
                    setTimeout(() => setCopiedUri(false), 1400);
                  }}
                  className="text-stone-400 hover:text-white"
                >
                  {copiedUri ? <Check className="h-3.5 w-3.5 text-[#3db885]" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={connecting}
                onClick={() => void handleConnect()}
                className="nx-btn-gold flex h-8 flex-1 items-center justify-center gap-1.5 px-3 text-[10px] font-semibold tracking-wider uppercase disabled:opacity-50"
              >
                <LogIn className="h-3.5 w-3.5" />
                {connecting ? t.account.connecting : t.account.connectBtn}
              </button>
              {status.connected && (
                <button
                  type="button"
                  onClick={() => void handleDisconnect()}
                  className="flex h-8 items-center gap-1.5 border border-rose-500/40 bg-rose-950/30 px-3 text-[10px] font-semibold text-rose-200 uppercase hover:bg-rose-900/40"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {t.account.disconnectBtn}
                </button>
              )}
            </div>
          </div>

          {/* Windows DPAPI Vault Info */}
          <div className="border border-emerald-500/25 bg-emerald-950/15 p-3.5">
            <div className="flex items-center gap-2 font-mono-num text-[10px] font-semibold text-emerald-300 uppercase">
              <ShieldCheck className="h-4 w-4" />
              {status.encryptedStorage}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-stone-400">{t.account.vaultNote}</p>
            {status.connected && (
              <div className="mt-2 space-y-0.5 border-t border-emerald-500/20 pt-2 font-mono-num text-[10px] text-stone-300">
                <div>Account: {status.accountName}</div>
                {status.guild && <div>Guild: {status.guild}</div>}
                <div>Scopes: {status.scopes.join(', ')}</div>
              </div>
            )}
          </div>

          {/* GGG OAuth Setup Guide */}
          <div className="border border-white/10 bg-[#0b0b0e] p-3.5">
            <div className="font-mono-num text-[10px] font-semibold text-[#e4c580] uppercase">
              {t.account.oauthSetupTitle}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-stone-400">
              {t.account.oauthSetupBody}
            </p>
            <button
              type="button"
              onClick={() => void openPoeUrl('https://www.pathofexile.com/developer/docs/authorization')}
              className="mt-2.5 flex items-center gap-1.5 border border-[#c8a258]/40 px-2.5 py-1 font-mono-num text-[10px] text-[#e4c580] uppercase hover:bg-[#c8a258]/10"
            >
              <ExternalLink className="h-3 w-3" />
              {t.account.openDevDocs}
            </button>
          </div>
        </section>

        {/* Right Column (7/12): Characters, Cloud Filters & Live PoE2 1.0 Leagues */}
        <section className="flex flex-col lg:col-span-7">
          <div className="flex h-[36px] shrink-0 items-center gap-1 border-b border-white/[0.08] bg-[#09090b] px-4">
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
                className={`px-3 py-1 font-mono-num text-[10px] font-semibold uppercase ${
                  subTab === id
                    ? 'border-b-2 border-b-[#c8a258] text-[#f2dfb3]'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                {label} ({count})
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {subTab === 'characters' && (
              <>
                {characters.length === 0 ? (
                  <div className="border border-white/10 bg-[#0b0b0e] p-5 text-stone-400">
                    <div className="flex items-center gap-2 font-semibold text-stone-200">
                      <Users className="h-4 w-4 text-[#c8a258]" />
                      {t.account.tabCharacters}
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed">{t.account.noCharacters}</p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06] border border-white/10">
                    {characters.map((ch) => (
                      <div
                        key={ch.id || ch.name}
                        className="flex items-center justify-between gap-3 bg-[#0a0a0d] px-3.5 py-2.5"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <UserCheck className="h-3.5 w-3.5 text-[#c8a258]" />
                            <span className="font-semibold text-stone-100">{ch.name}</span>
                            <span className="font-mono-num text-[10px] text-[#e4c580]">
                              Lv {ch.level}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono-num text-[10px] text-stone-500">
                            {ch.class} · {ch.league}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleExportChar(ch)}
                          className="nx-btn-gold px-2.5 py-1 text-[10px] font-semibold uppercase"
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
                  <div className="border border-white/10 bg-[#0b0b0e] p-5 text-stone-400">
                    <div className="flex items-center gap-2 font-semibold text-stone-200">
                      <Cloud className="h-4 w-4 text-[#c8a258]" />
                      {t.account.tabCloudFilters}
                    </div>
                    <p className="mt-1.5 text-[11px]">
                      Connect via OAuth 2.1 (`account:item_filter`) to sync filters with your Path of Exile 2 account.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06] border border-white/10">
                    {cloudFilters.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between gap-3 bg-[#0a0a0d] px-3.5 py-2.5"
                      >
                        <div>
                          <div className="font-semibold text-stone-100">{f.filter_name}</div>
                          <div className="font-mono-num text-[10px] text-stone-500">
                            {f.realm || 'poe2'} · {f.version || '—'} · {f.description || 'No description'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleInstallCloudFilter(f)}
                          className="flex items-center gap-1 border border-white/15 px-2.5 py-1 text-[10px] text-stone-200 uppercase hover:border-[#c8a258]"
                        >
                          <Download className="h-3 w-3" />
                          {t.account.downloadFilter}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {subTab === 'leagues' && (
              <div className="space-y-3">
                <div className="divide-y divide-white/[0.06] border border-white/10">
                  {leagues.map((lg) => (
                    <div
                      key={lg.id}
                      className="flex items-center justify-between bg-[#0a0a0d] px-3.5 py-2.5"
                    >
                      <div>
                        <div className="font-semibold text-[#f2dfb3]">{lg.text || lg.id}</div>
                        <div className="font-mono-num text-[10px] text-stone-500">
                          Realm: {lg.realm} · Live Official GGG Trade2 League
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void openPoeUrl(
                            `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(lg.id)}`
                          )
                        }
                        className="flex items-center gap-1 border border-white/12 px-2.5 py-1 font-mono-num text-[10px] text-stone-300 uppercase hover:border-[#c8a258] hover:text-[#e4c580]"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Trade2
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
