import { AlertCircle, Info, LoaderCircle, X } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useConsole } from '../store/console';
export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="mb-4 rounded-2xl border border-amber/20 bg-amber/5 p-4 text-sm text-amber"
    >
      <div className="flex gap-2">
        <AlertCircle size={17} className="mt-0.5 shrink-0" />
        <p className="break-words leading-relaxed">{message}</p>
      </div>
      <div className="mt-2 flex gap-3">
        {onRetry && (
          <button
            onClick={onRetry}
            className="min-h-12 px-2 text-xs font-medium underline underline-offset-4"
          >
            刷新重试
          </button>
        )}
        <Link
          className="inline-flex min-h-12 items-center px-2 text-xs underline underline-offset-4"
          to="/settings"
        >
          检查连接设置
        </Link>
      </div>
    </div>
  );
}
export function ActionResult() {
  const { result, sceneResult, busy, blocked, loading, retryCleanup, refresh } = useConsole();
  if (
    sceneResult &&
    (sceneResult.failed ||
      sceneResult.uncertain ||
      sceneResult.cleanupError ||
      sceneResult.cleanup?.failedIds.length ||
      sceneResult.cleanup?.unknown)
  )
    return (
      <div
        role="status"
        className="mb-4 rounded-2xl border border-amber/20 bg-amber/5 px-4 py-3 text-sm text-amber"
      >
        <p className="leading-relaxed">{sceneResult.message}</p>
        {(sceneResult.cleanupError || !!sceneResult.cleanup?.failedIds.length) && (
          <button
            disabled={busy || blocked || loading}
            className="min-h-12 mr-3 text-xs underline"
            onClick={() => void retryCleanup()}
          >
            重试场景连接清理
          </button>
        )}
        <button
          disabled={busy}
          className="min-h-12 text-xs underline"
          onClick={() => void refresh()}
        >
          刷新核验当前选择
        </button>
      </div>
    );
  if (!result || result.status === 'success') return null;
  const retry = result.cleanupPending || !!result.cleanup?.failedIds.length;
  return (
    <div
      role="status"
      className="mb-4 rounded-2xl border border-amber/20 bg-amber/5 px-4 py-3 text-sm text-amber"
    >
      <p className="break-words leading-relaxed">{result.message}</p>
      {result.cleanupPending && (
        <p className="mt-1 text-xs text-muted">重试会处理该策略组当前的活跃连接。</p>
      )}
      <div className="flex flex-wrap gap-3">
        {retry && (
          <button
            disabled={busy || blocked || loading}
            onClick={() => void retryCleanup()}
            className="min-h-12 text-xs underline underline-offset-4"
          >
            重试连接清理
          </button>
        )}
        <button
          disabled={busy}
          onClick={() => void refresh()}
          className="min-h-12 text-xs underline underline-offset-4"
        >
          刷新核验选择
        </button>
      </div>
    </div>
  );
}
export function Toast() {
  const toast = useConsole((s) => s.toast);
  const clearToast = useConsole((s) => s.clearToast);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => clearToast(toast.id), 3800);
      return () => clearTimeout(timer);
    }
  }, [toast, clearToast]);
  if (!toast) return null;
  return (
    <div className="toast-wrap" role="status" aria-live="polite">
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-elevated px-4 py-2 shadow-xl">
        <Info size={16} className="shrink-0 text-accent" />
        <p className="min-w-0 flex-1 break-words text-xs leading-relaxed">{toast.text}</p>
        <button
          aria-label="关闭提示"
          className="icon-button shrink-0"
          onClick={() => clearToast(toast.id)}
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
export function Loading({ label = '正在读取控制接口…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-muted">
      <LoaderCircle className="animate-spin" size={17} />
      {label}
    </div>
  );
}
