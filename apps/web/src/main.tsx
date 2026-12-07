import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { ConfirmProvider } from './components/ui';
import { I18nProvider } from './lib/i18n';
import { requestPersistentStorage } from './lib/platform';
import { bootstrap } from './lib/services';
import { ToastProvider } from './lib/toast';
import './index.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, networkMode: 'online' } } });

function hideSplash() {
  const el = document.getElementById('splash');
  if (!el) return;
  el.style.opacity = '0';
  setTimeout(() => el.remove(), 260);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <ToastProvider>
          <ConfirmProvider>
            <App />
          </ConfirmProvider>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
);

void requestPersistentStorage();
bootstrap()
  .catch((e) => console.error('bootstrap', e))
  .finally(hideSplash);
