import { native, nativeBase } from '../../utils/storage';
import { useHealth } from '../../store/health';
import {
  ArrowRight,
  FlaskConical,
  Info,
  KeyRound,
  LoaderCircle,
  PlugZap,
  Save,
} from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { formatError } from '../../api/errors';
import { ErrorBanner } from '../../components/Feedback';
import { useConsole } from '../../store/console';
import { haptic } from '../../utils/haptics';
export function SettingsPage() {
  const { settings, applySettings, changeMode, mode, busy, loading, notify, setHaptics } =
    useConsole();
  const [draft, setDraft] = useState({ ...settings });
  const [credentialBase, setCredentialBase] = useState(settings.apiBase);
  const [formError, setFormError] = useState<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    try {
      await applySettings(draft, credentialBase);
      const { status, error } = useConsole.getState();
      if (status === 'connected') notify('设置已保存，真实控制接口连接成功');
      else setFormError(error || '未能连接，请检查设置后重试');
    } catch (error) {
      setFormError(formatError(error));
    }
  }
  const disabled = busy || loading;
  return (
    <section aria-label="连接设置">
      <h2 className="mb-1 text-xl font-semibold">连接设置</h2>
      <p className="mb-5 text-xs text-muted">你的设备，你的控制接口。</p>
      <div className="mb-5 rounded-[22px] border border-line bg-card p-4">
        <div className="mb-3 flex items-center gap-2 text-sm">
          <PlugZap size={17} className="text-accent" />
          <span>当前空间</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            disabled={disabled}
            className={`min-h-12 rounded-xl text-xs ${mode === 'mock' ? 'border border-amber/30 bg-amber/10 text-amber' : 'border border-line text-muted'}`}
            onClick={() => {
              setFormError(null);
              void changeMode('mock');
            }}
          >
            <FlaskConical size={14} className="mr-1 inline" />
            演示模式
          </button>
          <button
            disabled={disabled}
            className={`min-h-12 rounded-xl text-xs ${mode === 'real' ? 'border border-accent/30 bg-accent/10 text-accent' : 'border border-line text-muted'}`}
            onClick={() => {
              setFormError(null);
              void applySettings(draft, credentialBase).catch((error: unknown) =>
                setFormError(formatError(error)),
              );
            }}
          >
            真实接口
            <ArrowRight size={14} className="ml-1 inline" />
          </button>
        </div>
      </div>
      {formError && <ErrorBanner message={formError} />}
      <form onSubmit={(event) => void submit(event)} className="space-y-5">
        <div className="flex items-center justify-between gap-3 rounded-[22px] border border-line bg-card p-4">
          <div>
            <p className="text-sm">触觉反馈</p>
            <p className="mt-2 text-xs text-muted">轻短震动 · 当前浏览器支持时生效</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="触觉反馈"
            aria-checked={settings.haptics}
            className="flex min-h-12 min-w-12 shrink-0 items-center"
            onClick={() => {
              const enabled = !settings.haptics;
              setHaptics(enabled);
              setDraft({ ...draft, haptics: enabled });
              if (enabled) haptic('switch', true);
            }}
          >
            <span
              className={`relative h-7 w-12 rounded-full ${settings.haptics ? 'bg-accent' : 'bg-line'}`}
            >
              <span
                className={`absolute left-1 top-1 size-5 rounded-full bg-white transition-transform ${settings.haptics ? 'translate-x-5' : ''}`}
              />
            </span>
          </button>
        </div>
        <div className="space-y-5 rounded-[22px] border border-line bg-card p-4">
          <label className="block">
            <span className="field-label">API Base URL</span>
            <input
              className="input"
              aria-label="API Base URL"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={draft.apiBase}
              onChange={(e) => setDraft({ ...draft, apiBase: e.target.value, secret: '' })}
              placeholder={native() ? nativeBase : '/mihomo'}
              disabled={disabled}
            />
            <span className="mt-2 block break-words text-[11px] leading-relaxed text-muted">
              {native()
                ? '首次使用或从 /mihomo 迁移后，请确认本机控制器地址与 Secret，再保存并测试。HTTPS 需受信任的证书。'
                : `/mihomo 通过开发代理连接 ${__CONTROLLER_TARGET__}；完整 URL 需内核允许浏览器跨域。`}
            </span>
          </label>
          <label className="block">
            <span className="field-label flex items-center gap-1">
              <KeyRound size={13} />
              Secret
            </span>
            <input
              className="input"
              aria-label="Secret"
              type="password"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={draft.secret}
              onChange={(e) => {
                setCredentialBase(draft.apiBase);
                setDraft({ ...draft, secret: e.target.value });
              }}
              placeholder="未启用鉴权则留空"
              disabled={disabled}
            />
            <span className="mt-2 block text-[11px] leading-relaxed text-muted">
              默认仅本次会话有效。
              {native() ? '记住后使用 Android Keystore 加密。' : '记住后保存在此浏览器的本地存储。'}
            </span>
          </label>
          <label className="block">
            <input
              type="checkbox"
              disabled={disabled}
              checked={!!draft.rememberSecret}
              onChange={(e) => setDraft({ ...draft, rememberSecret: e.target.checked })}
            />{' '}
            记住 Secret（本地持久化）
          </label>
          <label className="block">
            <span className="field-label">测速 URL</span>
            <input
              className="input"
              aria-label="测速 URL"
              type="url"
              autoCapitalize="none"
              spellCheck={false}
              value={draft.testUrl}
              onChange={(e) => setDraft({ ...draft, testUrl: e.target.value })}
              disabled={disabled}
            />
            <span className="mt-2 block text-[11px] text-muted">
              用于选点抽屉的全组与单节点测速，内核超时为 5 秒。
            </span>
          </label>
        </div>
        <div className="rounded-[22px] border border-line bg-card p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm">切换时自动清理受影响连接</p>
              <p className="mt-2 text-xs leading-relaxed text-muted">
                仅匹配包含改动组名的连接链路。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.autoClearConnections}
              aria-label="切换时自动清理受影响连接"
              disabled={disabled}
              onClick={() =>
                setDraft({ ...draft, autoClearConnections: !draft.autoClearConnections })
              }
              className="flex min-h-12 min-w-12 shrink-0 items-center"
            >
              <span
                className={`relative h-7 w-12 rounded-full transition-colors ${draft.autoClearConnections ? 'bg-accent' : 'bg-line'}`}
              >
                <span
                  className={`absolute left-1 top-1 size-5 rounded-full bg-white transition-transform ${draft.autoClearConnections ? 'translate-x-5' : 'translate-x-0'}`}
                />
              </span>
            </button>
          </div>
          {!draft.autoClearConnections && (
            <p className="mt-3 text-xs leading-relaxed text-amber">
              关闭后，已有连接可能继续走旧出口。
            </p>
          )}
        </div>
        <div className="flex gap-2 text-[11px] leading-relaxed text-muted">
          <Info size={15} className="mt-0.5 shrink-0" />
          <p>
            测试连接会保存设置，切换到真实空间，并只读检查版本和策略组。演示空间里的操作不会请求真实内核。
          </p>
        </div>
        <button type="submit" disabled={disabled} className="primary-button w-full gap-2">
          {loading ? <LoaderCircle size={17} className="animate-spin" /> : <Save size={17} />}
          保存并测试连接
        </button>
      </form>
      <button
        className="secondary-button mt-4 w-full"
        onClick={() =>
          void useHealth
            .getState()
            .clearExits()
            .then(
              () => notify('出口 IP 缓存已清除'),
              () => notify('缓存清除失败，请重试'),
            )
        }
      >
        清除出口 IP 缓存
      </button>
      <p className="mt-6 text-center text-[10px] text-muted/70">MIHOMO THUMB CONSOLE · v1.0</p>
    </section>
  );
}
