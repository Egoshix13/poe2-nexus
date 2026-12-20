/**
 * Read-Only PoE2 1.0 `Client.txt` Log Parser & Live Map / Session Analytics
 * Matches real Path of Exile 2 (1.0) client log syntax:
 * - Instance generation (`Generating level 79 area "MapFrozenFalls" with seed 2795429318`)
 * - Localized scene names (`[SCENE] Set Source [Frozen Falls]`), filtering UI scenes (`Atlas`, `(null)`, `(unknown)`)
 * - Portal re-entry deduplication by `(areaId, areaSeed)` so dumping loot or dying doesn't double-count maps
 * - Client PID / restart session boundary detection (prevents overnight idle gaps from polluting stats)
 * - AFK mode tracking (EN & FR) subtracted from active map time & pace
 * - Deaths per map, level-ups, character/ascendancy detection, loading screen durations & whispers
 */

export type ClientZoneKind = 'map' | 'boss' | 'hideout' | 'town' | 'campaign';
export type ClientSessionScope = 'current' | 'all';

export interface ParseClientLogOptions {
  nowMs?: number;
  scope?: ClientSessionScope;
  sessionResetAtIso?: string | null;
}

export interface ClientZoneRun {
  id: string;
  zoneName: string;
  areaId?: string;
  areaSeed?: string;
  areaLevel?: number;
  waystoneTier?: number;
  kind: ClientZoneKind;
  clientPid?: string;
  enteredAt: string;
  leftAt?: string;
  durationSec: number;
  afkSec: number;
  activeDurationSec: number;
  deaths: number;
  isHideoutOrTown: boolean;
  loadTimeSec?: number;
  isOngoing?: boolean;
}

export interface ClientMapRun {
  id: string;
  zoneName: string;
  areaId?: string;
  areaSeed?: string;
  areaLevel?: number;
  waystoneTier?: number;
  kind: 'map' | 'boss' | 'campaign';
  startedAt: string;
  endedAt?: string;
  activeDurationSec: number;
  afkSec: number;
  portals: number;
  deaths: number;
  loadTimeSec?: number;
  status: 'active' | 'completed';
}

export interface ClientWhisper {
  id: string;
  direction: 'in' | 'out';
  player: string;
  message: string;
  timestamp: string;
  isTrade: boolean;
  tradeItem?: string;
  tradePrice?: string;
}

export interface WhisperQuickReply {
  id: string;
  labelEn: string;
  labelFr: string;
  command: string;
}

/**
 * Generates ToS-compliant 1-click clipboard reply strings for incoming trade whispers
 * (user pastes in PoE2 chat — zero automated keystrokes or macros).
 */
export function buildTradeWhisperReplies(player: string): WhisperQuickReply[] {
  const safePlayer = player.replace(/[\r\n]/g, '').trim();
  return [
    { id: 'invite', labelEn: 'Invite', labelFr: 'Inviter', command: `/invite ${safePlayer}` },
    { id: 'wait', labelEn: '1 min', labelFr: '1 min', command: `@${safePlayer} 1 min, finishing map!` },
    { id: 'sold', labelEn: 'Sold', labelFr: 'Vendu', command: `@${safePlayer} Sorry, already sold!` },
    { id: 'thanks', labelEn: 'TY', labelFr: 'Merci', command: `@${safePlayer} ty gl!` },
  ];
}

export interface ClientMilestone {
  id: string;
  kind: 'death' | 'level_up';
  character: string;
  detail: string;
  zoneName?: string;
  timestamp: string;
}

export interface ClientSessionSummary {
  currentZone: string | null;
  currentZoneAreaId?: string;
  currentZoneLevel?: number;
  currentZoneWaystoneTier?: number;
  currentZoneKind: ClientZoneKind | null;
  currentZoneEnteredAt?: string;
  currentZoneAfkSec: number;
  currentZonePortals: number;
  currentZoneDeaths: number;
  currentZoneIsHideout: boolean;
  isAfk: boolean;
  afkStartedAt?: string;
  characterName?: string;
  characterAscendancy?: string;
  characterLevel?: number;
  sessionStartedAt?: string;
  sessionDurationSec: number;
  totalMapsRun: number;
  bossesRun: number;
  avgMapDurationSec: number;
  mapsPerHour: number;
  hideoutRatioPct: number;
  totalMapTimeSec: number;
  totalHideoutTimeSec: number;
  totalAfkTimeSec: number;
  fastestMap?: { zoneName: string; durationSec: number; waystoneTier?: number };
  slowestMap?: { zoneName: string; durationSec: number; waystoneTier?: number };
  deathsCount: number;
  levelUpsCount: number;
  activeMapRun: ClientMapRun | null;
  mapRuns: ClientMapRun[];
  whispers: ClientWhisper[];
  recentZones: ClientZoneRun[];
  milestones: ClientMilestone[];
  lastLogTimestamp?: string;
  linesParsed: number;
  sessionCountInLog: number;
  scope: ClientSessionScope;
}

const LOG_PREFIX_RE =
  /^(\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2}:\d{2})\s+\d+\s+[0-9a-f]+\s+\[\w+\s+Client\s+(\d+)\]\s+(.*)$/i;
const GEN_AREA_RE = /^Generating level (\d+) area "([^"]+)" with seed (\d+)/i;
const SCENE_SOURCE_RE = /^\[SCENE\]\s+Set Source \[([^\]]+)\]/i;
const LOAD_SCREEN_RE = /^\[LOADING SCREEN\]\s+\(([^)]+)\)\s+Duration\s*=\s*([0-9.]+)\s+seconds/i;
const WHISPER_RE = /^@(From|To|De|À)\s+(?:<[^>]+>\s+)?([^:]+):\s*(.*)$/;
const SLAIN_RE = /^:\s+(.+?)\s+(?:has been slain|a été tuée?|est morte?|a péri)[.!]?$/i;
const LEVEL_UP_RE = /^:\s+(.+?)\s+\(([^)]+)\)\s+(?:is now level|a atteint le niveau)\s+(\d+)/i;
const AFK_ON_RE = /^:\s+(?:AFK mode is now ON|Le mode AFK est maintenant ACTIV)/i;
const AFK_OFF_RE = /^:\s+(?:AFK mode is now OFF|Le mode AFK est maintenant D[ÉE]SACTIV)/i;

const IGNORED_SCENES = new Set([
  '(null)',
  '(unknown)',
  'atlas',
  'character select',
  'sélection de personnage',
  'login',
  'connexion',
  'title',
  'passive skill tree',
  'arbre des talents passifs',
  'world map',
  'carte du monde',
  'loading',
  'chargement',
]);

function parseLogTimestamp(ts: string): Date {
  const isoLike = ts.replace(/\//g, '-').replace(' ', 'T');
  const d = new Date(isoLike);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

export function prettifyAreaId(areaId: string): string {
  const raw = areaId.trim();
  if (!raw) return 'Unknown Area';

  if (/^MapUberBoss_?/i.test(raw)) {
    const suffix = raw.replace(/^MapUberBoss_?/i, '').replace(/_/g, ' ');
    return suffix ? `Uber Boss: ${splitCamel(suffix)}` : 'Uber Boss';
  }
  if (/^Hideout/i.test(raw)) {
    const rest = raw.replace(/^Hideout(?:Blank)?_?/i, '');
    return rest ? `${splitCamel(rest)} Hideout` : 'Hideout';
  }
  if (/^Map_?/i.test(raw)) {
    const rest = raw.replace(/^Map_?/i, '');
    return splitCamel(rest);
  }
  return splitCamel(raw);
}

function splitCamel(input: string): string {
  return input
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyZoneKind(zoneName: string, areaId?: string, areaLevel?: number): ClientZoneKind {
  const z = zoneName.toLowerCase();
  const a = (areaId || '').toLowerCase();

  if (
    a.startsWith('hideout') ||
    a.includes('hideout') ||
    z.includes('hideout') ||
    z.includes('repaire')
  ) {
    return 'hideout';
  }

  // Must run BEFORE `map` / `/endgame/` so EndgameHub / Ziggurat Refuge is classified as town,
  // while maps like `MapGhostTown` still fall through to `'map'`!
  if (
    a.includes('endgamehub') ||
    (!a.startsWith('map') &&
      (a.includes('town') ||
        z.includes('encampment') ||
        z.includes('campement') ||
        z.includes('refuge') ||
        z.includes('caravan') ||
        z.includes('caravane') ||
        z.includes('ziggurat') ||
        z.includes('ziggourat') ||
        z.includes('last bastion')))
  ) {
    return 'town';
  }

  if (
    /uberboss|pinnacle|arbiter|citadel|trialmaster|kinginthemists|xesht|olroth|kosis|bloodlord|boss_/i.test(
      a
    ) ||
    /uber boss|pinnacle|arbiter|xesht|olroth|trialmaster|simulacrum/i.test(z)
  ) {
    return 'boss';
  }

  if (
    a.startsWith('map') ||
    /sanctum|trial|ultimatum|sekhema|expedition|breach|delirium|ritual|endgame/i.test(a) ||
    (areaLevel !== undefined && areaLevel >= 65 && !/^(?:(?:c_)?g\d|act)/i.test(a))
  ) {
    return 'map';
  }

  return 'campaign';
}

function computeWaystoneTier(kind: ClientZoneKind, areaLevel?: number): number | undefined {
  if ((kind === 'map' || kind === 'boss') && areaLevel !== undefined && areaLevel >= 65) {
    return areaLevel - 64;
  }
  return undefined;
}

function parseTradeWhisperMeta(msg: string): { tradeItem?: string; tradePrice?: string } {
  const bounded = msg.length > 512 ? msg.slice(0, 512) : msg;
  const m =
    /would like to buy your\s+([^\r\n]{1,120}?)\s+listed for\s+([0-9.]+\s+[A-Za-z ]{1,40}?)(?:\s+in\s+|\s*\(|$)/i.exec(
      bounded
    );
  if (m) {
    return { tradeItem: m[1].trim(), tradePrice: m[2].trim() };
  }
  const mFr =
    /acheter votre\s+([^\r\n]{1,120}?)\s+(?:affiché|listé) pour\s+([0-9.]+\s+[A-Za-zÀ-ÿ ]{1,40}?)(?:\s+dans\s+|\s*\(|$)/i.exec(
      bounded
    );
  if (mFr) {
    return { tradeItem: mFr[1].trim(), tradePrice: mFr[2].trim() };
  }
  return {};
}

function isTradeMessage(msg: string): boolean {
  const m = msg.toLowerCase();
  return (
    m.includes('would like to buy') ||
    m.includes('listed for') ||
    m.includes('stash tab') ||
    m.includes('want to buy') ||
    m.includes('wtb') ||
    m.includes('acheter votre') ||
    m.includes('affiché pour') ||
    m.includes('listé pour') ||
    m.includes('onglet de réserve')
  );
}

export function formatClockDuration(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

/**
 * Computes the live 1-second active chrono for the current zone (excluding accumulated AFK time).
 * If currently AFK, freezes the active chrono at the moment AFK started.
 */
export function computeLiveZoneElapsedSec(summary: ClientSessionSummary, nowMs = Date.now()): number {
  if (!summary.currentZoneEnteredAt) return 0;
  const enteredMs = new Date(summary.currentZoneEnteredAt).getTime();
  if (Number.isNaN(enteredMs)) return 0;
  const endMs =
    summary.isAfk && summary.afkStartedAt
      ? Math.max(enteredMs, new Date(summary.afkStartedAt).getTime())
      : nowMs;
  const wallSec = Math.max(0, Math.floor((endMs - enteredMs) / 1000));
  return Math.max(0, wallSec - (summary.currentZoneAfkSec || 0));
}

interface InternalZone extends ClientZoneRun {
  enteredMs: number;
  leftMs?: number;
  sessionIdx: number;
  fromGenArea: boolean;
}

export function parseClientLogLines(
  rawChunk: string,
  nowMsOrOptions: number | ParseClientLogOptions = Date.now()
): ClientSessionSummary {
  const opts: ParseClientLogOptions =
    typeof nowMsOrOptions === 'number' ? { nowMs: nowMsOrOptions } : nowMsOrOptions;
  const nowMs = opts.nowMs ?? Date.now();
  const scope: ClientSessionScope = opts.scope ?? 'all';
  const resetMs =
    opts.sessionResetAtIso && !Number.isNaN(new Date(opts.sessionResetAtIso).getTime())
      ? new Date(opts.sessionResetAtIso).getTime()
      : null;

  const lines = rawChunk.split(/\r?\n/);
  const allZones: InternalZone[] = [];
  const allWhispers: (ClientWhisper & { tsMs: number; sessionIdx: number })[] = [];
  const allMilestones: (ClientMilestone & { tsMs: number; sessionIdx: number })[] = [];

  let currentSessionIdx = 0;
  let lastPid: string | null = null;
  let lastLineMs: number | null = null;
  let lastLogTimestamp: string | undefined;
  let linesParsed = 0;

  let isAfk = false;
  let afkStartMs: number | null = null;

  let characterName: string | undefined;
  let characterAscendancy: string | undefined;
  let characterLevel: number | undefined;

  const closeAfkAt = (atMs: number) => {
    if (!isAfk || afkStartMs === null) return;
    const delta = Math.max(0, Math.round((atMs - afkStartMs) / 1000));
    const cur = allZones[allZones.length - 1];
    if (cur && !cur.leftAt) {
      cur.afkSec += delta;
    }
    isAfk = false;
    afkStartMs = null;
  };

  const closeActiveZoneAt = (atMs: number, atIso: string) => {
    closeAfkAt(atMs);
    const prev = allZones[allZones.length - 1];
    if (prev && !prev.leftAt) {
      prev.leftAt = atIso;
      prev.leftMs = atMs;
      prev.durationSec = Math.max(0, Math.round((atMs - prev.enteredMs) / 1000));
      prev.activeDurationSec = Math.max(0, prev.durationSec - prev.afkSec);
      prev.isOngoing = false;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const m = LOG_PREFIX_RE.exec(line);
    if (!m) continue;
    linesParsed++;

    const rawTs = m[1];
    const clientPid = m[2];
    const body = m[3].trim();
    const dt = parseLogTimestamp(rawTs);
    const tsMs = dt.getTime();
    const isoTs = dt.toISOString();

    // Detect PoE2 game restart (PID changed) or multi-hour gap with new client boot
    if (lastPid !== null && lastLineMs !== null && clientPid !== lastPid) {
      closeActiveZoneAt(lastLineMs, new Date(lastLineMs).toISOString());
      currentSessionIdx++;
    } else if (lastLineMs !== null && tsMs - lastLineMs > 45 * 60 * 1000) {
      // >45m silence without a single log line (PC sleep / idle disconnect) starts a fresh session boundary
      closeActiveZoneAt(lastLineMs, new Date(lastLineMs).toISOString());
      currentSessionIdx++;
    }

    lastPid = clientPid;
    lastLineMs = tsMs;
    lastLogTimestamp = isoTs;

    // 1) Instance generation: canonical real PoE2 1.0 zone transition with exact level & seed
    const gen = GEN_AREA_RE.exec(body);
    if (gen) {
      const areaLevel = Number(gen[1]);
      const areaId = gen[2].trim();
      const areaSeed = gen[3].trim();
      const fallbackName = prettifyAreaId(areaId);
      const kind = classifyZoneKind(fallbackName, areaId, areaLevel);

      closeActiveZoneAt(tsMs, isoTs);
      allZones.push({
        id: `zone:${i}:${tsMs}`,
        zoneName: fallbackName,
        areaId,
        areaSeed,
        areaLevel,
        waystoneTier: computeWaystoneTier(kind, areaLevel),
        kind,
        clientPid,
        enteredAt: isoTs,
        enteredMs: tsMs,
        durationSec: 0,
        afkSec: 0,
        activeDurationSec: 0,
        deaths: 0,
        isHideoutOrTown: kind === 'hideout' || kind === 'town',
        isOngoing: true,
        sessionIdx: currentSessionIdx,
        fromGenArea: true,
      });
      continue;
    }

    // 2) Localized Scene display name
    const scene = SCENE_SOURCE_RE.exec(body);
    if (scene) {
      const zoneName = scene[1].trim();
      const lower = zoneName.toLowerCase();
      if (!zoneName || IGNORED_SCENES.has(lower)) {
        continue;
      }
      const prev = allZones[allZones.length - 1];
      // If `Generating level` just fired within 12s, attach the official localized scene name to that exact zone!
      if (
        prev &&
        !prev.leftAt &&
        prev.fromGenArea &&
        tsMs - prev.enteredMs <= 12000 &&
        prev.sessionIdx === currentSessionIdx
      ) {
        prev.zoneName = zoneName;
        prev.fromGenArea = false;
        prev.kind = classifyZoneKind(zoneName, prev.areaId, prev.areaLevel);
        prev.waystoneTier = computeWaystoneTier(prev.kind, prev.areaLevel);
        prev.isHideoutOrTown = prev.kind === 'hideout' || prev.kind === 'town';
        continue;
      }
      // Closing the Atlas overlay in hideout re-emits `[SCENE] Set Source [Jungle Clearing Hideout]` — ignore!
      if (prev && !prev.leftAt && prev.zoneName === zoneName && prev.sessionIdx === currentSessionIdx) {
        continue;
      }

      closeActiveZoneAt(tsMs, isoTs);
      const kind = classifyZoneKind(zoneName);
      allZones.push({
        id: `zone:${i}:${tsMs}`,
        zoneName,
        kind,
        clientPid,
        enteredAt: isoTs,
        enteredMs: tsMs,
        durationSec: 0,
        afkSec: 0,
        activeDurationSec: 0,
        deaths: 0,
        isHideoutOrTown: kind === 'hideout' || kind === 'town',
        isOngoing: true,
        sessionIdx: currentSessionIdx,
        fromGenArea: false,
      });
      continue;
    }

    // 3) Loading screen duration
    const load = LOAD_SCREEN_RE.exec(body);
    if (load) {
      const last = allZones[allZones.length - 1];
      if (last && last.zoneName.toLowerCase() === load[1].trim().toLowerCase()) {
        last.loadTimeSec = Number(load[2]);
      }
      continue;
    }

    // 4) AFK mode tracking
    if (AFK_ON_RE.test(body)) {
      if (!isAfk) {
        isAfk = true;
        afkStartMs = tsMs;
      }
      continue;
    }
    if (AFK_OFF_RE.test(body)) {
      closeAfkAt(tsMs);
      continue;
    }

    // 5) Whispers (EN & FR)
    const wh = WHISPER_RE.exec(body);
    if (wh) {
      const dirTok = wh[1].toLowerCase();
      const direction = dirTok === 'from' || dirTok === 'de' ? 'in' : 'out';
      const player = wh[2].trim();
      const message = wh[3].trim();
      const isTrade = isTradeMessage(message);
      const tradeMeta = isTrade ? parseTradeWhisperMeta(message) : {};
      allWhispers.push({
        id: `wh:${i}:${tsMs}`,
        direction,
        player,
        message,
        timestamp: isoTs,
        isTrade,
        ...tradeMeta,
        tsMs,
        sessionIdx: currentSessionIdx,
      });
      continue;
    }

    // 6) Deaths (EN & FR) — also linked to the active zone/map!
    const slain = SLAIN_RE.exec(body);
    if (slain) {
      const charName = slain[1].trim();
      const isPlayerDeath =
        !characterName || charName.toLowerCase() === characterName.toLowerCase();
      const curZone = allZones[allZones.length - 1];
      if (isPlayerDeath && curZone && !curZone.leftAt && curZone.sessionIdx === currentSessionIdx) {
        curZone.deaths += 1;
      }
      if (isPlayerDeath) {
        allMilestones.push({
          id: `death:${i}:${tsMs}`,
          kind: 'death',
          character: charName,
          detail: curZone ? `Slain in ${curZone.zoneName}` : 'Slain',
          zoneName: curZone?.zoneName,
          timestamp: isoTs,
          tsMs,
          sessionIdx: currentSessionIdx,
        });
      }
      continue;
    }

    // 7) Level-ups (EN & FR) — automatically captures character, ascendancy & level
    const lvl = LEVEL_UP_RE.exec(body);
    if (lvl) {
      characterName = lvl[1].trim();
      characterAscendancy = lvl[2].trim();
      characterLevel = Number(lvl[3]);
      const curZone = allZones[allZones.length - 1];
      allMilestones.push({
        id: `lvl:${i}:${tsMs}`,
        kind: 'level_up',
        character: characterName,
        detail: `${characterAscendancy} → Lv ${characterLevel}`,
        zoneName: curZone?.zoneName,
        timestamp: isoTs,
        tsMs,
        sessionIdx: currentSessionIdx,
      });
      continue;
    }
  }

  const latestSessionIdx = currentSessionIdx;
  const sessionCountInLog = latestSessionIdx + 1;

  // Update the ongoing (last) zone elapsed duration
  const lastOverall = allZones[allZones.length - 1];
  if (lastOverall && !lastOverall.leftAt) {
    const ongoingAfk =
      isAfk && afkStartMs !== null ? Math.max(0, Math.round((nowMs - afkStartMs) / 1000)) : 0;
    lastOverall.durationSec = Math.max(0, Math.round((nowMs - lastOverall.enteredMs) / 1000));
    lastOverall.activeDurationSec = Math.max(
      0,
      lastOverall.durationSec - lastOverall.afkSec - ongoingAfk
    );
  }

  // Apply scope ('current' session vs 'all' tail) and optional manual sessionResetAtIso
  const inScopeZone = (z: InternalZone): boolean => {
    if (scope === 'current' && z.sessionIdx !== latestSessionIdx) return false;
    if (resetMs !== null) {
      // Keep zones entered after reset, or the currently active zone if still ongoing
      if (z.enteredMs < resetMs && z.leftAt) return false;
    }
    return true;
  };

  const zones = allZones.filter(inScopeZone);
  const whispers = allWhispers
    .filter((w) => {
      if (scope === 'current' && w.sessionIdx !== latestSessionIdx) return false;
      if (resetMs !== null && w.tsMs < resetMs) return false;
      return true;
    })
    .map(({ tsMs: _t, sessionIdx: _s, ...rest }) => rest);

  const milestones = allMilestones
    .filter((ms) => {
      if (scope === 'current' && ms.sessionIdx !== latestSessionIdx) return false;
      if (resetMs !== null && ms.tsMs < resetMs) return false;
      return true;
    })
    .map(({ tsMs: _t, sessionIdx: _s, ...rest }) => rest);

  // Group combat zones into MapRuns deduplicated by (sessionIdx, areaId, areaSeed) when seed is non-trivial!
  const mapRunsOrdered: ClientMapRun[] = [];
  const runByInstanceKey = new Map<string, ClientMapRun>();
  const runSessionIdx = new Map<ClientMapRun, number>();
  const activeZone = zones[zones.length - 1] ?? null;

  for (const z of zones) {
    if (z.isHideoutOrTown) continue;
    const combatKind: 'map' | 'boss' | 'campaign' =
      z.kind === 'boss' ? 'boss' : z.kind === 'map' ? 'map' : 'campaign';
    // Skip unrealistically huge idle chunks unless ongoing
    const effectiveActiveSec =
      !z.isOngoing && z.activeDurationSec > 7200 ? 0 : z.activeDurationSec;

    const hasUniqueSeed = Boolean(z.areaId && z.areaSeed && z.areaSeed !== '1' && z.areaSeed !== '0');
    const instanceKey = hasUniqueSeed ? `${z.sessionIdx}:${z.areaId}:${z.areaSeed}` : null;
    const existing = instanceKey ? runByInstanceKey.get(instanceKey) : undefined;

    if (existing) {
      existing.portals += 1;
      existing.activeDurationSec += effectiveActiveSec;
      existing.afkSec += z.afkSec;
      existing.deaths += z.deaths;
      if (z.leftAt) {
        existing.endedAt = z.leftAt;
        if (existing.status !== 'active') existing.status = 'completed';
      } else {
        existing.endedAt = undefined;
        existing.status = 'active';
      }
      if (z.loadTimeSec !== undefined && existing.loadTimeSec === undefined) {
        existing.loadTimeSec = z.loadTimeSec;
      }
    } else {
      const run: ClientMapRun = {
        id: z.id,
        zoneName: z.zoneName,
        areaId: z.areaId,
        areaSeed: z.areaSeed,
        areaLevel: z.areaLevel,
        waystoneTier: z.waystoneTier,
        kind: combatKind,
        startedAt: z.enteredAt,
        endedAt: z.leftAt,
        activeDurationSec: effectiveActiveSec,
        afkSec: z.afkSec,
        portals: 1,
        deaths: z.deaths,
        loadTimeSec: z.loadTimeSec,
        status: z.leftAt ? 'completed' : 'active',
      };
      mapRunsOrdered.push(run);
      runSessionIdx.set(run, z.sessionIdx);
      if (instanceKey) {
        runByInstanceKey.set(instanceKey, run);
      }
    }
  }

  // Only the active zone's run can remain 'active'
  const activeRunKey =
    activeZone &&
    !activeZone.isHideoutOrTown &&
    activeZone.areaId &&
    activeZone.areaSeed &&
    activeZone.areaSeed !== '1' &&
    activeZone.areaSeed !== '0'
      ? `${activeZone.sessionIdx}:${activeZone.areaId}:${activeZone.areaSeed}`
      : null;

  let activeMapRun: ClientMapRun | null = null;
  for (const run of mapRunsOrdered) {
    const isCurrentActive =
      activeZone &&
      !activeZone.isHideoutOrTown &&
      !activeZone.leftAt &&
      (run.id === activeZone.id ||
        (activeRunKey !== null &&
          runSessionIdx.get(run) === activeZone.sessionIdx &&
          run.areaId === activeZone.areaId &&
          run.areaSeed === activeZone.areaSeed));
    if (isCurrentActive) {
      run.status = 'active';
      activeMapRun = run;
    } else {
      run.status = 'completed';
    }
  }

  // Realistic completed endgame maps/bosses (>= 10s, <= 2h active time, excluding campaign zones)
  const completedMaps = mapRunsOrdered.filter(
    (r) =>
      r.kind !== 'campaign' &&
      r.status === 'completed' &&
      r.activeDurationSec >= 10 &&
      r.activeDurationSec <= 7200
  );

  const totalMapTimeSec = completedMaps.reduce((acc, r) => acc + r.activeDurationSec, 0);
  const avgMapDurationSec =
    completedMaps.length > 0 ? Math.round(totalMapTimeSec / completedMaps.length) : 0;

  const totalHideoutTimeSec = zones
    .filter((z) => z.isHideoutOrTown && z.leftAt && z.activeDurationSec <= 3600)
    .reduce((acc, z) => acc + z.activeDurationSec, 0);

  const totalAfkTimeSec = zones.reduce((acc, z) => acc + z.afkSec, 0);
  const activeTimeTotal = totalMapTimeSec + totalHideoutTimeSec;
  const hideoutRatioPct =
    activeTimeTotal > 0 ? Math.round((totalHideoutTimeSec / activeTimeTotal) * 100) : 0;
  const mapsPerHour =
    activeTimeTotal >= 60 ? Number(((completedMaps.length / activeTimeTotal) * 3600).toFixed(1)) : 0;

  let fastestMap: ClientSessionSummary['fastestMap'];
  let slowestMap: ClientSessionSummary['slowestMap'];
  for (const r of completedMaps) {
    if (!fastestMap || r.activeDurationSec < fastestMap.durationSec) {
      fastestMap = {
        zoneName: r.zoneName,
        durationSec: r.activeDurationSec,
        waystoneTier: r.waystoneTier,
      };
    }
    if (!slowestMap || r.activeDurationSec > slowestMap.durationSec) {
      slowestMap = {
        zoneName: r.zoneName,
        durationSec: r.activeDurationSec,
        waystoneTier: r.waystoneTier,
      };
    }
  }

  const sessionStartedAt =
    resetMs !== null
      ? new Date(resetMs).toISOString()
      : zones[0]?.enteredAt ?? lastLogTimestamp;
  const sessionDurationSec = sessionStartedAt
    ? Math.max(0, Math.round((nowMs - new Date(sessionStartedAt).getTime()) / 1000))
    : 0;

  const cleanRecentZones: ClientZoneRun[] = zones
    .slice(-50)
    .reverse()
    .map(({ enteredMs: _em, leftMs: _lm, sessionIdx: _si, fromGenArea: _fg, ...rest }) => rest);

  return {
    currentZone: activeZone?.zoneName ?? null,
    currentZoneAreaId: activeZone?.areaId,
    currentZoneLevel: activeZone?.areaLevel,
    currentZoneWaystoneTier: activeZone?.waystoneTier,
    currentZoneKind: activeZone?.kind ?? null,
    currentZoneEnteredAt: activeZone?.enteredAt,
    currentZoneAfkSec: activeZone?.afkSec ?? 0,
    currentZonePortals: activeMapRun?.portals ?? (activeZone ? 1 : 0),
    currentZoneDeaths: activeMapRun?.deaths ?? activeZone?.deaths ?? 0,
    currentZoneIsHideout: activeZone?.isHideoutOrTown ?? false,
    isAfk,
    afkStartedAt: isAfk && afkStartMs !== null ? new Date(afkStartMs).toISOString() : undefined,
    characterName,
    characterAscendancy,
    characterLevel,
    sessionStartedAt,
    sessionDurationSec,
    totalMapsRun: completedMaps.length,
    bossesRun: completedMaps.filter((r) => r.kind === 'boss').length,
    avgMapDurationSec,
    mapsPerHour,
    hideoutRatioPct,
    totalMapTimeSec,
    totalHideoutTimeSec,
    totalAfkTimeSec,
    fastestMap,
    slowestMap,
    deathsCount: milestones.filter((ms) => ms.kind === 'death').length,
    levelUpsCount: milestones.filter((ms) => ms.kind === 'level_up').length,
    activeMapRun,
    mapRuns: mapRunsOrdered.slice(-50).reverse(),
    whispers: whispers.slice(-60).reverse(),
    recentZones: cleanRecentZones,
    milestones: milestones.slice(-40).reverse(),
    lastLogTimestamp,
    linesParsed,
    sessionCountInLog,
    scope,
  };
}
