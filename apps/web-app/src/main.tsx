import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App, Boot } from './App';
import { useApp } from './store/app';
import { startDriver } from './sim/engine';
import { startScheduler } from './lib/scheduler-runner';

import { useBridge } from './bridge/store';

// One-click pairing: the Bridge / desktop app opens  http://127.0.0.1:<port>/#pair=<code>.
// The fragment never reaches a server or a Referer header; it is removed from the address bar immediately.
const pair = /^#pair=([A-Za-z0-9]{6,32})$/.exec(location.hash)?.[1]?.toUpperCase();
if (pair) history.replaceState(null, '', location.pathname + location.search);
void useApp.getState().load().then(() => {
  if (!pair || !/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return;
  useApp.getState().updateSettings({ bridgeUrl: location.origin, bridgeToken: pair });
  void useBridge.getState().connect();
});
startDriver();
startScheduler();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boot><App /></Boot>
  </StrictMode>,
);
