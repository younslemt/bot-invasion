import { App } from './ui/app.ts';
import { initPortal } from './portal.ts';

function boot(): void {
  const root = document.getElementById('root');
  if (!root) throw new Error('#root missing');
  // Block page-level gestures (pull-to-refresh, pinch-zoom) during play.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  initPortal();
  new App(root).boot();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
