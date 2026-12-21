import {
  FACTION_LIST,
  type AccountLeaderboardEntry,
  type CastleEvent,
  type CastleRecord,
  type CoWLeague,
  type FactionCountPoint,
  type FactionName,
  type FactionSummary,
  type FrontlineEdge,
} from './types.js';

export function isBloodMoonActive(castle: CastleRecord): boolean {
  const f = castle.flags;
  if (!f) return false;
  return Boolean(f.blood_moon || f.bloodMoon || f.BloodMoon);
}

export function isUnderAttack(castle: CastleRecord): boolean {
  const f = castle.flags;
  if (!f) return false;
  return Boolean(f.under_attack || f.underAttack || f.UnderAttack);
}

export function buildCastleMap(castles: CastleRecord[]): Map<number, CastleRecord> {
  const map = new Map<number, CastleRecord>();
  for (const c of castles) {
    map.set(c.index, c);
  }
  return map;
}

function finiteNonNeg(val: number | undefined): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : 0;
}

function safeParseIsoMs(raw: string | undefined): number {
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

export function extractEdges(castles: CastleRecord[]): FrontlineEdge[] {
  const map = buildCastleMap(castles);
  const seen = new Set<string>();
  const edges: FrontlineEdge[] = [];

  for (const c of castles) {
    for (const adjIdx of c.adjacent_castle_indices || []) {
      if (adjIdx === c.index) continue;
      const target = map.get(adjIdx);
      if (!target) continue;
      const a = Math.min(c.index, adjIdx);
      const b = Math.max(c.index, adjIdx);
      const key = `${a}:${b}`;
      if (seen.has(key)) continue;
      seen.add(key);

      edges.push({
        from: c.index,
        to: adjIdx,
        fromFaction: c.faction,
        toFaction: target.faction,
        isFrontline: c.faction !== target.faction,
      });
    }
  }
  return edges;
}

export function getFrontlineCastleIndices(castles: CastleRecord[]): Set<number> {
  const edges = extractEdges(castles);
  const frontline = new Set<number>();
  for (const e of edges) {
    if (e.isFrontline) {
      frontline.add(e.from);
      frontline.add(e.to);
    }
  }
  return frontline;
}

export function computeFactionSummaries(castles: CastleRecord[]): FactionSummary[] {
  const total = castles.length || 1;
  const frontline = getFrontlineCastleIndices(castles);

  return FACTION_LIST.map((faction) => {
    const owned = castles.filter((c) => c.faction === faction);
    const commanders = owned.reduce((acc, c) => acc + finiteNonNeg(c.commanders), 0);
    const strengthSum = owned.reduce((acc, c) => acc + finiteNonNeg(c.relative_strength), 0);
    const frontlineCastles = owned.filter((c) => frontline.has(c.index)).length;
    const underAttackCount = owned.filter(isUnderAttack).length;
    const bloodMoonCount = owned.filter(isBloodMoonActive).length;

    return {
      faction,
      castles: owned.length,
      share: owned.length / total,
      commanders,
      avgStrength: owned.length > 0 ? strengthSum / owned.length : 0,
      frontlineCastles,
      underAttackCount,
      bloodMoonCount,
    };
  }).sort((a, b) => b.castles - a.castles || b.commanders - a.commanders);
}

export function computeAccountLeaderboard(castles: CastleRecord[]): AccountLeaderboardEntry[] {
  const byAccount = new Map<
    string,
    {
      factionCounts: Record<FactionName, number>;
      castles: CastleRecord[];
    }
  >();

  for (const c of castles) {
    const key = c.account || 'Unknown';
    let entry = byAccount.get(key);
    if (!entry) {
      entry = {
        factionCounts: { Ezomyte: 0, Maraketh: 0, Karui: 0 },
        castles: [],
      };
      byAccount.set(key, entry);
    }
    if (
      c.faction === 'Ezomyte' ||
      c.faction === 'Maraketh' ||
      c.faction === 'Karui'
    ) {
      entry.factionCounts[c.faction] += 1;
    }
    entry.castles.push(c);
  }

  const results: AccountLeaderboardEntry[] = [];
  for (const [account, group] of byAccount.entries()) {
    const dominantFaction = (Object.entries(group.factionCounts) as [FactionName, number][]).sort(
      (a, b) => b[1] - a[1]
    )[0][0];

    const totalCommanders = group.castles.reduce(
      (sum, c) => sum + (Number.isFinite(c.commanders) ? c.commanders : 0),
      0
    );
    const avgStrength =
      group.castles.reduce(
        (sum, c) => sum + (Number.isFinite(c.relative_strength) ? c.relative_strength : 0),
        0
      ) / group.castles.length;
    const strongest = [...group.castles].sort(
      (a, b) =>
        finiteNonNeg(b.commanders) - finiteNonNeg(a.commanders) ||
        finiteNonNeg(b.relative_strength) - finiteNonNeg(a.relative_strength)
    )[0];

    results.push({
      account,
      faction: dominantFaction,
      castles: group.castles.length,
      totalCommanders,
      avgStrength,
      castleIndices: group.castles.map((c) => c.index).sort((a, b) => a - b),
      strongestCastleIndex: strongest.index,
    });
  }

  return results.sort(
    (a, b) =>
      b.castles - a.castles ||
      b.totalCommanders - a.totalCommanders ||
      b.avgStrength - a.avgStrength
  );
}

export function computeFactionPoint(
  castles: CastleRecord[],
  timestamp: string
): FactionCountPoint {
  let Ezomyte = 0;
  let Maraketh = 0;
  let Karui = 0;
  let totalCommanders = 0;

  for (const c of castles) {
    if (c.faction === 'Ezomyte') Ezomyte++;
    else if (c.faction === 'Maraketh') Maraketh++;
    else if (c.faction === 'Karui') Karui++;
    totalCommanders += finiteNonNeg(c.commanders);
  }

  return { timestamp, Ezomyte, Maraketh, Karui, totalCommanders };
}

/**
 * Diffs two sequential castle snapshots for the same league and emits structured
 * war events (captures, blood moon activations, under-attack triggers).
 */
export function diffCastleSnapshots(
  league: CoWLeague,
  previous: CastleRecord[],
  current: CastleRecord[],
  timestamp: string
): CastleEvent[] {
  const prevMap = buildCastleMap(previous);
  const events: CastleEvent[] = [];

  for (const next of current) {
    const prev = prevMap.get(next.index);
    if (!prev) continue;

    if (prev.faction !== next.faction || prev.account !== next.account || prev.captured !== next.captured) {
      const capTs = next.captured || timestamp;
      events.push({
        id: `${league}:${next.index}:captured:${capTs}`,
        league,
        castleIndex: next.index,
        eventType: 'captured',
        oldFaction: prev.faction,
        newFaction: next.faction,
        oldAccount: prev.account,
        newAccount: next.account,
        timestamp: capTs,
      });
    }

    const prevBlood = isBloodMoonActive(prev);
    const nextBlood = isBloodMoonActive(next);
    if (!prevBlood && nextBlood) {
      events.push({
        id: `${league}:${next.index}:blood_moon_started:${timestamp}`,
        league,
        castleIndex: next.index,
        eventType: 'blood_moon_started',
        newFaction: next.faction,
        newAccount: next.account,
        timestamp,
      });
    } else if (prevBlood && !nextBlood) {
      events.push({
        id: `${league}:${next.index}:blood_moon_ended:${timestamp}`,
        league,
        castleIndex: next.index,
        eventType: 'blood_moon_ended',
        newFaction: next.faction,
        newAccount: next.account,
        timestamp,
      });
    }

    const prevAttack = isUnderAttack(prev);
    const nextAttack = isUnderAttack(next);
    if (!prevAttack && nextAttack) {
      events.push({
        id: `${league}:${next.index}:under_attack_started:${timestamp}`,
        league,
        castleIndex: next.index,
        eventType: 'under_attack_started',
        newFaction: next.faction,
        newAccount: next.account,
        timestamp,
      });
    } else if (prevAttack && !nextAttack) {
      events.push({
        id: `${league}:${next.index}:under_attack_ended:${timestamp}`,
        league,
        castleIndex: next.index,
        eventType: 'under_attack_ended',
        newFaction: next.faction,
        newAccount: next.account,
        timestamp,
      });
    }
  }

  return events;
}

/**
 * Computes vulnerability heuristic for frontline castles (0..1, higher = more vulnerable).
 */
export function computeVulnerabilityScore(
  castle: CastleRecord,
  castleMap: Map<number, CastleRecord>
): number {
  let enemyNeighbors = 0;
  let totalNeighbors = 0;
  for (const adj of castle.adjacent_castle_indices || []) {
    const n = castleMap.get(adj);
    if (!n) continue;
    totalNeighbors++;
    if (n.faction !== castle.faction) enemyNeighbors++;
  }
  if (enemyNeighbors === 0) return 0;

  const relStrength =
    typeof castle.relative_strength === 'number' && Number.isFinite(castle.relative_strength)
      ? Math.max(0, Math.min(1, castle.relative_strength))
      : 0;
  const exposure = enemyNeighbors / Math.max(1, totalNeighbors);
  const weakness = 1 - relStrength;
  const garrisonFactor = 1 / (1 + Math.log10(1 + finiteNonNeg(castle.commanders)));
  const attackBoost = isUnderAttack(castle) ? 0.35 : 0;

  return Math.min(1, exposure * 0.45 + weakness * 0.35 + garrisonFactor * 0.2 + attackBoost);
}

/**
 * Returns the most recently captured castles from the live snapshot (newest first).
 */
export function getRecentCaptures(castles: CastleRecord[], limit = 25): CastleRecord[] {
  return [...castles]
    .filter((c) => Boolean(c.captured))
    .sort((a, b) => safeParseIsoMs(b.captured) - safeParseIsoMs(a.captured))
    .slice(0, limit);
}

/**
 * Returns frontline castles ranked by vulnerability score (most exposed first).
 */
export function getFrontlineHotspots(
  castles: CastleRecord[],
  limit = 12
): { castle: CastleRecord; vulnerability: number; enemyNeighbors: number }[] {
  const map = buildCastleMap(castles);
  const out: { castle: CastleRecord; vulnerability: number; enemyNeighbors: number }[] = [];
  for (const c of castles) {
    let enemyNeighbors = 0;
    for (const adj of c.adjacent_castle_indices || []) {
      const n = map.get(adj);
      if (n && n.faction !== c.faction) enemyNeighbors++;
    }
    if (enemyNeighbors === 0) continue;
    out.push({
      castle: c,
      vulnerability: computeVulnerabilityScore(c, map),
      enemyNeighbors,
    });
  }
  return out
    .sort(
      (a, b) =>
        b.vulnerability - a.vulnerability ||
        finiteNonNeg(a.castle.commanders) - finiteNonNeg(b.castle.commanders)
    )
    .slice(0, limit);
}
