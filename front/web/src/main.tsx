import './csp-init';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { ToastProvider } from '@inzent/ui';
import { StepUpProvider } from './features/security';
import '@inzent/design-tokens/tokens.css';
import './app/global.css';
import { AppRoutes } from './app/routes';
import { AppProviders } from './app/providers';
import { PwaUpdatePrompt } from './app/PwaUpdatePrompt';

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
