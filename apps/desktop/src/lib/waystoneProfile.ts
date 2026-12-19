import { getDefaultFatalIdsForArchetype, type BuildArchetypeId } from '@poe2-nexus/shared';

const LS_WAYSTONE_PROFILE = 'poe2nexus:waystone_profile_v1';

export interface SavedWaystoneProfile {
  archetype: BuildArchetypeId;
  fatalModIds: string[];
}

export function loadWaystoneProfile(): SavedWaystoneProfile {
  try {
    const raw = localStorage.getItem(LS_WAYSTONE_PROFILE);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedWaystoneProfile>;
      if (parsed.archetype && Array.isArray(parsed.fatalModIds)) {
        return {
          archetype: parsed.archetype,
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

export function saveWaystoneProfile(profile: SavedWaystoneProfile): void {
  try {
    localStorage.setItem(LS_WAYSTONE_PROFILE, JSON.stringify(profile));
    window.dispatchEvent(new Event('nexus:waystone-profile-changed'));
  } catch {
    // ignore
  }
}
