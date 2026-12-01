import { App as NativeApp } from '@capacitor/app';
import { native } from '../utils/storage';
import { createBackHandler } from '../utils/androidBack';
import { useEffect, useState, useRef } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { connectTrafficWS } from '../api/mihomo';
import { BottomNav } from '../components/BottomNav';
import { ActionResult, ErrorBanner, Toast } from '../components/Feedback';
import { TopStatusBar } from '../components/TopStatusBar';
import { ConnectionsPage } from '../features/connections/ConnectionsPage';
import { OverviewPage } from '../features/home/OverviewPage';
import { NodePickerSheet } from '../features/proxies/NodePickerSheet';
import { SettingsPage } from '../features/settings/SettingsPage';
import { useConsole } from '../store/console';
import { useHealth } from '../store/health';
import { HealthCheckSheet } from '../features/health/HealthCheckSheet';
export function App() {
  const {
    context,
    status,
    error,
    streamError,
    refresh,
    selectedGroup,
    setStream,
    reportStreamError,
    changeMode,
    busy,
    recover,
    recovery,
    reconnectVersion,
    loading,
  } = useConsole();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    if (!native()) return;
    let active = true;
    const back = createBackHandler({
      home: () => pathname === '/',
      goHome: () => navigate('/', { replace: true }),
      busy: () => useConsole.getState().busy,
      notify: (message) => useConsole.getState().notify(message),
      minimize: () =>
        void NativeApp.minimizeApp().catch(() => useConsole.getState().notify('未能返回系统桌面')),
    });
    const subscription = NativeApp.addListener('backButton', () => {
      if (active) back();
    });
    return () => {
      active = false;
      void subscription.then((listener) => listener.remove());
    };
  }, [navigate, pathname]);
  const pendingRecovery = useRef(false);
  const healthOpen = useHealth((state) => state.open);
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    const resume = () => {
      if (document.hidden) return;
      if (useConsole.getState().busy || useConsole.getState().loading)
        pendingRecovery.current = true;
      else {
        pendingRecovery.current = false;
        void recover();
      }
    };
    const change = () => {
      setVisible(!document.hidden);
      resume();
    };
    const online = () => resume();
    document.addEventListener('visibilitychange', change);
    window.addEventListener('online', online);
    return () => {
      document.removeEventListener('visibilitychange', change);
      window.removeEventListener('online', online);
    };
  }, [recover]);
  useEffect(() => {
    if (visible && !busy && !loading && pendingRecovery.current) {
      pendingRecovery.current = false;
      void recover();
    }
  }, [visible, busy, loading, recover]);
  useEffect(() => {
    useHealth.getState().close();
    useHealth.getState().hydrate(context);
  }, [context]);
  useEffect(() => {
    if (recovery !== 'restored') return;
    const timer = setTimeout(() => useConsole.setState({ recovery: 'idle' }), 2200);
    return () => clearTimeout(timer);
  }, [recovery]);
  useEffect(() => {
    if (!visible || status !== 'connected') {
      setStream('paused');
      return;
    }
    return connectTrafficWS(
      {
        onTraffic: (traffic, source) => {
          if (useConsole.getState().context === context) setStream(source ?? 'live', traffic);
        },
        onStatus: (state) => {
          if (useConsole.getState().context === context) setStream(state);
        },
        onError: (streamError) => {
          if (useConsole.getState().context === context) reportStreamError(streamError);
        },
      },
      context,
    );
  }, [visible, context, status, setStream, reportStreamError, reconnectVersion]);
  return (
    <>
      <div className="app-shell">
        <TopStatusBar />
        <div aria-live="polite" className="recovery-strip text-xs text-muted">
          {recovery === 'reconnecting'
            ? '重连中…'
            : recovery === 'restored'
              ? '已恢复'
              : recovery === 'offline'
                ? '暂未恢复，请检查连接'
                : ''}
        </div>
        <main id="main-content">
          {error && (
            <>
              <ErrorBanner message={error} onRetry={() => void refresh()} />
              <button
                className="secondary-button mb-4 w-full"
                disabled={busy}
                onClick={() => void changeMode('mock')}
              >
                进入演示模式
              </button>
            </>
          )}
          {streamError && !error && (
            <ErrorBanner
              message={`实时流量暂不可用。${streamError}`}
              onRetry={() => void refresh()}
            />
          )}
          <ActionResult />
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/connections" element={<ConnectionsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
      <BottomNav />
      {selectedGroup && <NodePickerSheet key={selectedGroup} />}
      {healthOpen && <HealthCheckSheet key={healthOpen ? 'open' : 'closed'} />}
      <Toast />
    </>
  );
}
