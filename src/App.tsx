import { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  AppShell,
  type NavView,
  type PortalVersion,
  type V2NavView,
  type V3NavView,
} from './components/AppShell';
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
import { V3GuideView } from './components/v3/V3GuideView';
import { V3ReplaceKeysView } from './components/v3/V3ReplaceKeysView';
import { V3WorkspaceView } from './components/v3/V3WorkspaceView';
import { useAppearance } from './hooks/useAppearance';
import { useQueueSummary } from './hooks/useQueueSummary';
import { useToast } from './hooks/useToast';
import { useTrackedOrders } from './hooks/useTrackedOrders';
import { useV2Status } from './hooks/useV2Status';
import { useV3Status } from './hooks/useV3Status';
import { LANG_OPTIONS, t, type LangCode } from './i18n/translations';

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
    if (paramV === '3' || paramV === 'v3') return 'v3';
    if (paramV === '2' || paramV === 'v2') return 'v2';
    if (paramV === '1' || paramV === 'v1') return 'v1';
    const saved = localStorage.getItem(VERSION_STORAGE_KEY);
    if (saved === 'v2' || saved === 'v3') return saved;
  } catch {
    // ignore
  }
  return 'v1';
}

export function App() {
  const [version, setVersion] = useState<PortalVersion>(getInitialVersion);
  const [view, setView] = useState<NavView>('redeem');
  const [v2View, setV2View] = useState<V2NavView>('v2-workspace');
  const [v3View, setV3View] = useState<V3NavView>('v3-workspace');

  const [v2FocusPayments, setV2FocusPayments] = useState(false);
  const [v2ActiveKey, setV2ActiveKey] = useState('');
  const [v2KeyUpdate, setV2KeyUpdate] = useState<{
    oldKey: string;
    newKey: string;
    quota: number;
    nonce: number;
  } | null>(null);

  const [v3ActiveKey, setV3ActiveKey] = useState('');
  const [v3KeyUpdate, setV3KeyUpdate] = useState<{
    oldKey: string;
    newKey: string;
    nonce: number;
  } | null>(null);

  const [lang, setLang] = useState<LangCode>(getInitialLang);

  const { appearance, setTheme, setSurface, setDensity } = useAppearance();
  const { queue, maintenance, registerSessionCdk, refreshQueue, reportMaintenance } =
    useQueueSummary(version === 'v1');
  const {
    orders,
    activeCount,
    isPolling,
    addOrders,
    removeOrder,
    clearCompleted,
    cancelTrackedOrder,
    pollNow,
  } = useTrackedOrders(lang);
  const { v2Status, refreshV2Status } = useV2Status(version === 'v2');
  const { v3Status, loading: v3StatusLoading, refreshV3Status } = useV3Status(version === 'v3');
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
        v3View={v3View}
        onSelectV3View={setV3View}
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
        v3Status={v3Status}
        onRefreshV3Status={() => void refreshV3Status()}
      >
        {version === 'v1' ? (
          <>
            {maintenance.enabled && (
              <div className="banner banner--warn" role="alert" style={{ marginBottom: 16 }}>
                <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <div className="banner__body">
                  <strong>
                    {t(lang, 'maintenance_title')}
                    {maintenance.reason ? ` — ${maintenance.reason}` : ''}
                  </strong>
                  <span>
                    {t(lang, 'maintenance_desc')} {t(lang, 'maintenance_readonly_note')}
                  </span>
                </div>
                <div className="banner__actions">
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => void refreshQueue()}
                  >
                    <RefreshCw size={13} />
                    {t(lang, 'refresh_now')}
                  </button>
                </div>
              </div>
            )}

            {view === 'redeem' && (
              <>
                <SingleRedeemView
                  lang={lang}
                  orders={orders}
                  isPolling={isPolling}
                  maintenance={maintenance}
                  onMaintenanceDetected={reportMaintenance}
                  onRefreshTracked={() => void pollNow()}
                  onAddOrders={addOrders}
                  onRemoveOrder={removeOrder}
                  onCancelOrder={cancelTrackedOrder}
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
                maintenance={maintenance}
                onMaintenanceDetected={reportMaintenance}
                onRefreshTracked={() => void pollNow()}
                onAddOrders={addOrders}
                onCancelOrder={cancelTrackedOrder}
                onNotify={pushToast}
              />
            )}

            {view === 'check' && (
              <CheckCdkView
                lang={lang}
                maintenance={maintenance}
                onMaintenanceDetected={reportMaintenance}
                onRegisterSessionCdk={registerSessionCdk}
                onNotify={pushToast}
              />
            )}

            {view === 'tools' && (
              <KeyToolsView
                lang={lang}
                maintenance={maintenance}
                onMaintenanceDetected={reportMaintenance}
                onNotify={pushToast}
              />
            )}

            {view === 'guide' && (
              <div className="stack">
                <GuideCard lang={lang} />
                <GuideVideoSection lang={lang} />
              </div>
            )}
          </>
        ) : version === 'v2' ? (
          <>
            {v2View === 'v2-workspace' && (
              <V2WorkspaceView
                lang={lang}
                accepting={v2Status.accepting}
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
        ) : (
          <>
            {v3View === 'v3-workspace' && (
              <V3WorkspaceView
                lang={lang}
                status={v3Status}
                externalKeyUpdate={v3KeyUpdate}
                onActiveKeyChange={setV3ActiveKey}
                onNotify={pushToast}
              />
            )}

            {v3View === 'v3-replace' && (
              <V3ReplaceKeysView
                lang={lang}
                seedKey={v3ActiveKey}
                onReplacement={(oldKey, newKey) => {
                  setV3KeyUpdate({ oldKey, newKey, nonce: Date.now() });
                }}
                onNotify={pushToast}
              />
            )}

            {v3View === 'v3-guide' && (
              <V3GuideView
                lang={lang}
                status={v3Status}
                loading={v3StatusLoading}
                onRefreshStatus={() => void refreshV3Status()}
              />
            )}
          </>
        )}
      </AppShell>

      <ToastStack toasts={toasts} />
    </>
  );
}

export default App;
