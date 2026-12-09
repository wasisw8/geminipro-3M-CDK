import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Globe,
  Layers,
  Moon,
  Palette,
  RefreshCw,
  SearchCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Monitor,
  Wrench,
  Zap,
} from 'lucide-react';
import type { AppearanceState, DensityMode, SurfaceMode, ThemeMode } from '../hooks/useAppearance';
import type { QueueState } from '../hooks/useQueueSummary';
import type { V2StatusState } from '../hooks/useV2Status';
import { LANG_OPTIONS, t, type LangCode } from '../i18n/translations';

export type PortalVersion = 'v1' | 'v2';
export type NavView = 'redeem' | 'batch' | 'check' | 'tools' | 'guide';
export type V2NavView = 'v2-workspace' | 'v2-replace' | 'v2-guide';

export const BUY_CDK_URL =
  'https://belanjadigital.web.id/product/cmx8o1ikg022uo5t6mujf8c1o';

interface AppShellProps {
  version: PortalVersion;
  onSelectVersion: (v: PortalVersion) => void;
  view: NavView;
  onSelectView: (view: NavView) => void;
  v2View: V2NavView;
  onSelectV2View: (view: V2NavView) => void;
  activeTaskCount: number;
  lang: LangCode;
  onSelectLang: (lang: LangCode) => void;
  appearance: AppearanceState;
  onThemeChange: (mode: ThemeMode) => void;
  onSurfaceChange: (mode: SurfaceMode) => void;
  onDensityChange: (mode: DensityMode) => void;
  queue: QueueState;
  onRefreshQueue: () => void;
  v2Status: V2StatusState;
  onRefreshV2Status: () => void;
  children: ReactNode;
}

export function AppShell({
  version,
  onSelectVersion,
  view,
  onSelectView,
  v2View,
  onSelectV2View,
  activeTaskCount,
  lang,
  onSelectLang,
  appearance,
  onThemeChange,
  onSurfaceChange,
  onDensityChange,
  queue,
  onRefreshQueue,
  v2Status,
  onRefreshV2Status,
  children,
}: AppShellProps) {
  const [railOpen, setRailOpen] = useState(true);
  const [openMenu, setOpenMenu] = useState<'lang' | 'appearance' | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const v1NavItems: Array<{ id: NavView; label: string; icon: ReactNode; badge?: number }> = [
    { id: 'redeem', label: t(lang, 'nav_redeem'), icon: <Zap size={20} />, badge: activeTaskCount || undefined },
    { id: 'batch', label: t(lang, 'nav_batch'), icon: <Layers size={20} /> },
    { id: 'check', label: t(lang, 'nav_check'), icon: <SearchCheck size={20} /> },
    { id: 'tools', label: t(lang, 'nav_tools'), icon: <Wrench size={20} /> },
    { id: 'guide', label: t(lang, 'nav_guide'), icon: <BookOpen size={20} /> },
  ];

  const v2NavItems: Array<{ id: V2NavView; label: string; icon: ReactNode }> = [
    { id: 'v2-workspace', label: t(lang, 'v2_nav_workspace'), icon: <Zap size={20} /> },
    { id: 'v2-replace', label: t(lang, 'v2_nav_replace'), icon: <RefreshCw size={20} /> },
    { id: 'v2-guide', label: t(lang, 'v2_nav_guide'), icon: <BookOpen size={20} /> },
  ];

  const currentLangObj = LANG_OPTIONS.find((item) => item.code === lang) || LANG_OPTIONS[0];

  const heroTitleMap: Record<NavView, string> = {
    redeem: t(lang, 'hero_single_title'),
    batch: t(lang, 'hero_batch_title'),
    check: t(lang, 'hero_check_title'),
    tools: t(lang, 'hero_tools_title'),
    guide: t(lang, 'hero_guide_title'),
  };

  const heroSubMap: Record<NavView, string> = {
    redeem: t(lang, 'hero_single_sub'),
    batch: t(lang, 'hero_batch_sub'),
    check: t(lang, 'hero_check_sub'),
    tools: t(lang, 'hero_tools_sub'),
    guide: t(lang, 'hero_guide_sub'),
  };

  const v2HeroTitleMap: Record<V2NavView, string> = {
    'v2-workspace': t(lang, 'v2_hero_workspace_title'),
    'v2-replace': t(lang, 'v2_hero_replace_title'),
    'v2-guide': t(lang, 'v2_hero_guide_title'),
  };

  const v2HeroSubMap: Record<V2NavView, string> = {
    'v2-workspace': t(lang, 'v2_hero_workspace_sub'),
    'v2-replace': t(lang, 'v2_hero_replace_sub'),
    'v2-guide': t(lang, 'v2_hero_guide_sub'),
  };

  const renderVersionSwitch = () => (
    <div className="version-switch" role="group" aria-label="Portal Version">
      <button
        type="button"
        aria-pressed={version === 'v1'}
        onClick={() => onSelectVersion('v1')}
      >
        V1
      </button>
      <button
        type="button"
        aria-pressed={version === 'v2'}
        onClick={() => onSelectVersion('v2')}
      >
        V2
      </button>
    </div>
  );

  const renderToolsBar = (mobile = false) => (
    <div
      className={mobile ? 'top__actions' : 'tools tools--desktop'}
      ref={!mobile ? menuContainerRef : undefined}
    >
      {renderVersionSwitch()}

      <a
        className="btn btn--primary btn--sm"
        href={BUY_CDK_URL}
        target="_blank"
        rel="noopener noreferrer"
        style={{ height: 38 }}
      >
        <ShoppingBag size={14} />
        <span>{t(lang, 'buy_cdk')}</span>
      </a>

      {version === 'v1' ? (
        <div
          className={`queue-pill ${queue.status === 'idle' ? 'is-idle' : queue.status === 'offline' ? 'is-offline' : ''}`}
          title={queue.hasSessionCdk ? undefined : t(lang, 'queue_idle_tip')}
        >
          <span className="queue-pill__dot" />
          <span>
            <strong>{queue.queued !== null ? queue.queued.toLocaleString() : '—'}</strong>{' '}
            {!mobile && t(lang, 'queue_queued')}
          </span>
          <span>·</span>
          <span>
            <strong>{queue.subscribing !== null ? queue.subscribing.toLocaleString() : '—'}</strong>{' '}
            {!mobile && t(lang, 'queue_subscribing')}
          </span>
          {queue.hasSessionCdk && (
            <button
              type="button"
              onClick={onRefreshQueue}
              title={t(lang, 'refresh_now')}
              aria-label={t(lang, 'refresh_now')}
              style={{ display: 'inline-grid', placeItems: 'center' }}
            >
              <RefreshCw size={13} />
            </button>
          )}
        </div>
      ) : (
        <div
          className={`queue-pill ${!v2Status.operational ? 'is-offline' : ''}`}
          title="GET Gemini V2 Live Queue"
        >
          <span className="queue-pill__dot" />
          <span>
            <strong>{v2Status.queued !== null ? v2Status.queued.toLocaleString() : '—'}</strong>{' '}
            {!mobile && t(lang, 'queue_queued')}
          </span>
          <span>·</span>
          <span>
            <strong>{v2Status.processing !== null ? v2Status.processing.toLocaleString() : '—'}</strong>{' '}
            {!mobile && t(lang, 'queue_subscribing')}
          </span>
          <button
            type="button"
            onClick={onRefreshV2Status}
            title={t(lang, 'refresh_now')}
            aria-label={t(lang, 'refresh_now')}
            style={{ display: 'inline-grid', placeItems: 'center' }}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      )}

      <div className="popover-wrap">
        <button
          type="button"
          className="tbtn"
          onClick={() => setOpenMenu(openMenu === 'lang' ? null : 'lang')}
          aria-expanded={openMenu === 'lang'}
        >
          <Globe size={15} />
          <span>{currentLangObj.flag} {currentLangObj.short}</span>
        </button>

        {openMenu === 'lang' && (
          <div className="popover" role="menu">
            <div className="popover__title">Language</div>
            {LANG_OPTIONS.map((item) => (
              <button
                key={item.code}
                type="button"
                className={`popover__item ${lang === item.code ? 'is-active' : ''}`}
                onClick={() => {
                  onSelectLang(item.code);
                  setOpenMenu(null);
                }}
              >
                <span>{item.flag} {item.label}</span>
                <span className="mono">{item.short}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="popover-wrap">
        <button
          type="button"
          className="tbtn"
          onClick={() => setOpenMenu(openMenu === 'appearance' ? null : 'appearance')}
          aria-expanded={openMenu === 'appearance'}
          title={t(lang, 'appearance_btn')}
        >
          <Palette size={15} />
          {!mobile && <span>{t(lang, 'appearance_btn')}</span>}
        </button>

        {openMenu === 'appearance' && (
          <div className="popover" role="dialog" style={{ minWidth: 250 }}>
            <div className="popover__title">{t(lang, 'appearance_theme')}</div>
            <div className="seg seg--block" style={{ marginBottom: 6 }}>
              <button
                type="button"
                aria-pressed={appearance.theme === 'light'}
                onClick={() => onThemeChange('light')}
              >
                <Sun size={14} />
                {t(lang, 'appearance_light')}
              </button>
              <button
                type="button"
                aria-pressed={appearance.theme === 'dark'}
                onClick={() => onThemeChange('dark')}
              >
                <Moon size={14} />
                {t(lang, 'appearance_dark')}
              </button>
              <button
                type="button"
                aria-pressed={appearance.theme === 'system'}
                onClick={() => onThemeChange('system')}
              >
                <Monitor size={14} />
                {t(lang, 'appearance_system')}
              </button>
            </div>

            <div className="popover__title">{t(lang, 'appearance_surface')}</div>
            <div className="seg seg--block" style={{ marginBottom: 6 }}>
              <button
                type="button"
                aria-pressed={appearance.surface === 'solid'}
                onClick={() => onSurfaceChange('solid')}
              >
                {t(lang, 'appearance_solid')}
              </button>
              <button
                type="button"
                aria-pressed={appearance.surface === 'glass'}
                onClick={() => onSurfaceChange('glass')}
              >
                {t(lang, 'appearance_glass')}
              </button>
            </div>

            <div className="popover__title">{t(lang, 'appearance_density')}</div>
            <div className="seg seg--block">
              <button
                type="button"
                aria-pressed={appearance.density === 'comfortable'}
                onClick={() => onDensityChange('comfortable')}
              >
                {t(lang, 'appearance_comfortable')}
              </button>
              <button
                type="button"
                aria-pressed={appearance.density === 'compact'}
                onClick={() => onDensityChange('compact')}
              >
                {t(lang, 'appearance_compact')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="app">
      <div className={`frame ${railOpen ? 'is-rail-open' : ''}`}>
        {/* Mobile Top Sticky Bar */}
        <header className="top">
          <div className="top__brand">
            <Sparkles size={16} />
            <span>{version === 'v1' ? 'G3M' : 'PX3'}</span>
          </div>
          {renderToolsBar(true)}
        </header>

        {/* Desktop Dark-Ink Left Rail */}
        <aside className={`rail ${railOpen ? 'is-open' : ''}`} aria-label="Primary Navigation">
          <div className="rail__body">
            <div className="rail__brand">
              <div className="rail__logo">
                <Sparkles size={18} />
              </div>
              <div className="rail__brand-text">
                <span>{version === 'v1' ? t(lang, 'brand_name') : 'GET GEMINI V2'}</span>
                <span className="rail__sub">
                  {version === 'v1' ? t(lang, 'brand_sub') : 'PX3 · Xiaomi Portal'}
                </span>
              </div>
            </div>

            <nav className="rail__nav">
              {version === 'v1'
                ? v1NavItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="rail__item"
                      aria-current={view === item.id ? 'page' : undefined}
                      onClick={() => onSelectView(item.id)}
                      title={!railOpen ? item.label : undefined}
                    >
                      <span className="rail__icon">
                        {item.icon}
                        {item.badge ? <span className="rail__dot" /> : null}
                      </span>
                      <span className="rail__label">{item.label}</span>
                      {item.badge ? <span className="rail__count">{item.badge}</span> : null}
                    </button>
                  ))
                : v2NavItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="rail__item"
                      aria-current={v2View === item.id ? 'page' : undefined}
                      onClick={() => onSelectV2View(item.id)}
                      title={!railOpen ? item.label : undefined}
                    >
                      <span className="rail__icon">{item.icon}</span>
                      <span className="rail__label">{item.label}</span>
                    </button>
                  ))}
            </nav>

            <div className="rail__foot">
              <div className="rail__foot-badge">{version === 'v1' ? 'V1' : 'V2'}</div>
              <span className="rail__foot-text">
                {version === 'v1' ? 'G3M · FULL' : 'PX3 · Xiaomi'}
              </span>
            </div>
          </div>

          <button
            type="button"
            className="rail__toggle"
            onClick={() => setRailOpen((prev) => !prev)}
            aria-label={railOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          >
            {railOpen ? <ChevronLeft size={15} /> : <ChevronRight size={15} />}
          </button>
        </aside>

        {/* Main Workspace */}
        <main id="main" className="main">
          <div className="content">
            <div className="phead-bar">
              <div className="phead">
                <h1>{version === 'v1' ? heroTitleMap[view] : v2HeroTitleMap[v2View]}</h1>
                <p>{version === 'v1' ? heroSubMap[view] : v2HeroSubMap[v2View]}</p>
              </div>
              {renderToolsBar(false)}
            </div>

            {children}

            <footer className="app-footer">
              <span>{t(lang, 'footer_text')}</span>
              <span className="mono">
                {version === 'v1' ? 'V1 · Gemini 3M' : 'V2 · GET Gemini PX3'}
              </span>
            </footer>
          </div>
        </main>
      </div>

      {/* Mobile Floating Dark-Ink Bottom Tabbar */}
      <nav
        className={`tabbar ${version === 'v2' ? 'is-v2' : ''}`}
        aria-label="Mobile Navigation"
      >
        {version === 'v1'
          ? v1NavItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="tabbar__btn"
                aria-current={view === item.id ? 'page' : undefined}
                onClick={() => onSelectView(item.id)}
              >
                {item.badge ? <span className="tabbar__badge">{item.badge}</span> : null}
                {item.icon}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                  {item.label}
                </span>
              </button>
            ))
          : v2NavItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="tabbar__btn"
                aria-current={v2View === item.id ? 'page' : undefined}
                onClick={() => onSelectV2View(item.id)}
              >
                {item.icon}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                  {item.label}
                </span>
              </button>
            ))}
      </nav>
    </div>
  );
}
