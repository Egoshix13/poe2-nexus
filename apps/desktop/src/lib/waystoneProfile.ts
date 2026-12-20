import {
  BUILD_ARCHETYPES,
  getDefaultFatalIdsForArchetype,
  type BuildArchetypeId,
} from '@poe2-nexus/shared';

export const LS_WAYSTONE_PROFILE = 'poe2nexus:waystone_profile_v1';

const VALID_ARCHETYPES = new Set<string>(BUILD_ARCHETYPES.map((a) => a.id));

export interface SavedWaystoneProfile {
  archetype: BuildArchetypeId;
  fatalModIds: string[];
}

export function loadWaystoneProfile(): SavedWaystoneProfile {
  try {
    const raw = localStorage.getItem(LS_WAYSTONE_PROFILE);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedWaystoneProfile>;
      if (
        typeof parsed.archetype === 'string' &&
        VALID_ARCHETYPES.has(parsed.archetype) &&
        Array.isArray(parsed.fatalModIds)
      ) {
        return {
          archetype: parsed.archetype as BuildArchetypeId,
          fatalModIds: parsed.fatalModIds.filter((x): x is string => typeof x === 'string'),
        };
      }
    }
  } catch {
    // fallback default
  }
  return {
    archetype: 'balanced',
    fatalModIds: getDefaultFatalIdsForArchetype('balanced'),
  };
}

export function saveWaystoneProfile(profile: SavedWaystoneProfile, source?: string): void {
  try {
    localStorage.setItem(LS_WAYSTONE_PROFILE, JSON.stringify(profile));
    window.dispatchEvent(
      new CustomEvent('nexus:waystone-profile-changed', { detail: { source, profile } })
    );
  } catch {
    // ignore
  }
}
