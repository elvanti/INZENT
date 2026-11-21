import './csp-init';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@bozone/ui';
import { StepUpProvider } from './features/security/StepUp';
import '@bozone/design-tokens/tokens.css';
import './app/global.css';
import { AppRoutes } from './app/routes';
import { AppProviders } from './app/providers';
import { queryClient } from './app/queryClient';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProviders>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <StepUpProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </StepUpProvider>
        </ToastProvider>
      </QueryClientProvider>
    </AppProviders>
  </StrictMode>,
);
