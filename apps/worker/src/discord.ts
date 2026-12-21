import { BRAND, type CastleEvent, type CoWLeague } from '@poe2-nexus/shared/core';

const DISCORD_WEBHOOK_PATH_RE = /^\/api\/(?:v\d{1,2}\/)?webhooks\/\d{15,25}\/[A-Za-z0-9_-]{20,128}$/;
const DISCORD_HOSTS = new Set([
  'discord.com',
  'discordapp.com',
  'ptb.discord.com',
  'canary.discord.com',
]);

/**
 * Strictly validates that a secret `DISCORD_WEBHOOK_URL` points to an official HTTPS
 * Discord webhook endpoint (supports v10 & thread_id, zero SSRF risk, no port/credentials).
 */
export function isValidDiscordWebhookUrl(raw: string | undefined): raw is string {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (trimmed.length < 40 || trimmed.length > 256) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.port) return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.hash) return false;
    if (parsed.search && !/^\?thread_id=\d{15,25}$/.test(parsed.search)) return false;
    if (!DISCORD_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    return DISCORD_WEBHOOK_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

/**
 * Redacts Discord webhook URLs and any bare webhook token segment from error strings
 * before logging to Workers Logs.
 */
export function redactWebhookError(raw: string, webhookUrl?: string): string {
  let safe = raw.replace(
    /https?:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com(?::\d+)?\/api\/[^\s"'`]+/gi,
    '[REDACTED_WEBHOOK]'
  );
  if (webhookUrl) {
    try {
      const parsed = new URL(webhookUrl.trim());
      const parts = parsed.pathname.split('/').filter(Boolean);
      const token = parts[parts.length - 1];
      if (token && token.length >= 20) {
        safe = safe.split(token).join('[REDACTED_TOKEN]');
      }
    } catch {
      // ignore malformed URL during redaction
    }
  }
  return safe;
}

export function sanitizeDiscordText(raw: string, maxLen = 96): string {
  return raw
    .replace(/[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ')
    .replace(/:\/\//g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[@`*_~|<>\[\]()\\#]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Builds a sanitized Discord webhook embed for major War Map events (Blood Moon & captures).
 * Always sets `allowed_mentions: { parse: [] }` so external player names can never trigger pings.
 */
export function buildWarEventsDiscordPayload(
  league: CoWLeague,
  events: readonly CastleEvent[]
): Record<string, unknown> | null {
  const notable = events.filter(
    (e) => e.eventType === 'blood_moon_started' || e.eventType === 'captured'
  );
  if (notable.length === 0) return null;

  const hasBloodMoon = notable.some((e) => e.eventType === 'blood_moon_started');
  const lines = notable.slice(0, 6).map((ev) => {
    if (ev.eventType === 'blood_moon_started') {
      const fac = sanitizeDiscordText(ev.newFaction || '', 24) || 'Unknown';
      return `🩸 **Blood Moon** ignited at Citadel **#${ev.castleIndex}** (${fac})`;
    }
    const actor = sanitizeDiscordText(ev.newAccount || '', 40) || 'Unknown';
    const oldFac = sanitizeDiscordText(ev.oldFaction || '', 20) || '?';
    const newFac = sanitizeDiscordText(ev.newFaction || '', 20) || '?';
    return `🏰 **${actor}** captured Citadel **#${ev.castleIndex}** (${oldFac} → ${newFac})`;
  });

  if (notable.length > 6) {
    lines.push(`… and ${notable.length - 6} more stronghold updates.`);
  }

  const safeLeague = sanitizeDiscordText(league, 48) || 'Conquerors of Wraeclast';

  return {
    username: BRAND.displayName,
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: `War Map — ${safeLeague}`,
        description: lines.join('\n'),
        color: hasBloodMoon ? 0xd94c3d : 0xc94a38,
        timestamp: new Date().toISOString(),
        footer: {
          text: `${BRAND.displayName} v${BRAND.version} · ${BRAND.discordUrl}`,
        },
      },
    ],
  };
}

/**
 * Posts major War Map events to Discord if and only if the Worker secret `DISCORD_WEBHOOK_URL`
 * is configured and valid. Silently no-ops when unset; never logs the webhook URL or token.
 */
export async function notifyWarEventsDiscord(
  webhookUrl: string | undefined,
  league: CoWLeague,
  events: readonly CastleEvent[]
): Promise<boolean> {
  const rawTrimmed = typeof webhookUrl === 'string' ? webhookUrl.trim() : '';
  if (!isValidDiscordWebhookUrl(webhookUrl)) {
    if (rawTrimmed) {
      console.warn(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'warn',
          event: 'discord_webhook_invalid_url',
          league,
        })
      );
    }
    return false;
  }
  const payload = buildWarEventsDiscordPayload(league, events);
  if (!payload) return false;

  try {
    const res = await fetch(rawTrimmed, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': BRAND.userAgent,
      },
      body: JSON.stringify(payload),
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      void res.body?.cancel();
      console.warn(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'warn',
          event: 'discord_webhook_non_2xx',
          league,
          status: res.status,
        })
      );
      return false;
    }
    void res.body?.cancel();
    return true;
  } catch (err) {
    const safeErr = redactWebhookError(String(err), rawTrimmed);
    console.warn(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'warn',
        event: 'discord_webhook_error',
        league,
        error: safeErr,
      })
    );
    return false;
  }
}
