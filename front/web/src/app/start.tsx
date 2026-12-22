/** v1 화면(루트 /). main.tsx 가 v1 빌드에서만 읽는다 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { ToastProvider } from '@inzent/ui';
import { StepUpProvider } from '../features/security';
import '@inzent/design-tokens/tokens.css';
import './global.css';
import { AppRoutes } from './routes';
import { AppProviders } from './providers';
import { PwaUpdatePrompt } from './PwaUpdatePrompt';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProviders>
      <ToastProvider>
        <StepUpProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
          <PwaUpdatePrompt />
        </StepUpProvider>
      </ToastProvider>
    </AppProviders>
  </StrictMode>,
);
