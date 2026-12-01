import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { hydrateStorage } from './utils/storage';
import { ErrorBoundary } from './app/ErrorBoundary';
import './styles/index.css';
const root = createRoot(document.getElementById('root')!);
async function start() {
  try {
    await hydrateStorage();
    const { App } = await import('./app/App');
    root.render(
      <ErrorBoundary>
        <HashRouter>
          <App />
        </HashRouter>
      </ErrorBoundary>,
    );
  } catch {
    root.render(
      <main role="alert">
        无法读取本地配置。
        <button className="secondary-button" onClick={() => void start()}>
          重新加载
        </button>
      </main>,
    );
  }
}
void start();
