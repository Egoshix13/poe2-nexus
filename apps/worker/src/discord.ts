import { BRAND, type CastleEvent, type CoWLeague } from '@poe2-nexus/shared/core';

const DISCORD_WEBHOOK_PATH_RE = /^\/api\/webhooks\/\d{15,25}\/[A-Za-z0-9_-]{20,128}$/;

/**
 * Strictly validates that a secret `DISCORD_WEBHOOK_URL` points to an official HTTPS
 * Discord webhook endpoint (zero SSRF risk, no credentials, no query/fragment).
 */
export function isValidDiscordWebhookUrl(raw: string | undefined): raw is string {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (trimmed.length < 40 || trimmed.length > 256) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.search || parsed.hash) return false;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'discord.com' && host !== 'discordapp.com') return false;
    return DISCORD_WEBHOOK_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function sanitizeDiscordText(raw: string, maxLen = 96): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[@`*_~|<>\[\]()\\]/g, '')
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
      const fac = sanitizeDiscordText(ev.newFaction || 'Unknown', 24);
      return `🩸 **Blood Moon** ignited at Citadel **#${ev.castleIndex}** (${fac})`;
    }
    const actor = sanitizeDiscordText(ev.newAccount || 'Unknown', 40);
    const oldFac = sanitizeDiscordText(ev.oldFaction || '?', 20);
    const newFac = sanitizeDiscordText(ev.newFaction || '?', 20);
    return `🏰 **${actor}** captured Citadel **#${ev.castleIndex}** (${oldFac} → ${newFac})`;
  });

  if (notable.length > 6) {
    lines.push(`… and ${notable.length - 6} more stronghold updates.`);
  }

  return {
    username: BRAND.displayName,
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: `War Map — ${sanitizeDiscordText(league, 48)}`,
        description: lines.join('\n'),
        color: hasBloodMoon ? 0xd94848 : 0xc8a258,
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
 * is configured and valid. Silently no-ops when unset; never logs the webhook URL.
 */
export async function notifyWarEventsDiscord(
  webhookUrl: string | undefined,
  league: CoWLeague,
  events: readonly CastleEvent[]
): Promise<boolean> {
  if (!isValidDiscordWebhookUrl(webhookUrl)) return false;
  const payload = buildWarEventsDiscordPayload(league, events);
  if (!payload) return false;

  try {
    const res = await fetch(webhookUrl, {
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
      console.log(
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
    return true;
  } catch (err) {
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'warn',
        event: 'discord_webhook_error',
        league,
        error: String(err),
      })
    );
    return false;
  }
}
