import React from 'react';
import { getDictionary, type AppSettings, type Locale } from '@poe2-nexus/shared';
import {
  Bell,
  Coins,
  Filter,
  Hammer,
  Map as MapIcon,
  Newspaper,
  Regex,
  Settings,
  Tag,
  Timer,
  User,
  type LucideIcon,
} from 'lucide-react';
import type { PrimaryTab } from './TopBar';

interface NavRailProps {
  activeTab: PrimaryTab;
  onSelectTab: (tab: PrimaryTab) => void;
  locale: Locale;
  hotkeys: AppSettings['hotkeys'];
  alertCount: number;
  sniperUnreadCount: number;
  hasUnreadNews: boolean;
  oauthConnected: boolean;
}

interface RailItem {
  id: PrimaryTab;
  label: string;
  title: string;
  Icon: LucideIcon;
  hotkey?: string;
  count?: number;
  dot?: boolean;
}

export const NavRail: React.FC<NavRailProps> = React.memo(
  ({
    activeTab,
    onSelectTab,
    locale,
    hotkeys,
    alertCount,
    sniperUnreadCount,
    hasUnreadNews,
    oauthConnected,
  }) => {
    const { nav } = getDictionary(locale);
    const isFr = locale === 'fr';

    const screens: RailItem[] = [
      { id: 'war-map', label: isFr ? 'Carte' : 'Map', title: nav.warMap, Icon: MapIcon, hotkey: hotkeys.openWarMap },
      { id: 'alva', label: 'Alva', title: isFr ? 'Économie Alva' : 'Alva Economy', Icon: Coins, hotkey: hotkeys.openAlva },
      { id: 'price-check', label: isFr ? 'Prix' : 'Price', title: 'Price Check', Icon: Tag, hotkey: hotkeys.priceCheck },
      { id: 'session', label: 'Session', title: nav.session, Icon: Timer },
      { id: 'tools', label: 'Regex', title: isFr ? 'Regex & Antisèches' : 'Regex & Cheat Sheets', Icon: Regex },
      { id: 'build-planner', label: 'Builds', title: 'Build Planner', Icon: Hammer, count: sniperUnreadCount },
      { id: 'loot-filters', label: isFr ? 'Filtres' : 'Filters', title: isFr ? 'Filtres de Loot' : 'Loot Filters', Icon: Filter },
    ];

    const utilities: RailItem[] = [
      { id: 'news', label: isFr ? 'Actus' : 'News', title: isFr ? 'Patch Notes & Annonces PoE2' : 'PoE2 Patch Notes & News', Icon: Newspaper, dot: hasUnreadNews },
      { id: 'alerts', label: nav.alerts, title: nav.alerts, Icon: Bell, count: alertCount },
      { id: 'oauth-profile', label: isFr ? 'Compte' : 'Account', title: nav.account, Icon: User, dot: oauthConnected },
      { id: 'settings', label: isFr ? 'Réglages' : 'Settings', title: nav.settings, Icon: Settings },
    ];

    const renderItem = ({ id, label, title, Icon, hotkey, count = 0, dot }: RailItem) => {
      const active = activeTab === id;
      return (
        <button
          key={id}
          type="button"
          aria-label={title}
          aria-current={active ? 'page' : undefined}
          title={hotkey ? `${title} (${hotkey})` : title}
          onClick={() => onSelectTab(id)}
          className={`relative flex w-full shrink-0 flex-col items-center gap-1 rounded-md py-1.5 text-small font-medium ${
            active ? 'bg-accent text-accent-ink' : 'text-ink-3 hover:bg-raised hover:text-ink'
          }`}
        >
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
          <span className="leading-none">{label}</span>
          {count > 0 && (
            <span className="font-mono-num absolute top-0.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gain px-1 text-micro leading-none font-semibold text-accent-ink">
              {count > 9 ? '9+' : count}
            </span>
          )}
          {dot && count === 0 && (
            <span className="absolute top-1.5 right-4 h-2 w-2 rounded-full border border-inset bg-gain" />
          )}
        </button>
      );
    };

    return (
      <nav
        aria-label={isFr ? 'Écrans' : 'Screens'}
        className="nx-no-scrollbar flex w-[76px] shrink-0 flex-col justify-between gap-3 overflow-y-auto bg-inset px-1.5 py-2 select-none"
      >
        <div className="flex flex-col gap-1">{screens.map(renderItem)}</div>
        <div className="flex flex-col gap-1">{utilities.map(renderItem)}</div>
      </nav>
    );
  }
);
