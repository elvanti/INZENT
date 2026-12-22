/** v2 화면(/uiv2/, vite --mode uiv2). main.tsx 가 v2 빌드에서만 읽는다. 화면·부품·토큰은 이 폴더 것만 쓴다 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Provider } from 'react-redux';
import { store } from '../state/store';
import './tokens.css';
import { V2Routes } from './routes';
import { registerServiceWorker } from './sw';

registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Provider store={store}>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <V2Routes />
      </BrowserRouter>
    </Provider>
  </StrictMode>,
);
