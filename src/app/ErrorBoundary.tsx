import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(_error: Error, _info: ErrorInfo) {
    /* 不把响应、地址或凭据写入日志。 */
  }
  render() {
    if (this.state.failed)
      return (
        <main className="mx-auto max-w-[480px] p-6 pt-20">
          <h1 className="mb-3 text-xl font-semibold">页面暂时无法显示</h1>
          <p className="mb-5 text-sm text-muted">
            请重新加载页面；若问题持续，检查 API Base 是否指向正确的控制接口。
          </p>
          <button className="primary-button" onClick={() => location.reload()}>
            重新加载
          </button>
        </main>
      );
    return this.props.children;
  }
}
