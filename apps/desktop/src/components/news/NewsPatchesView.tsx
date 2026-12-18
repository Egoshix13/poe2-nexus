import React, { useMemo, useState } from 'react';
import {
  buildNewsPlainExcerpt,
  parseSteamNewsBlocks,
  type Locale,
  type NewsInlineSpan,
  type Poe2NewsCategory,
  type Poe2NewsItem,
  type Poe2NewsPayload,
} from '@poe2-nexus/shared';
import {
  BookOpen,
  ExternalLink,
  Newspaper,
  RefreshCw,
  Search,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { openPoeUrl } from '../../lib/bridge';

interface NewsPatchesViewProps {
  payload: Poe2NewsPayload | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  locale: Locale;
}

type CategoryFilter = 'all' | 'patch_dev' | 'league' | 'event';

const CATEGORY_META: Record<
  Poe2NewsCategory,
  { en: string; fr: string; cls: string }
> = {
  patch: {
    en: 'PATCH / HOTFIX',
    fr: 'PATCH / HOTFIX',
    cls: 'border-[#3db885]/45 bg-[#3db885]/18 text-emerald-200',
  },
  dev: {
    en: 'DEV UPDATE',
    fr: 'DEV / ÉQUILIBRAGE',
    cls: 'border-[#c8a258]/50 bg-[#c8a258]/20 text-[#f8e9c6]',
  },
  league: {
    en: '1.0 & LEAGUE',
    fr: '1.0 & LIGUE',
    cls: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
  },
  event: {
    en: 'EVENT / DROPS',
    fr: 'ÉVÉNEMENT / DROPS',
    cls: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-200',
  },
  news: {
    en: 'NEWS',
    fr: 'ACTU GGG',
    cls: 'border-white/12 bg-white/[0.06] text-stone-300',
  },
};

function renderInlineSpans(spans: NewsInlineSpan[]) {
  return spans.map((sp, idx) => {
    if (sp.kind === 'bold') {
      return (
        <strong key={idx} className="font-semibold text-stone-100">
          {sp.text}
        </strong>
      );
    }
    if (sp.kind === 'italic') {
      return (
        <em key={idx} className="italic text-stone-200">
          {sp.text}
        </em>
      );
    }
    if (sp.kind === 'link') {
      return (
        <button
          key={idx}
          type="button"
          onClick={() => void openPoeUrl(sp.url)}
          className="inline text-[#e4c580] underline decoration-[#c8a258]/45 underline-offset-2 hover:text-[#fff2cc]"
        >
          {sp.text}
        </button>
      );
    }
    return <React.Fragment key={idx}>{sp.text}</React.Fragment>;
  });
}

function formatNewsDate(tsSec: number, locale: Locale): string {
  if (!tsSec) return '';
  try {
    return new Date(tsSec * 1000).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-US', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export const NewsPatchesView: React.FC<NewsPatchesViewProps> = ({
  payload,
  loading,
  error,
  onRefresh,
  locale,
}) => {
  const isFr = locale === 'fr';
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedGid, setSelectedGid] = useState<string | null>(null);

  const items = payload?.items ?? [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (filter === 'patch_dev' && it.category !== 'patch' && it.category !== 'dev') return false;
      if (filter === 'league' && it.category !== 'league') return false;
      if (filter === 'event' && it.category !== 'event') return false;
      if (q) {
        const hay = `${it.title} ${it.author} ${it.contents}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, filter, query]);

  const activeItem: Poe2NewsItem | null = useMemo(() => {
    if (selectedGid) {
      const hit = filtered.find((it) => it.gid === selectedGid);
      if (hit) return hit;
    }
    return filtered[0] ?? null;
  }, [filtered, selectedGid]);

  const activeBlocks = useMemo(
    () => (activeItem ? parseSteamNewsBlocks(activeItem.contents) : []),
    [activeItem]
  );

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-[#0b0c10] p-4 text-xs">
      {/* Header Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.06] bg-[#11131a] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Newspaper className="h-4 w-4 text-[#e4c580]" />
            <h1 className="font-display text-sm font-bold tracking-[0.1em] text-[#f2dfb3] uppercase">
              {isFr ? 'Patch Notes & Annonces PoE2' : 'PoE2 Patch Notes & Official News'}
            </h1>
          </div>

          <div className="flex items-center gap-0.5 rounded-xl border border-white/[0.06] bg-[#0b0d13] p-0.5 font-mono-num text-[10px]">
            {(
              [
                ['all', isFr ? 'Tout' : 'All'],
                ['patch_dev', isFr ? 'Patchs & Dev' : 'Patches & Dev'],
                ['league', isFr ? '1.0 & Ligue' : '1.0 & League'],
                ['event', isFr ? 'Drops & Events' : 'Drops & Events'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                  filter === id
                    ? 'bg-[#c8a258]/22 text-[#f6e6be] ring-1 ring-[#c8a258]/40'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isFr ? 'Chercher patch, skill...' : 'Search patch, skill...'}
              className="nx-input h-8 w-44 pr-2.5 pl-8 text-[11px]"
            />
          </div>

          <button
            type="button"
            onClick={() => void openPoeUrl('https://store.steampowered.com/news/app/2694490')}
            className="flex h-8 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#161923] px-3 text-[10.5px] font-medium text-stone-200 transition-colors hover:border-[#c8a258]/45 hover:text-[#f2dfb3]"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#c8a258]" />
            {isFr ? 'Hub Officiel' : 'Official Hub'}
            <ExternalLink className="h-3 w-3 opacity-70" />
          </button>

          <button
            type="button"
            onClick={() => void openPoeUrl('https://www.pathofexile.com/forum')}
            className="flex h-8 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#161923] px-3 text-[10.5px] font-medium text-stone-200 transition-colors hover:border-[#c8a258]/45 hover:text-[#f2dfb3]"
          >
            <Wrench className="h-3.5 w-3.5 text-stone-400" />
            {isFr ? 'Forum GGG' : 'GGG Forum'}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="flex h-8 items-center gap-1.5 rounded-xl border border-[#c8a258]/35 bg-[#c8a258]/15 px-3 text-[10.5px] font-semibold text-[#f2dfb3] transition-colors hover:bg-[#c8a258]/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {isFr ? 'Actualiser' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && !payload && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-950/25 px-4 py-2.5 font-mono-num text-[11px] text-rose-200">
          {error}
        </div>
      )}

      {/* Main Split: Feed List (4/12) + Structured Reader (8/12) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 overflow-hidden lg:grid-cols-12">
        {/* Left List */}
        <aside className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-[#11131a] lg:col-span-5 xl:col-span-4">
          <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] px-4 py-2.5 font-mono-num text-[10px] text-stone-400 uppercase">
            <span>
              {isFr ? 'Flux officiel GGG' : 'Official GGG Feed'} ({filtered.length})
            </span>
            <span className="flex items-center gap-1.5 text-[9.5px]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  payload?.stale ? 'bg-amber-400' : 'bg-[#3db885]'
                }`}
              />
              {payload?.stale ? (isFr ? 'Cache' : 'Cached') : isFr ? 'Synchro auto 30m' : 'Auto 30m'}
            </span>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-white/[0.04] overflow-y-auto">
            {loading && items.length === 0 ? (
              <div className="space-y-2 p-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded-xl bg-white/[0.04]" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-6 text-center text-stone-500">
                {isFr ? 'Aucune annonce trouvée.' : 'No official announcements found.'}
              </div>
            ) : (
              filtered.map((item) => {
                const active = activeItem?.gid === item.gid;
                const cat = CATEGORY_META[item.category] ?? CATEGORY_META.news;
                return (
                  <button
                    key={item.gid}
                    type="button"
                    onClick={() => setSelectedGid(item.gid)}
                    className={`block w-full px-4 py-3 text-left transition-colors ${
                      active
                        ? 'bg-[#c8a258]/[0.12] ring-1 ring-inset ring-[#c8a258]/30'
                        : 'hover:bg-white/[0.025]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono-num text-[9px]">
                      <span className={`rounded-full border px-2 py-0.5 font-bold uppercase ${cat.cls}`}>
                        {isFr ? cat.fr : cat.en}
                      </span>
                      <span className="text-stone-500">{formatNewsDate(item.dateTs, locale)}</span>
                    </div>
                    <h3
                      className={`mt-1.5 text-[12px] leading-snug font-semibold ${
                        active ? 'text-[#f8e9c6]' : 'text-stone-100'
                      }`}
                    >
                      {item.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-stone-400">
                      {buildNewsPlainExcerpt(item.contents, 130)}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Full Formatted Reader */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-[#11131a] lg:col-span-7 xl:col-span-8">
          {!activeItem ? (
            <div className="flex flex-1 items-center justify-center p-6 text-stone-500">
              {isFr
                ? 'Sélectionne une annonce à gauche pour lire les détails.'
                : 'Select an announcement on the left to read full notes.'}
            </div>
          ) : (
            <>
              <div className="shrink-0 border-b border-white/[0.06] bg-[#0e1017] px-6 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 font-mono-num text-[10px]">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 font-bold uppercase ${
                        (CATEGORY_META[activeItem.category] ?? CATEGORY_META.news).cls
                      }`}
                    >
                      {isFr
                        ? (CATEGORY_META[activeItem.category] ?? CATEGORY_META.news).fr
                        : (CATEGORY_META[activeItem.category] ?? CATEGORY_META.news).en}
                    </span>
                    <span className="text-stone-400">{formatNewsDate(activeItem.dateTs, locale)}</span>
                    <span className="text-stone-600">·</span>
                    <span className="text-[#c8a258]">{activeItem.author}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => void openPoeUrl(activeItem.url)}
                    className="flex h-7.5 items-center gap-1.5 rounded-lg border border-[#c8a258]/40 bg-[#c8a258]/15 px-3 text-[10.5px] font-medium whitespace-nowrap text-[#f2dfb3] transition-colors hover:bg-[#c8a258]/25"
                  >
                    <Sparkles className="h-3 w-3" />
                    {isFr ? 'Lire sur Steam / GGG' : 'Open Official Post'}
                    <ExternalLink className="h-3 w-3 opacity-75" />
                  </button>
                </div>

                <h2 className="mt-2 font-display text-lg font-bold tracking-wide text-[#f6e8c8]">
                  {activeItem.title}
                </h2>
              </div>

              <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-6 py-5 text-[12.5px] leading-relaxed text-stone-300">
                {activeBlocks.length === 0 ? (
                  <p className="text-stone-500">
                    {isFr
                      ? 'Contenu court ou média uniquement — clique sur « Lire sur Steam / GGG » pour voir les images.'
                      : 'Media-focused announcement — click "Open Official Post" to view full artwork/video.'}
                  </p>
                ) : (
                  activeBlocks.map((block, idx) => {
                    if (block.kind === 'heading') {
                      return (
                        <h3
                          key={idx}
                          className="border-b border-white/[0.06] pt-2 pb-1 font-display text-[13.5px] font-bold tracking-wide text-[#e4c580]"
                        >
                          {block.text}
                        </h3>
                      );
                    }
                    if (block.kind === 'quote') {
                      return (
                        <blockquote
                          key={idx}
                          className="rounded-r-xl border-l-2 border-[#c8a258]/60 bg-[#c8a258]/[0.06] px-4 py-2.5 text-stone-200 italic"
                        >
                          {renderInlineSpans(block.spans)}
                        </blockquote>
                      );
                    }
                    if (block.kind === 'list') {
                      return (
                        <ul key={idx} className="space-y-1.5 pl-4">
                          {block.items.map((li, liIdx) => (
                            <li key={liIdx} className="relative pl-3 text-stone-200">
                              <span className="absolute top-[9px] left-0 h-1.5 w-1.5 rounded-full bg-[#c8a258]" />
                              {renderInlineSpans(li)}
                            </li>
                          ))}
                        </ul>
                      );
                    }
                    return (
                      <p key={idx} className="text-stone-300">
                        {renderInlineSpans(block.spans)}
                      </p>
                    );
                  })
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
