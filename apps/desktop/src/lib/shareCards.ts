import {
  BRAND,
  formatClockDuration,
  type ClientMapRun,
  type ClientSessionSummary,
  type Locale,
  type Pob2BuildDetail,
  type Pob2StatSnapshot,
  type RankedBuildStatWeight,
  type SessionProfitSummary,
  type SlotRating,
} from '@poe2-nexus/shared';

const CARD_W = 1200;
const CARD_H = 630;
const DPR = 2;

const COLORS = {
  bg: '#0f1a1b',
  surface: '#172526',
  inset: '#0a1314',
  border: 'rgba(176, 214, 205, 0.12)',
  borderStrong: 'rgba(230, 216, 184, 0.38)',
  ink: '#f0e8d6',
  inkSoft: '#c5ccc1',
  inkMuted: '#96a8a2',
  accent: '#e6d8b8',
  accentHi: '#f7eed8',
  gain: '#8bca6a',
  gainHi: '#b5e29c',
  info: '#62acdf',
  infoHi: '#a8d4f3',
  warn: '#e3a53c',
  loss: '#ec6a55',
  lossHi: '#f9ac9a',
  boss: '#b995e2',
};

function createHiDpiCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W * DPR;
  canvas.height = CARD_H * DPR;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.scale(DPR, DPR);
  return { canvas, ctx };
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCardShell(
  ctx: CanvasRenderingContext2D,
  title: string,
  subtitle: string,
  badgeText: string,
  footerLeft: string
): void {
  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  grad.addColorStop(0, '#122021');
  grad.addColorStop(1, '#0b1415');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Subtle bone-accent radial glow top-right
  const glow = ctx.createRadialGradient(CARD_W - 140, 40, 10, CARD_W - 140, 40, 420);
  glow.addColorStop(0, 'rgba(230, 216, 184, 0.12)');
  glow.addColorStop(1, 'rgba(230, 216, 184, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Outer frame
  roundRect(ctx, 18, 18, CARD_W - 36, CARD_H - 36, 14);
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Top bone-accent hairline
  const barGrad = ctx.createLinearGradient(18, 18, CARD_W - 18, 18);
  barGrad.addColorStop(0, 'rgba(230,216,184,0.15)');
  barGrad.addColorStop(0.5, COLORS.accent);
  barGrad.addColorStop(1, 'rgba(230,216,184,0.15)');
  ctx.fillStyle = barGrad;
  ctx.fillRect(28, 18, CARD_W - 56, 2.5);

  // Nexus diamond crest
  ctx.save();
  ctx.translate(64, 68);
  ctx.strokeStyle = COLORS.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.lineTo(14, 0);
  ctx.lineTo(0, 14);
  ctx.lineTo(-14, 0);
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = COLORS.accentHi;
  ctx.beginPath();
  ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Title & subtitle
  ctx.fillStyle = COLORS.ink;
  // Titles hold levels and version numbers: canvas text cannot ask Grenze for lining figures, so use Fira.
  ctx.font = '600 32px "Fira Sans Condensed", sans-serif';
  ctx.fillText(truncateText(ctx, title, 760), 94, 68);

  ctx.fillStyle = COLORS.inkSoft;
  ctx.font = '500 14px "Fira Sans Condensed", "Segoe UI", sans-serif';
  ctx.fillText(truncateText(ctx, subtitle, 760), 94, 92);

  // Top-right pill badge
  ctx.font = '600 13px "Fira Sans Condensed", "Segoe UI", sans-serif';
  const bw = ctx.measureText(badgeText).width + 28;
  roundRect(ctx, CARD_W - 44 - bw, 48, bw, 32, 8);
  ctx.fillStyle = 'rgba(230, 216, 184, 0.14)';
  ctx.fill();
  ctx.strokeStyle = COLORS.borderStrong;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = COLORS.accentHi;
  ctx.fillText(badgeText, CARD_W - 44 - bw + 14, 69);

  // Header divider
  ctx.strokeStyle = 'rgba(176, 214, 205, 0.08)';
  ctx.beginPath();
  ctx.moveTo(44, 114);
  ctx.lineTo(CARD_W - 44, 114);
  ctx.stroke();

  // Footer
  ctx.strokeStyle = 'rgba(176, 214, 205, 0.08)';
  ctx.beginPath();
  ctx.moveTo(44, CARD_H - 64);
  ctx.lineTo(CARD_W - 44, CARD_H - 64);
  ctx.stroke();

  ctx.fillStyle = COLORS.inkMuted;
  ctx.font = '500 13px "Fira Sans Condensed", "Segoe UI", sans-serif';
  ctx.fillText(footerLeft, 44, CARD_H - 36);

  const brandRight = `PoE2 Nexus v${BRAND.version} · github.com/Egoshix13/poe2-nexus`;
  const rw = ctx.measureText(brandRight).width;
  ctx.fillStyle = COLORS.accent;
  ctx.fillText(brandRight, CARD_W - 44 - rw, CARD_H - 36);
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 3 && ctx.measureText(`${s}…`).width > maxW) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

function drawKpiBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  sub: string,
  valueColor = COLORS.ink
): void {
  roundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = COLORS.surface;
  ctx.fill();
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = COLORS.inkMuted;
  ctx.font = '500 13px "Fira Sans Condensed", "Segoe UI", sans-serif';
  ctx.fillText(truncateText(ctx, label, w - 28), x + 16, y + 26);

  ctx.fillStyle = valueColor;
  ctx.font = '600 30px "Fira Sans Condensed", "Segoe UI", sans-serif';
  ctx.fillText(truncateText(ctx, value, w - 28), x + 16, y + 66);

  ctx.fillStyle = COLORS.inkSoft;
  ctx.font = '500 12px "Fira Sans Condensed", "Segoe UI", sans-serif';
  ctx.fillText(truncateText(ctx, sub, w - 28), x + 16, y + 92);
}

interface SessionShareCardInput {
  summary: ClientSessionSummary;
  profit: SessionProfitSummary;
  league: string;
  locale: Locale;
}

export function buildSessionDiscordSummary(input: SessionShareCardInput): string {
  const { summary, profit, league, locale } = input;
  const isFr = locale === 'fr';
  const charPart = summary.characterName
    ? `${summary.characterName}${summary.characterAscendancy ? ` (${summary.characterAscendancy})` : ''}${summary.characterLevel ? ` · Lv ${summary.characterLevel}` : ''}`
    : isFr
      ? 'Session PoE2'
      : 'PoE2 Session';
  const combatPct = Math.max(0, Math.min(100, 100 - summary.hideoutRatioPct));
  const avgStr = summary.avgMapDurationSec > 0 ? formatClockDuration(summary.avgMapDurationSec) : '—';
  const bestStr = summary.fastestMap ? formatClockDuration(summary.fastestMap.durationSec) : null;
  const bossPart = summary.bossesRun > 0 ? ` (${summary.bossesRun} Boss)` : '';

  const lines: string[] = [
    `**PoE2 Nexus — ${charPart}** · \`${league}\``,
    `> **Maps :** \`${summary.totalMapsRun}\`${bossPart} (${summary.mapsPerHour.toFixed(1)}/h) · ${isFr ? 'Moy' : 'Avg'} \`${avgStr}\`${bestStr ? ` · ${isFr ? 'Record' : 'Best'} \`${bestStr}\`` : ''}`,
    `> **${isFr ? 'Gains' : 'Profit'} :** \`${profit.divPerHour.toFixed(1)} Div/h\` · Total \`${profit.totalDivine.toFixed(2)} Div\` (\`${profit.exaltedPerMap} Ex/map\`) · Combat \`${combatPct}%\` / HO \`${summary.hideoutRatioPct}%\` · \`${summary.deathsCount}\` ${isFr ? 'mort(s)' : 'death(s)'}`,
  ];

  if (profit.topEntries.length > 0) {
    const topStr = profit.topEntries
      .slice(0, 3)
      .map((e) => {
        const tag = e.kind === 'sale' ? 'SALE' : e.id.startsWith('dump:') ? 'DUMP' : 'DROP';
        const val =
          e.valueDivine >= 0.5
            ? `${e.valueDivine.toFixed(2)} Div`
            : `${Math.round(e.valueExalted)} Ex`;
        return `\`${tag}\` ${e.label} (${val})`;
      })
      .join(' · ');
    lines.push(`> **${isFr ? 'Top loots' : 'Top drops'} :** ${topStr}`);
  }
  return lines.join('\n');
}

export function renderSessionShareCard(input: SessionShareCardInput): HTMLCanvasElement {
  const { summary, profit, league, locale } = input;
  const isFr = locale === 'fr';
  const { canvas, ctx } = createHiDpiCanvas();

  const charLabel = summary.characterName
    ? `${summary.characterName}${summary.characterAscendancy ? ` (${summary.characterAscendancy})` : ''}${summary.characterLevel ? ` · Lv ${summary.characterLevel}` : ''}`
    : isFr
      ? 'Session Path of Exile 2'
      : 'Path of Exile 2 Session';

  const subtitle = `${league} · Combat ${formatClockDuration(
    summary.totalMapTimeSec
  )} · Hideout ${formatClockDuration(summary.totalHideoutTimeSec)}`;

  drawCardShell(
    ctx,
    charLabel,
    subtitle,
    isFr ? 'CARTE SESSION' : 'SESSION CARD',
    `${new Date().toLocaleDateString(isFr ? 'fr-FR' : 'en-US')} · Client.txt + Alva Live`
  );

  // 4 Primary KPI Cards
  const kpiY = 132;
  const kpiH = 104;
  const gap = 16;
  const kpiW = (CARD_W - 88 - gap * 3) / 4;

  drawKpiBox(
    ctx,
    44,
    kpiY,
    kpiW,
    kpiH,
    isFr ? 'Maps terminées' : 'Maps completed',
    `${summary.totalMapsRun}`,
    summary.bossesRun > 0
      ? `${summary.bossesRun} Boss · ${summary.mapsPerHour.toFixed(1)}/h`
      : `${summary.mapsPerHour.toFixed(1)} maps/h`,
    COLORS.ink
  );

  drawKpiBox(
    ctx,
    44 + (kpiW + gap),
    kpiY,
    kpiW,
    kpiH,
    isFr ? 'Durée moyenne' : 'Avg clear time',
    summary.avgMapDurationSec > 0 ? formatClockDuration(summary.avgMapDurationSec) : '—',
    summary.fastestMap
      ? `${isFr ? 'Record' : 'Best'} ${formatClockDuration(summary.fastestMap.durationSec)}`
      : isFr
        ? 'Hors temps AFK'
        : 'Excludes AFK',
    COLORS.gainHi
  );

  drawKpiBox(
    ctx,
    44 + (kpiW + gap) * 2,
    kpiY,
    kpiW,
    kpiH,
    isFr ? 'Gains estimés / heure' : 'Session earnings / h',
    profit.totalDivine > 0 ? `${profit.divPerHour.toFixed(1)} Div/h` : '0.0 Div/h',
    profit.totalDivine > 0
      ? `${profit.totalDivine.toFixed(2)} Div · ${profit.exaltedPerMap} Ex/map`
      : isFr
        ? 'Ventes & drops suivis'
        : 'Tracked sales & drops',
    COLORS.accentHi
  );

  drawKpiBox(
    ctx,
    44 + (kpiW + gap) * 3,
    kpiY,
    kpiW,
    kpiH,
    isFr ? 'Hideout & Survie' : 'Hideout & Survival',
    `${summary.hideoutRatioPct}% HO`,
    `${summary.deathsCount} ${isFr ? 'mort(s)' : 'death(s)'} · +${summary.levelUpsCount} Lv`,
    summary.deathsCount === 0 ? COLORS.gainHi : COLORS.lossHi
  );

  // Combat vs Hideout Efficiency Strip
  const effY = 248;
  const effW = CARD_W - 88;
  const combatPct = Math.max(0, Math.min(100, 100 - summary.hideoutRatioPct));
  roundRect(ctx, 44, effY, effW, 24, 6);
  ctx.fillStyle = COLORS.surface;
  ctx.fill();
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  const barX = 186;
  const barW = effW - 320;
  const barY = effY + 8;
  const barH = 8;
  roundRect(ctx, barX, barY, barW, barH, 4);
  ctx.fillStyle = COLORS.inset;
  ctx.fill();
  const combatW = Math.round((barW * combatPct) / 100);
  if (combatW > 0) {
    roundRect(ctx, barX, barY, combatW, barH, 4);
    ctx.fillStyle = COLORS.gain;
    ctx.fill();
  }
  if (barW - combatW > 2) {
    roundRect(ctx, barX + combatW + 1, barY, Math.max(2, barW - combatW - 1), barH, 4);
    ctx.fillStyle = 'rgba(230, 216, 184, 0.32)';
    ctx.fill();
  }

  ctx.fillStyle = COLORS.gainHi;
  ctx.font = '600 12px "Fira Sans Condensed", "Segoe UI", sans-serif';
  ctx.fillText(`COMBAT ${combatPct}%`, 56, effY + 16);

  const rightEffLabel = `HIDEOUT ${summary.hideoutRatioPct}%`;
  const rEffW = ctx.measureText(rightEffLabel).width;
  ctx.fillStyle = COLORS.accent;
  ctx.fillText(rightEffLabel, 44 + effW - 12 - rEffW, effY + 16);

  // Lower Panel Left: Pace Bar Chart
  const lowerY = 284;
  const lowerH = 264;
  const leftW = 676;
  roundRect(ctx, 44, lowerY, leftW, lowerH, 10);
  ctx.fillStyle = COLORS.surface;
  ctx.fill();
  ctx.strokeStyle = COLORS.border;
  ctx.stroke();

  ctx.fillStyle = COLORS.ink;
  ctx.font = '600 15px "Fira Sans Condensed", "Segoe UI", sans-serif';
  ctx.fillText(
    isFr ? 'Régularité des dernières maps' : 'Recent Map Clear-Time Pace',
    64,
    lowerY + 29
  );

  const bars: ClientMapRun[] = summary.mapRuns
    .filter((r) => r.status === 'completed' && r.activeDurationSec >= 10)
    .slice(0, 18)
    .reverse();

  // Rolling 5-map delta badge in top-right of pace panel
  if (bars.length >= 5 && summary.avgMapDurationSec > 0) {
    const last5 = bars.slice(-5);
    const avg5 = last5.reduce((acc, r) => acc + r.activeDurationSec, 0) / last5.length;
    const deltaSec = Math.round(avg5 - summary.avgMapDurationSec);
    const deltaLabel =
      deltaSec <= 0
        ? `${isFr ? '5 dernières' : 'Last 5'} ${deltaSec}s`
        : `${isFr ? '5 dernières' : 'Last 5'} +${deltaSec}s`;
    ctx.font = '600 11.5px "Fira Sans Condensed", "Segoe UI", sans-serif';
    const dw = ctx.measureText(deltaLabel).width + 16;
    roundRect(ctx, 44 + leftW - 20 - dw, lowerY + 12, dw, 22, 5);
    ctx.fillStyle = deltaSec <= 0 ? 'rgba(139, 202, 106, 0.14)' : 'rgba(227, 165, 60, 0.14)';
    ctx.fill();
    ctx.strokeStyle = deltaSec <= 0 ? 'rgba(139, 202, 106, 0.45)' : 'rgba(227, 165, 60, 0.45)';
    ctx.stroke();
    ctx.fillStyle = deltaSec <= 0 ? COLORS.gainHi : COLORS.warn;
    ctx.fillText(deltaLabel, 44 + leftW - 20 - dw + 8, lowerY + 27);
  }

  const chartX = 64;
  const chartY = lowerY + 48;
  const chartW = leftW - 40;
  const chartH = lowerH - 92;

  if (bars.length === 0) {
    ctx.fillStyle = COLORS.inkMuted;
    ctx.font = '500 14px "Fira Sans Condensed", "Segoe UI", sans-serif';
    ctx.fillText(
      isFr ? 'Termine 2 maps pour afficher la courbe de cadence.' : 'Complete 2 maps to render pace bars.',
      chartX,
      chartY + chartH / 2
    );
  } else {
    const maxSec = Math.max(60, summary.avgMapDurationSec || 0, ...bars.map((b) => b.activeDurationSec));
    const slotW = chartW / bars.length;
    const barW = Math.max(10, Math.min(34, slotW - 8));

    bars.forEach((b, idx) => {
      const bh = Math.max(12, (b.activeDurationSec / maxSec) * chartH);
      const bx = chartX + idx * slotW + (slotW - barW) / 2;
      const by = chartY + chartH - bh;
      roundRect(ctx, bx, by, barW, bh, 4);
      ctx.fillStyle =
        b.kind === 'boss'
          ? COLORS.boss
          : b.deaths > 0
            ? COLORS.loss
            : summary.avgMapDurationSec > 0 && b.activeDurationSec <= summary.avgMapDurationSec
              ? COLORS.gain
              : COLORS.accent;
      ctx.fill();
    });

    // Average dashed line + pill label (drawn on top so always legible)
    if (summary.avgMapDurationSec > 0) {
      const avgY = Math.max(
        chartY + 10,
        Math.min(chartY + chartH - 10, chartY + chartH - (summary.avgMapDurationSec / maxSec) * chartH)
      );
      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = 'rgba(230, 216, 184, 0.68)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(chartX, avgY);
      ctx.lineTo(chartX + chartW, avgY);
      ctx.stroke();
      ctx.restore();

      const avgTag = `${isFr ? 'Moy' : 'Avg'} ${formatClockDuration(summary.avgMapDurationSec)}`;
      ctx.font = '600 11px "Fira Sans Condensed", "Segoe UI", sans-serif';
      const tw = ctx.measureText(avgTag).width + 12;
      roundRect(ctx, chartX + chartW - tw, avgY - 10, tw, 18, 4);
      ctx.fillStyle = COLORS.inset;
      ctx.fill();
      ctx.strokeStyle = COLORS.borderStrong;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = COLORS.accentHi;
      ctx.fillText(avgTag, chartX + chartW - tw + 6, avgY + 3);
    }

    // Compact bottom legend
    const legendY = lowerY + lowerH - 16;
    const legendItems: Array<[string, string]> = [
      [COLORS.gain, isFr ? 'Rapide' : 'Fast'],
      [COLORS.accent, isFr ? 'Standard' : 'Avg'],
      [COLORS.boss, 'Boss'],
      [COLORS.loss, isFr ? 'Mort' : 'Death'],
    ];
    let lx = chartX;
    ctx.font = '500 11.5px "Fira Sans Condensed", "Segoe UI", sans-serif';
    for (const [color, text] of legendItems) {
      roundRect(ctx, lx, legendY - 8, 8, 8, 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.fillStyle = COLORS.inkMuted;
      ctx.fillText(text, lx + 12, legendY);
      lx += ctx.measureText(text).width + 26;
    }

    const runsTag = `${bars.length} runs`;
    const rtw = ctx.measureText(runsTag).width;
    ctx.fillStyle = COLORS.inkMuted;
    ctx.fillText(runsTag, chartX + chartW - rtw, legendY);
  }

  // Lower Panel Right: Top Sales, Drops & Dump Tab Breakdown
  const rightX = 44 + leftW + 18;
  const rightW = CARD_W - 44 - rightX;
  roundRect(ctx, rightX, lowerY, rightW, lowerH, 10);
  ctx.fillStyle = COLORS.surface;
  ctx.fill();
  ctx.strokeStyle = COLORS.border;
  ctx.stroke();

  ctx.fillStyle = COLORS.ink;
  ctx.font = '600 15px "Fira Sans Condensed", "Segoe UI", sans-serif';
  ctx.fillText(
    isFr ? 'Meilleures ventes & drops' : 'Top Sales & Drops',
    rightX + 20,
    lowerY + 29
  );

  // Breakdown strip: Sales vs Drops vs Dump Tab
  const dumpDivine = profit.entries
    .filter((e) => e.id.startsWith('dump:'))
    .reduce((acc, e) => acc + e.valueDivine, 0);
  const manualDropsDivine = Math.max(0, profit.dropsDivine - dumpDivine);
  const hasBreakdown = profit.totalDivine > 0;
  let listStartY = lowerY + 48;

  if (hasBreakdown) {
    const chips: Array<{ label: string; color: string }> = [];
    if (profit.salesDivine > 0) {
      chips.push({
        label: `${isFr ? 'Ventes' : 'Sales'} ${profit.salesDivine.toFixed(2)}D`,
        color: COLORS.accentHi,
      });
    }
    if (manualDropsDivine > 0) {
      chips.push({
        label: `Drops ${manualDropsDivine.toFixed(2)}D`,
        color: COLORS.gainHi,
      });
    }
    if (dumpDivine > 0) {
      chips.push({
        label: `Dump ${dumpDivine.toFixed(2)}D`,
        color: COLORS.infoHi,
      });
    }
    let cx = rightX + 20;
    ctx.font = '600 11px "Fira Sans Condensed", "Segoe UI", sans-serif';
    for (const chip of chips) {
      const cw = ctx.measureText(chip.label).width + 14;
      if (cx + cw > rightX + rightW - 16) break;
      roundRect(ctx, cx, lowerY + 40, cw, 20, 5);
      ctx.fillStyle = COLORS.inset;
      ctx.fill();
      ctx.strokeStyle = COLORS.border;
      ctx.stroke();
      ctx.fillStyle = chip.color;
      ctx.fillText(chip.label, cx + 7, lowerY + 54);
      cx += cw + 8;
    }
    listStartY = lowerY + 72;
  }

  if (profit.topEntries.length === 0) {
    ctx.fillStyle = COLORS.inkMuted;
    ctx.font = '500 13px "Fira Sans Condensed", "Segoe UI", sans-serif';
    ctx.fillText(
      isFr ? 'Clique « Vendu ✓ » sur un whisper' : 'Click "Sold ✓" on a trade whisper',
      rightX + 20,
      lowerY + 76
    );
    ctx.fillText(
      isFr ? 'ou scanne ton Dump Tab pour calculer Div/h.' : 'or diff your Dump Tab to track live Div/h.',
      rightX + 20,
      lowerY + 98
    );
  } else {
    const maxRows = hasBreakdown ? 4 : 5;
    profit.topEntries.slice(0, maxRows).forEach((entry, idx) => {
      const ey = listStartY + idx * 43;
      roundRect(ctx, rightX + 16, ey, rightW - 32, 35, 6);
      ctx.fillStyle = COLORS.inset;
      ctx.fill();
      ctx.strokeStyle = 'rgba(176, 214, 205, 0.06)';
      ctx.stroke();

      const isDump = entry.kind !== 'sale' && entry.id.startsWith('dump:');
      ctx.fillStyle =
        entry.kind === 'sale'
          ? COLORS.accentHi
          : isDump
            ? COLORS.infoHi
            : COLORS.gainHi;
      ctx.font = '600 11px "Fira Sans Condensed", "Segoe UI", sans-serif';
      const tag = entry.kind === 'sale' ? 'SALE' : isDump ? 'DUMP' : 'DROP';
      ctx.fillText(tag, rightX + 26, ey + 22);

      ctx.fillStyle = COLORS.ink;
      ctx.font = '500 12.5px "Fira Sans Condensed", "Segoe UI", sans-serif';
      ctx.fillText(truncateText(ctx, entry.label, rightW - 190), rightX + 70, ey + 22);

      const valStr =
        entry.valueDivine >= 0.5
          ? `${entry.valueDivine.toFixed(2)} Div`
          : `${Math.round(entry.valueExalted)} Ex`;
      ctx.font = '600 12px "Fira Sans Condensed", "Segoe UI", sans-serif';
      const vw = ctx.measureText(valStr).width;
      ctx.fillStyle = COLORS.accentHi;
      ctx.fillText(valStr, rightX + rightW - 26 - vw, ey + 22);
    });
  }

  return canvas;
}

interface BuildAuditShareCardInput {
  build: Pob2BuildDetail;
  stats: Pob2StatSnapshot;
  ratings: readonly SlotRating[];
  topWeights: readonly RankedBuildStatWeight[];
  usedLiveWeights: boolean;
  weaponSetLabel: string;
  locale: Locale;
}

export function renderBuildAuditShareCard(input: BuildAuditShareCardInput): HTMLCanvasElement {
  const { build, stats, ratings, topWeights, usedLiveWeights, weaponSetLabel, locale } = input;
  const isFr = locale === 'fr';
  const { canvas, ctx } = createHiDpiCanvas();

  const ratedSlots = ratings.filter((r) => !r.skipReason);
  const avgScore =
    ratedSlots.length > 0
      ? Math.round(ratedSlots.reduce((acc, r) => acc + r.scorePct, 0) / ratedSlots.length)
      : 0;

  const num = (k: string) => {
    const v = stats[k];
    return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0;
  };

  drawCardShell(
    ctx,
    build.name,
    `Lv ${build.level} ${build.ascendancy || build.className} · Weapon Set ${weaponSetLabel} · ${
      usedLiveWeights ? 'Live PoB2 Headless' : 'XML Audit'
    }`,
    isFr ? 'AUDIT BUILD POB2' : 'POB2 BUILD AUDIT',
    `${new Date().toLocaleDateString(isFr ? 'fr-FR' : 'en-US')} · PoB2 Headless + Trade2 Weighted Sum`
  );

  // 4 Primary KPI Boxes
  const kpiY = 136;
  const kpiH = 104;
  const gap = 16;
  const kpiW = (CARD_W - 88 - gap * 3) / 4;

  const numLoc = isFr ? 'fr-FR' : 'en-US';
  drawKpiBox(
    ctx,
    44,
    kpiY,
    kpiW,
    kpiH,
    'Total EHP',
    num('TotalEHP').toLocaleString(numLoc),
    `HP ${num('Life').toLocaleString(numLoc)} · ES ${num('EnergyShield').toLocaleString(numLoc)}`,
    COLORS.ink
  );

  drawKpiBox(
    ctx,
    44 + (kpiW + gap),
    kpiY,
    kpiW,
    kpiH,
    isFr ? 'Résistances' : 'Resistances',
    `${num('FireResist')}/${num('ColdResist')}/${num('LightningResist')}%`,
    `Chaos ${num('ChaosResist')}%`,
    num('FireResist') >= 75 && num('ColdResist') >= 75 && num('LightningResist') >= 75
      ? COLORS.gainHi
      : COLORS.warn
  );

  drawKpiBox(
    ctx,
    44 + (kpiW + gap) * 2,
    kpiY,
    kpiW,
    kpiH,
    isFr ? 'Score équipement moy.' : 'Average gear score',
    `${avgScore}%`,
    `${ratedSlots.length} ${isFr ? 'slots notés' : 'rated slots'}`,
    avgScore >= 75 ? COLORS.gainHi : avgScore >= 55 ? COLORS.accentHi : COLORS.lossHi
  );

  const weakest = ratedSlots[0];
  drawKpiBox(
    ctx,
    44 + (kpiW + gap) * 3,
    kpiY,
    kpiW,
    kpiH,
    isFr ? 'Priorité upgrade #1' : 'Top upgrade priority',
    weakest ? weakest.slot : '—',
    weakest
      ? `${isFr ? weakest.tierFr : weakest.tier} · ${weakest.scorePct}%`
      : isFr
        ? 'Équipement complet'
        : 'All geared',
    COLORS.accentHi
  );

  // Left: Top 5 PoB2 Marginal Stat Weights
  const lowerY = 262;
  const lowerH = 282;
  const leftW = 470;
  roundRect(ctx, 44, lowerY, leftW, lowerH, 10);
  ctx.fillStyle = COLORS.surface;
  ctx.fill();
  ctx.strokeStyle = COLORS.border;
  ctx.stroke();

  ctx.fillStyle = COLORS.ink;
  ctx.font = '600 15px "Fira Sans Condensed", "Segoe UI", sans-serif';
  ctx.fillText(
    isFr ? 'Top Poids de Stats PoB2' : 'Top PoB2 Stat Weights',
    64,
    lowerY + 30
  );

  if (topWeights.length === 0) {
    ctx.fillStyle = COLORS.inkMuted;
    ctx.font = '500 13px "Fira Sans Condensed", "Segoe UI", sans-serif';
    ctx.fillText(
      isFr ? 'Lance un Audit Live PoB2 pour les poids.' : 'Run Live PoB2 Audit to compute weights.',
      64,
      lowerY + 76
    );
  } else {
    topWeights.slice(0, 5).forEach((w, idx) => {
      const wy = lowerY + 50 + idx * 44;
      roundRect(ctx, 60, wy, leftW - 32, 36, 6);
      ctx.fillStyle = COLORS.inset;
      ctx.fill();
      ctx.strokeStyle = 'rgba(176, 214, 205, 0.06)';
      ctx.stroke();

      const parts: string[] = [];
      if (w.dpsPctPerSample >= 0.1) parts.push(`+${w.dpsPctPerSample.toFixed(1)}% DPS`);
      if (w.ehpPctPerSample >= 0.1) parts.push(`+${w.ehpPctPerSample.toFixed(1)}% EHP`);
      const rightTxt = parts.join(' · ') || `w ${w.weightPerUnit}`;
      ctx.font = '600 12.5px "Fira Sans Condensed", "Segoe UI", sans-serif';
      const rw = ctx.measureText(rightTxt).width;
      ctx.fillStyle = w.dpsPctPerSample >= w.ehpPctPerSample ? COLORS.accentHi : COLORS.gainHi;
      ctx.fillText(rightTxt, 44 + leftW - 30 - rw, wy + 23);

      ctx.fillStyle = COLORS.ink;
      ctx.font = '500 13px "Fira Sans Condensed", "Segoe UI", sans-serif';
      const maxLabelW = Math.max(100, leftW - 72 - rw);
      ctx.fillText(truncateText(ctx, isFr ? w.labelFr : w.labelEn, maxLabelW), 74, wy + 23);
    });
  }

  // Right: Gear Slot Ratings Grid (2 columns × 5 rows)
  const rightX = 44 + leftW + 18;
  const rightW = CARD_W - 44 - rightX;
  roundRect(ctx, rightX, lowerY, rightW, lowerH, 10);
  ctx.fillStyle = COLORS.surface;
  ctx.fill();
  ctx.strokeStyle = COLORS.border;
  ctx.stroke();

  ctx.fillStyle = COLORS.ink;
  ctx.font = '600 15px "Fira Sans Condensed", "Segoe UI", sans-serif';
  ctx.fillText(
    isFr ? `Slots d'équipement (Lv ${build.level})` : `Gear Slot Audit (Lv ${build.level})`,
    rightX + 20,
    lowerY + 30
  );

  const cols = 2;
  const cellGap = 10;
  const cellW = (rightW - 40 - cellGap) / cols;
  if (ratedSlots.length === 0) {
    ctx.fillStyle = COLORS.inkMuted;
    ctx.font = '500 13px "Fira Sans Condensed", "Segoe UI", sans-serif';
    ctx.fillText(
      isFr ? 'Aucun slot d’équipement détecté dans le XML.' : 'No gear slots detected in build XML.',
      rightX + 20,
      lowerY + 76
    );
  }
  ratedSlots.slice(0, 10).forEach((slot, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = rightX + 20 + col * (cellW + cellGap);
    const cy = lowerY + 50 + row * 44;
    roundRect(ctx, cx, cy, cellW, 36, 6);
    ctx.fillStyle = COLORS.inset;
    ctx.fill();
    ctx.strokeStyle = 'rgba(176, 214, 205, 0.06)';
    ctx.stroke();

    ctx.fillStyle = COLORS.ink;
    ctx.font = '600 12.5px "Fira Sans Condensed", "Segoe UI", sans-serif';
    ctx.fillText(truncateText(ctx, slot.slot, cellW - 105), cx + 12, cy + 23);

    const scoreTxt = `${slot.scorePct}%`;
    ctx.font = '600 12.5px "Fira Sans Condensed", "Segoe UI", sans-serif';
    const sw = ctx.measureText(scoreTxt).width;
    ctx.fillStyle =
      slot.scorePct >= 80
        ? COLORS.gainHi
        : slot.scorePct >= 60
          ? COLORS.infoHi
          : slot.scorePct >= 45
            ? COLORS.warn
            : COLORS.lossHi;
    ctx.fillText(scoreTxt, cx + cellW - 12 - sw, cy + 23);
  });

  return canvas;
}

export async function copyCardPngToClipboard(
  canvas: HTMLCanvasElement,
  fallbackFilename: string
): Promise<'copied' | 'downloaded'> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png');
  });

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return 'copied';
    } catch {
      // Fallback to direct PNG download if clipboard image write is blocked
    }
  }
  triggerBlobDownload(blob, fallbackFilename);
  return 'downloaded';
}

export async function downloadCardPng(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png');
  });
  triggerBlobDownload(blob, filename);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
