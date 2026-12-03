import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@bozone/design-tokens/tokens.css';
import './app/global.css';
import { App } from './app/App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
