import { useEffect, useState } from 'react';
import { AppShell, type NavView, type PortalVersion, type V2NavView } from './components/AppShell';
import { BatchRedeemView } from './components/BatchRedeemView';
import { CheckCdkView } from './components/CheckCdkView';
import { GuideCard } from './components/GuideCard';
import { GuideVideoSection } from './components/GuideVideoSection';
import { KeyToolsView } from './components/KeyToolsView';
import { SingleRedeemView } from './components/SingleRedeemView';
import { ToastStack } from './components/ToastStack';
import { V2GuideView } from './components/v2/V2GuideView';
import { V2ReplaceKeysView } from './components/v2/V2ReplaceKeysView';
import { V2WorkspaceView } from './components/v2/V2WorkspaceView';
import { useAppearance } from './hooks/useAppearance';
import { useQueueSummary } from './hooks/useQueueSummary';
import { useToast } from './hooks/useToast';
import { useTrackedOrders } from './hooks/useTrackedOrders';
import { useV2Status } from './hooks/useV2Status';
import { LANG_OPTIONS, type LangCode } from './i18n/translations';

const LANG_STORAGE_KEY = 'g3m_portal_language';
const VERSION_STORAGE_KEY = 'g3m_portal_version';

function getInitialLang(): LangCode {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY) as LangCode | null;
    if (saved && LANG_OPTIONS.some((l) => l.code === saved)) return saved;
  } catch {
    // ignore
  }
  const browser = (navigator.language || 'id').toLowerCase().split('-')[0] as LangCode;
  return LANG_OPTIONS.some((l) => l.code === browser) ? browser : 'id';
}

function getInitialVersion(): PortalVersion {
  try {
    const params = new URLSearchParams(window.location.search);
    const paramV = params.get('v');
    if (paramV === '2' || paramV === 'v2') return 'v2';
    if (paramV === '1' || paramV === 'v1') return 'v1';
    const saved = localStorage.getItem(VERSION_STORAGE_KEY);
    if (saved === 'v2') return 'v2';
  } catch {
    // ignore
  }
  return 'v1';
}

export function App() {
  const [version, setVersion] = useState<PortalVersion>(getInitialVersion);
  const [view, setView] = useState<NavView>('redeem');
  const [v2View, setV2View] = useState<V2NavView>('v2-workspace');
  const [v2FocusPayments, setV2FocusPayments] = useState(false);
  const [v2ActiveKey, setV2ActiveKey] = useState('');
  const [v2KeyUpdate, setV2KeyUpdate] = useState<{
    oldKey: string;
    newKey: string;
    quota: number;
    nonce: number;
  } | null>(null);

  const [lang, setLang] = useState<LangCode>(getInitialLang);

  const { appearance, setTheme, setSurface, setDensity } = useAppearance();
  const { queue, registerSessionCdk, refreshQueue } = useQueueSummary();
  const { orders, activeCount, isPolling, addOrders, removeOrder, clearCompleted, pollNow } =
    useTrackedOrders(lang);
  const { v2Status, refreshV2Status } = useV2Status(version === 'v2');
  const { toasts, pushToast } = useToast();

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // ignore
    }
  }, [lang]);

  useEffect(() => {
    try {
      localStorage.setItem(VERSION_STORAGE_KEY, version);
    } catch {
      // ignore
    }
  }, [version]);

  const jumpToVideo = () => {
    setView('guide');
    window.setTimeout(() => {
      document.getElementById('gmail-guide-video')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 60);
  };

  return (
    <>
      <AppShell
        version={version}
        onSelectVersion={setVersion}
        view={view}
        onSelectView={setView}
        v2View={v2View}
        onSelectV2View={(next) => {
          setV2FocusPayments(false);
          setV2View(next);
        }}
        activeTaskCount={activeCount}
        lang={lang}
        onSelectLang={setLang}
        appearance={appearance}
        onThemeChange={setTheme}
        onSurfaceChange={setSurface}
        onDensityChange={setDensity}
        queue={queue}
        onRefreshQueue={() => void refreshQueue()}
        v2Status={v2Status}
        onRefreshV2Status={() => void refreshV2Status()}
      >
        {version === 'v1' ? (
          <>
            {view === 'redeem' && (
              <>
                <SingleRedeemView
                  lang={lang}
                  orders={orders}
                  isPolling={isPolling}
                  onRefreshTracked={() => void pollNow()}
                  onAddOrders={addOrders}
                  onRemoveOrder={removeOrder}
                  onClearDone={clearCompleted}
                  onRegisterSessionCdk={registerSessionCdk}
                  onJumpToGuideVideo={jumpToVideo}
                  onNotify={pushToast}
                />
                <GuideVideoSection lang={lang} />
              </>
            )}

            {view === 'batch' && (
              <BatchRedeemView
                lang={lang}
                orders={orders}
                isPolling={isPolling}
                onRefreshTracked={() => void pollNow()}
                onAddOrders={addOrders}
                onNotify={pushToast}
              />
            )}

            {view === 'check' && (
              <CheckCdkView
                lang={lang}
                onRegisterSessionCdk={registerSessionCdk}
                onNotify={pushToast}
              />
            )}

            {view === 'tools' && <KeyToolsView lang={lang} onNotify={pushToast} />}

            {view === 'guide' && (
              <div className="stack">
                <GuideCard lang={lang} />
                <GuideVideoSection lang={lang} />
              </div>
            )}
          </>
        ) : (
          <>
            {v2View === 'v2-workspace' && (
              <V2WorkspaceView
                lang={lang}
                externalKeyUpdate={v2KeyUpdate}
                onActiveKeyChange={setV2ActiveKey}
                onOpenGuide={(focusPayments = false) => {
                  setV2FocusPayments(focusPayments);
                  setV2View('v2-guide');
                }}
                onNotify={pushToast}
              />
            )}

            {v2View === 'v2-replace' && (
              <V2ReplaceKeysView
                lang={lang}
                seedKey={v2ActiveKey}
                onReplacement={(oldKey, newKey, quota) => {
                  setV2KeyUpdate({ oldKey, newKey, quota, nonce: Date.now() });
                }}
                onNotify={pushToast}
              />
            )}

            {v2View === 'v2-guide' && (
              <V2GuideView lang={lang} focusPayments={v2FocusPayments} />
            )}
          </>
        )}
      </AppShell>

      <ToastStack toasts={toasts} />
    </>
  );
}

export default App;
