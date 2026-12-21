import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildNewsPlainExcerpt,
  parseSteamNewsBlocks,
  type Locale,
  type NewsInlineSpan,
  type Poe2NewsCategory,
  type Poe2NewsItem,
  type Poe2NewsPayload,
} from '@poe2-nexus/shared';
import { BookOpen, ExternalLink, Newspaper, RefreshCw, Search, Wrench } from 'lucide-react';
import { openPoeUrl } from '../../lib/bridge';

interface NewsPatchesViewProps {
  payload: Poe2NewsPayload | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  locale: Locale;
}

type CategoryFilter = 'all' | 'patch_dev' | 'league' | 'event';

const CATEGORY_META: Record<Poe2NewsCategory, { en: string; fr: string; cls: string }> = {
  patch: {
    en: 'Patch / Hotfix',
    fr: 'Patch / Hotfix',
    cls: 'border-[#4eae80]/40 bg-[#4eae80]/14 text-[#7fd1a8]',
  },
  dev: {
    en: 'Dev Update',
    fr: 'Dev / Équilibrage',
    cls: 'border-[#c99c5e]/45 bg-[#c99c5e]/15 text-[#eed49f]',
  },
  league: {
    en: '1.0 & League',
    fr: '1.0 & Ligue',
    cls: 'border-[#6b9bc3]/40 bg-[#6b9bc3]/14 text-[#9bc4e6]',
  },
  event: {
    en: 'Event / Drops',
    fr: 'Événement / Drops',
    cls: 'border-[#9b7bc4]/40 bg-[#9b7bc4]/14 text-[#c7b0e8]',
  },
  news: {
    en: 'News',
    fr: 'Actu GGG',
    cls: 'border-[rgba(245,240,230,0.12)] bg-[rgba(245,240,230,0.04)] text-[#b5b0a6]',
  },
};

function renderInlineSpans(spans: NewsInlineSpan[]) {
  return spans.map((sp, idx) => {
    if (sp.kind === 'bold') {
      return (
        <strong key={idx} className="font-semibold text-[#ece9e2]">
          {sp.text}
        </strong>
      );
    }
    if (sp.kind === 'italic') {
      return (
        <em key={idx} className="italic text-[#ece9e2]">
          {sp.text}
        </em>
      );
    }
    if (sp.kind === 'link') {
      return (
        <button
          key={idx}
          type="button"
          onClick={() => void openPoeUrl(sp.url).catch(() => {})}
          className="inline text-[#eed49f] underline decoration-[#c99c5e]/50 underline-offset-2 transition-colors hover:text-[#f6e6c5]"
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
  const readerScrollRef = useRef<HTMLDivElement | null>(null);

  const items = useMemo(() => payload?.items ?? [], [payload]);

  const { excerptsByGid, plainTextByGid } = useMemo(() => {
    const excerpts = new Map<string, string>();
    const plain = new Map<string, string>();
    for (const it of items) {
      excerpts.set(it.gid, buildNewsPlainExcerpt(it.contents, 130));
      plain.set(it.gid, buildNewsPlainExcerpt(it.contents, 4000).toLowerCase());
    }
    return { excerptsByGid: excerpts, plainTextByGid: plain };
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (filter === 'patch_dev' && it.category !== 'patch' && it.category !== 'dev') return false;
      if (filter === 'league' && it.category !== 'league') return false;
      if (filter === 'event' && it.category !== 'event') return false;
      if (q) {
        const hay = `${it.title.toLowerCase()} ${it.author.toLowerCase()} ${plainTextByGid.get(it.gid) || ''}`;
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, filter, query, plainTextByGid]);

  const activeItem: Poe2NewsItem | null = useMemo(() => {
    if (selectedGid) {
      const hit = filtered.find((it) => it.gid === selectedGid);
      if (hit) return hit;
    }
    return filtered[0] ?? null;
  }, [filtered, selectedGid]);

  // Reset reader scroll to top when switching articles
  useEffect(() => {
    if (readerScrollRef.current) {
      readerScrollRef.current.scrollTop = 0;
    }
  }, [activeItem?.gid]);

  const activeBlocks = useMemo(
    () => (activeItem ? parseSteamNewsBlocks(activeItem.contents) : []),
    [activeItem]
  );

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-[#111110] p-4 text-xs text-[#ece9e2]">
      {/* Header Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Newspaper className="h-4 w-4 text-[#c99c5e]" />
            <h1 className="font-display text-[14px] font-semibold text-[#ece9e2]">
              {isFr ? 'Patch notes & annonces PoE2' : 'PoE2 patch notes & official news'}
            </h1>
          </div>

          <div className="nx-segment">
            {(
              [
                ['all', isFr ? 'Tout' : 'All'],
                ['patch_dev', isFr ? 'Patchs & Dev' : 'Patches & Dev'],
                ['league', isFr ? '1.0 & Ligue' : '1.0 & League'],
                ['event', 'Drops & Events'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`nx-segment-btn ${filter === id ? 'nx-segment-btn-active' : ''}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#747068]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isFr ? 'Chercher patch, skill…' : 'Search patch, skill…'}
              className="nx-input h-8 w-44 pr-2.5 pl-8 text-[11.5px]"
            />
          </div>

          <button
            type="button"
            onClick={() =>
              void openPoeUrl('https://store.steampowered.com/news/app/2694490').catch(() => {})
            }
            className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#c99c5e]" />
            {isFr ? 'Hub officiel' : 'Official hub'}
            <ExternalLink className="h-3 w-3 opacity-70" />
          </button>

          <button
            type="button"
            onClick={() => void openPoeUrl('https://www.pathofexile.com/forum').catch(() => {})}
            className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
          >
            <Wrench className="h-3.5 w-3.5 text-[#938e85]" />
            {isFr ? 'Forum GGG' : 'GGG Forum'}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {isFr ? 'Actualiser' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-[#d85c5c]/40 bg-[#d85c5c]/10 px-4 py-2 text-[11.5px] text-[#f2b3b3]">
          <span className="truncate">{error}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="nx-btn shrink-0 px-2.5 py-0.5 text-[11px]"
          >
            {isFr ? 'Réessayer' : 'Retry'}
          </button>
        </div>
      )}

      {/* Main Split */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 overflow-hidden lg:grid-cols-12">
        {/* Left Feed List */}
        <aside className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] lg:col-span-5 xl:col-span-4">
          <div className="flex shrink-0 items-center justify-between border-b border-[rgba(245,240,230,0.08)] px-4 py-2.5 text-[11px] text-[#938e85]">
            <span className="font-medium text-[#ece9e2]">
              {isFr ? 'Flux officiel GGG' : 'Official GGG feed'} ({filtered.length})
            </span>
            <span className="flex items-center gap-1.5 font-mono-num text-[10px]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  payload?.stale ? 'bg-[#d69a47]' : 'bg-[#4eae80]'
                }`}
              />
              {payload?.stale ? (isFr ? 'Cache' : 'Cached') : isFr ? 'Synchro 30m' : 'Auto 30m'}
            </span>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-[rgba(245,240,230,0.05)] overflow-y-auto">
            {loading && items.length === 0 ? (
              <div className="space-y-2 p-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-16 animate-pulse rounded-md bg-[rgba(245,240,230,0.04)]"
                  />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-6 text-center text-[#747068]">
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
                        ? 'bg-[#c99c5e]/11 shadow-[inset_3px_0_0_#c99c5e]'
                        : 'hover:bg-[rgba(245,240,230,0.025)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className={`rounded border px-1.5 py-0.5 font-medium ${cat.cls}`}>
                        {isFr ? cat.fr : cat.en}
                      </span>
                      <span className="font-mono-num text-[#747068]">
                        {formatNewsDate(item.dateTs, locale)}
                      </span>
                    </div>
                    <h3
                      className={`mt-1.5 text-[12.5px] leading-snug font-semibold ${
                        active ? 'text-[#eed49f]' : 'text-[#ece9e2]'
                      }`}
                    >
                      {item.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[#938e85]">
                      {excerptsByGid.get(item.gid)}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Formatted Reader */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] lg:col-span-7 xl:col-span-8">
          {!activeItem ? (
            <div className="flex flex-1 items-center justify-center p-6 text-[#747068]">
              {isFr
                ? 'Sélectionne une annonce à gauche pour lire les détails.'
                : 'Select an announcement on the left to read full notes.'}
            </div>
          ) : (
            <>
              <div className="shrink-0 border-b border-[rgba(245,240,230,0.08)] bg-[#161614] px-6 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span
                      className={`rounded border px-2 py-0.5 font-medium ${
                        (CATEGORY_META[activeItem.category] ?? CATEGORY_META.news).cls
                      }`}
                    >
                      {isFr
                        ? (CATEGORY_META[activeItem.category] ?? CATEGORY_META.news).fr
                        : (CATEGORY_META[activeItem.category] ?? CATEGORY_META.news).en}
                    </span>
                    <span className="font-mono-num text-[#938e85]">
                      {formatNewsDate(activeItem.dateTs, locale)}
                    </span>
                    <span className="text-[#747068]">·</span>
                    <span className="text-[#b5b0a6]">{activeItem.author}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => void openPoeUrl(activeItem.url).catch(() => {})}
                    className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11px] whitespace-nowrap"
                  >
                    {isFr ? 'Lire sur Steam / GGG' : 'Open official post'}
                    <ExternalLink className="h-3 w-3 opacity-80" />
                  </button>
                </div>

                <h2 className="mt-2.5 font-display text-lg font-semibold text-[#ece9e2]">
                  {activeItem.title}
                </h2>
              </div>

              <div
                ref={readerScrollRef}
                className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-6 py-5 text-[13px] leading-relaxed text-[#b5b0a6]"
              >
                {activeBlocks.length === 0 ? (
                  <p className="text-[#747068]">
                    {isFr
                      ? 'Contenu court ou média uniquement — clique sur « Lire sur Steam / GGG » pour voir les images.'
                      : 'Media-focused announcement — click "Open official post" to view full artwork/video.'}
                  </p>
                ) : (
                  activeBlocks.map((block, idx) => {
                    if (block.kind === 'heading') {
                      return (
                        <h3
                          key={idx}
                          className="border-b border-[rgba(245,240,230,0.08)] pt-2 pb-1.5 font-display text-[14.5px] font-semibold text-[#ece9e2]"
                        >
                          {block.text}
                        </h3>
                      );
                    }
                    if (block.kind === 'quote') {
                      return (
                        <blockquote
                          key={idx}
                          className="rounded-r-lg border-l-2 border-[#c99c5e]/60 bg-[#c99c5e]/[0.07] px-4 py-2.5 text-[#ece9e2] italic"
                        >
                          {renderInlineSpans(block.spans)}
                        </blockquote>
                      );
                    }
                    if (block.kind === 'list') {
                      return (
                        <ul key={idx} className="space-y-1.5 pl-4">
                          {block.items.map((li, liIdx) => (
                            <li key={liIdx} className="relative pl-3 text-[#d7d3cb]">
                              <span className="absolute top-[9px] left-0 h-1.5 w-1.5 rounded-full bg-[#c99c5e]" />
                              {renderInlineSpans(li)}
                            </li>
                          ))}
                        </ul>
                      );
                    }
                    return (
                      <p key={idx} className="text-[#c5c0b7]">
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
