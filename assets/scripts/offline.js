/*
 * Küchenpilot ohne Internet: meldet sw.js an und zeigt einen Hinweis, solange kein Netz da ist.
 * Einbinden vor </body>: <script src="assets/scripts/offline.js?v=1"></script>
 */
(function () {
    'use strict';

    const STAND = 'kpOfflineStand'; // wann zuletzt alle Seiten erneuert wurden (nur dieses Gerät)
    const PAUSE = 3 * 3600 * 1000;

    if ('serviceWorker' in navigator && !/[?&]test=1/.test(location.search)) {
        window.addEventListener('load', async () => {
            try {
                const neu = !navigator.serviceWorker.controller;
                await navigator.serviceWorker.register('sw.js');
                const reg = await navigator.serviceWorker.ready;
                const jetzt = Date.now();
                const zuletzt = Number(localStorage.getItem(STAND)) || 0;
                if (navigator.onLine && jetzt - zuletzt > PAUSE) {
                    localStorage.setItem(STAND, String(jetzt));
                    /* Beim allerersten Mal hat sw.js gerade erst alles geholt. */
                    if (!neu) reg.active.postMessage('auffrischen');
                }
            } catch (e) { console.warn('Küchenpilot ohne Internet nicht verfügbar', e); }
        });
    }

    const hinweis = document.createElement('p');
    hinweis.className = 'kp-offline';
    hinweis.setAttribute('role', 'status');
    hinweis.innerHTML = '<b>📴 Gerade kein Internet.</b> Macht nichts: Du siehst alles wie zuletzt auf diesem Gerät, und deine Änderungen bleiben gespeichert.';

    const style = document.createElement('style');
    style.textContent = `
        .kp-offline {
            position: relative; z-index: 3; box-sizing: border-box; width: min(100%, 922px); margin: 16px auto 0;
            padding: 12px 16px; border: 2px dashed #f5a623; border-radius: 18px; background: #fffdf8; color: #444;
            font-family: Comfortaa, sans-serif; font-size: 0.95rem; line-height: 1.45; text-align: center;
        }`;
    document.head.appendChild(style);

    function zeigen() {
        if (navigator.onLine) { hinweis.remove(); return; }
        const kopf = document.querySelector('.hero-shell');
        if (kopf) kopf.insertAdjacentElement('afterend', hinweis);
        else (document.querySelector('main') || document.body).prepend(hinweis);
    }
    window.addEventListener('online', zeigen);
    window.addEventListener('offline', zeigen);
    zeigen();
})();
