import { useEffect, useState } from 'react';

export function OfflineStatus() {
  const [online, setOnline] = useState(true);
  const [status, setStatus] = useState('Preparing offline access…');

  useEffect(() => {
    let live = true;
    const network = () => setOnline(navigator.onLine);
    network();
    window.addEventListener('online', network);
    window.addEventListener('offline', network);

    function check() {
      const worker = navigator.serviceWorker.controller;
      if (!worker) return;
      const channel = new MessageChannel();
      const timer = window.setTimeout(() => {
        channel.port1.close();
        if (live) setStatus('Offline cache could not be checked. Reopen while online.');
      }, 5000);
      channel.port1.onmessage = (event) => {
        clearTimeout(timer);
        channel.port1.close();
        if (live) {
          setStatus(
            event.data.ready
              ? 'App ready offline • saved decks, games, and cached card art stay on this device'
              : 'Offline cache incomplete. Reopen while online to finish caching.',
          );
        }
      };
      worker.postMessage({ type: 'OFFLINE_STATUS' }, [channel.port2]);
    }

    if (location.hostname === 'appassets.androidplatform.net') {
      setStatus('Installed app ready offline • import new decks while online');
    } else if (!('serviceWorker' in navigator) || !window.isSecureContext) {
      setStatus('Offline installation requires a supported browser and HTTPS.');
    } else if (import.meta.env.DEV) {
      setStatus('Offline installation is available in the published build.');
    } else {
      navigator.serviceWorker.addEventListener('controllerchange', check);
      void navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => {
          check();
          const watch = (worker: ServiceWorker | null) =>
            worker?.addEventListener('statechange', () => {
              if (live && worker.state === 'redundant')
                setStatus('Offline setup failed. Reconnect and reopen to retry.');
              if (live && worker.state === 'installed' && reg.waiting)
                setStatus('Update ready. Close all app tabs and reopen to install.');
            });
          watch(reg.installing);
          reg.addEventListener('updatefound', () => watch(reg.installing));
          if (reg.waiting && live) setStatus('Update ready. Close all app tabs and reopen to install.');
        })
        .catch(() => {
          if (live) setStatus('Offline setup unavailable. Open this app online once to prepare it.');
        });
    }

    return () => {
      live = false;
      window.removeEventListener('online', network);
      window.removeEventListener('offline', network);
      if ('serviceWorker' in navigator) navigator.serviceWorker.removeEventListener('controllerchange', check);
    };
  }, []);

  return (
    <div className="mx-auto w-full max-w-lg px-4 py-2 text-sm text-mute lg:max-w-5xl" role="status" aria-live="polite">
      <p>
        {online ? 'Online' : 'Offline'} · {status}
      </p>
      {!online && (
        <p className="mt-1 text-xs">
          Use saved decks. New imports need internet; uncached artwork falls back to card names and rules text.
        </p>
      )}
    </div>
  );
}