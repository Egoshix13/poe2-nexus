/**
 * Read-Only PoE2 1.0 `Client.txt` Log Parser & Live Session Analytics
 * Matches real Path of Exile 2 client log syntax (areas, scenes, whispers, deaths, level-ups).
 */

export interface ClientZoneRun {
  id: string;
  zoneName: string;
  areaId?: string;
  areaLevel?: number;
  enteredAt: string;
  leftAt?: string;
  durationSec: number;
  isHideoutOrTown: boolean;
  loadTimeSec?: number;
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
  timestamp: string;
}

export interface ClientSessionSummary {
  currentZone: string | null;
  currentZoneLevel?: number;
  currentZoneEnteredAt?: string;
  currentZoneIsHideout: boolean;
  totalMapsRun: number;
  avgMapDurationSec: number;
  mapsPerHour: number;
  hideoutRatioPct: number;
  deathsCount: number;
  levelUpsCount: number;
  whispers: ClientWhisper[];
  recentZones: ClientZoneRun[];
  milestones: ClientMilestone[];
  lastLogTimestamp?: string;
  linesParsed: number;
}

const LOG_PREFIX_RE = /^(\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2}:\d{2})\s+\d+\s+[0-9a-f]+\s+\[\w+\s+Client\s+\d+\]\s+(.*)$/i;
const GEN_AREA_RE = /^Generating level (\d+) area "([^"]+)" with seed (\d+)/i;
const SCENE_SOURCE_RE = /^\[SCENE\]\s+Set Source \[([^\]]+)\]/i;
const LOAD_SCREEN_RE = /^\[LOADING SCREEN\]\s+\(([^)]+)\)\s+Duration\s*=\s*([0-9.]+)\s+seconds/i;
const WHISPER_RE = /^@(From|To|De|À)\s+(?:<[^>]+>\s+)?([^:]+):\s*(.*)$/;
const SLAIN_RE = /^:\s+(.+?)\s+(?:has been slain|a été tuée?|a péri)\.$/i;
const LEVEL_UP_RE = /^:\s+(.+?)\s+\(([^)]+)\)\s+(?:is now level|a atteint le niveau)\s+(\d+)/i;

function parseLogTimestamp(ts: string): Date {
  // Format: "2026/12/17 16:21:10" (local machine time)
  const isoLike = ts.replace(/\//g, '-').replace(' ', 'T');
  const d = new Date(isoLike);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function isTownOrHideout(zoneName: string, areaId?: string): boolean {
  const z = zoneName.toLowerCase();
  const a = (areaId || '').toLowerCase();
  return (
    z.includes('hideout') ||
    z.includes('repaire') ||
    z.includes('encampment') ||
    z.includes('campement') ||
    z.includes('refuge') ||
    z.includes('caravan') ||
    z.includes('caravane') ||
    z.includes('ziggurat') ||
    z.includes('ziggourat') ||
    z === 'atlas' ||
    z === 'character select' ||
    z === 'sélection de personnage' ||
    z === 'login' ||
    a.includes('hideout') ||
    a.includes('town')
  );
}

function parseTradeWhisperMeta(msg: string): { tradeItem?: string; tradePrice?: string } {
  const m =
    /would like to buy your\s+(.+?)\s+listed for\s+([0-9.]+\s+[A-Za-z\s]+?)(?:\s+in\s+|\s*\(|$)/i.exec(
      msg
    );
  if (m) {
    return { tradeItem: m[1].trim(), tradePrice: m[2].trim() };
  }
  const mFr =
    /acheter votre\s+(.+?)\s+(?:affiché|listé) pour\s+([0-9.]+\s+[A-Za-zÀ-ÿ\s]+?)(?:\s+dans\s+|\s*\(|$)/i.exec(
      msg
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

export function parseClientLogLines(rawChunk: string, nowMs = Date.now()): ClientSessionSummary {
  const lines = rawChunk.split(/\r?\n/);
  const zones: ClientZoneRun[] = [];
  const whispers: ClientWhisper[] = [];
  const milestones: ClientMilestone[] = [];

  let pendingAreaId: string | undefined;
  let pendingAreaLevel: number | undefined;
  let lastLogTimestamp: string | undefined;
  let linesParsed = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const m = LOG_PREFIX_RE.exec(line);
    if (!m) continue;
    linesParsed++;

    const rawTs = m[1];
    const body = m[2].trim();
    const dt = parseLogTimestamp(rawTs);
    const isoTs = dt.toISOString();
    lastLogTimestamp = isoTs;

    const gen = GEN_AREA_RE.exec(body);
    if (gen) {
      pendingAreaLevel = Number(gen[1]);
      pendingAreaId = gen[2];
      continue;
    }

    const scene = SCENE_SOURCE_RE.exec(body);
    if (scene) {
      const zoneName = scene[1].trim();
      if (!zoneName || zoneName === '(null)' || zoneName === 'Atlas') {
        continue;
      }
      const prev = zones[zones.length - 1];
      if (prev && prev.zoneName === zoneName && !pendingAreaId) {
        continue;
      }
      if (prev && !prev.leftAt) {
        prev.leftAt = isoTs;
        prev.durationSec = Math.max(
          0,
          Math.round((dt.getTime() - new Date(prev.enteredAt).getTime()) / 1000)
        );
      }
      const areaId = pendingAreaId;
      const areaLevel = pendingAreaLevel;
      pendingAreaId = undefined;
      pendingAreaLevel = undefined;

      zones.push({
        id: `zone:${i}:${dt.getTime()}`,
        zoneName,
        areaId,
        areaLevel,
        enteredAt: isoTs,
        durationSec: 0,
        isHideoutOrTown: isTownOrHideout(zoneName, areaId),
      });
      continue;
    }

    const load = LOAD_SCREEN_RE.exec(body);
    if (load) {
      const last = zones[zones.length - 1];
      if (last && last.zoneName.toLowerCase() === load[1].trim().toLowerCase()) {
        last.loadTimeSec = Number(load[2]);
      }
      continue;
    }

    const wh = WHISPER_RE.exec(body);
    if (wh) {
      const dirTok = wh[1].toLowerCase();
      const direction = dirTok === 'from' || dirTok === 'de' ? 'in' : 'out';
      const player = wh[2].trim();
      const message = wh[3].trim();
      const isTrade = isTradeMessage(message);
      const tradeMeta = isTrade ? parseTradeWhisperMeta(message) : {};
      whispers.push({
        id: `wh:${i}:${dt.getTime()}`,
        direction,
        player,
        message,
        timestamp: isoTs,
        isTrade,
        ...tradeMeta,
      });
      continue;
    }

    const slain = SLAIN_RE.exec(body);
    if (slain) {
      milestones.push({
        id: `death:${i}:${dt.getTime()}`,
        kind: 'death',
        character: slain[1].trim(),
        detail: 'Slain',
        timestamp: isoTs,
      });
      continue;
    }

    const lvl = LEVEL_UP_RE.exec(body);
    if (lvl) {
      milestones.push({
        id: `lvl:${i}:${dt.getTime()}`,
        kind: 'level_up',
        character: lvl[1].trim(),
        detail: `${lvl[2].trim()} → Lv ${lvl[3]}`,
        timestamp: isoTs,
      });
      continue;
    }
  }

  // Update ongoing zone elapsed duration
  const active = zones[zones.length - 1];
  if (active && !active.leftAt) {
    active.durationSec = Math.max(
      0,
      Math.round((nowMs - new Date(active.enteredAt).getTime()) / 1000)
    );
  }

  // Filter realistic session map runs (exclude >2h idle gaps)
  const completedMaps = zones.filter(
    (z) => !z.isHideoutOrTown && z.leftAt && z.durationSec >= 10 && z.durationSec <= 3600
  );
  const totalMapTimeSec = completedMaps.reduce((acc, z) => acc + z.durationSec, 0);
  const avgMapDurationSec =
    completedMaps.length > 0 ? Math.round(totalMapTimeSec / completedMaps.length) : 0;

  const hideoutTimeSec = zones
    .filter((z) => z.isHideoutOrTown && z.leftAt && z.durationSec <= 3600)
    .reduce((acc, z) => acc + z.durationSec, 0);

  const activeTimeTotal = totalMapTimeSec + hideoutTimeSec;
  const hideoutRatioPct =
    activeTimeTotal > 0 ? Math.round((hideoutTimeSec / activeTimeTotal) * 100) : 0;
  const mapsPerHour =
    activeTimeTotal >= 60 ? Number(((completedMaps.length / activeTimeTotal) * 3600).toFixed(1)) : 0;

  return {
    currentZone: active?.zoneName ?? null,
    currentZoneLevel: active?.areaLevel,
    currentZoneEnteredAt: active?.enteredAt,
    currentZoneIsHideout: active?.isHideoutOrTown ?? false,
    totalMapsRun: completedMaps.length,
    avgMapDurationSec,
    mapsPerHour,
    hideoutRatioPct,
    deathsCount: milestones.filter((m) => m.kind === 'death').length,
    levelUpsCount: milestones.filter((m) => m.kind === 'level_up').length,
    whispers: whispers.slice(-60).reverse(),
    recentZones: zones.slice(-40).reverse(),
    milestones: milestones.slice(-40).reverse(),
    lastLogTimestamp,
    linesParsed,
  };
}
