/*
 * Küchenpilot ohne Internet.
 *
 * Legt alle Seiten samt Skripten, Schriften und Bildern auf dem Gerät ab. Die eigenen Daten
 * (Einkaufsliste, Vorrat …) liegen ohnehin im Browser und werden hier nicht angefasst.
 *
 * - Seiten kommen zuerst aus dem Internet, damit neue Versionen sofort da sind. Ohne Netz
 *   oder bei sehr langsamem Netz (WARTEZEIT) kommt die abgelegte Seite.
 * - Skripte mit ?v=…, Bilder und Schriften kommen sofort vom Gerät und werden nebenbei erneuert.
 * - Welche Dateien gebraucht werden, liest allesHolen() aus den Seiten selbst. Neue Dateien und
 *   neue ?v=-Nummern müssen hier also nicht eingetragen werden, nur neue Seiten in SEITEN.
 */
'use strict';

const PREFIX = 'kuechenpilot-offline-'; // unter derselben Adresse liegen auch andere Apps
const LAGER = PREFIX + 'v1';
const WARTEZEIT = 3000;
let langsamBis = 0; // war das Netz gerade zu langsam, warten die nächsten Dateien kaum noch
const SEITEN = [
    'index.html', 'heute.html', 'wochenkorb.html', 'rezepte.html', 'rezept-bearbeiten.html', 'einkauf.html',
    'vorrat.html', 'grundvorrat.html', 'wo-steht-was.html', 'kaloriengrab.html', 'kroetenwanderung.html', 'personen.html', 'mehr.html', 'anleitung.html'
];
const FIREBASE = 'https://www.gstatic.com/firebasejs/';

const voll = pfad => new URL(pfad, self.registration.scope).href;

/* Seiten werden ohne ?… abgelegt; die Adresse ohne Dateiname ist die Startseite. */
function seitenSchluessel(url) {
    const u = new URL(url);
    return u.origin + (u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname);
}

/* ---------- Alles auf das Gerät holen ---------- */

async function allesHolen() {
    const lager = await caches.open(LAGER);
    const seiten = await Promise.all(SEITEN.map(async s => {
        const antwort = await fetch(voll(s), { cache: 'no-cache' });
        if (!antwort.ok) throw new Error('Seite fehlt: ' + s);
        return { url: voll(s), antwort, text: await antwort.clone().text() };
    }));

    const dateien = new Set([voll('manifest.webmanifest')]);
    const suchen = (text, basis, muster) => {
        for (const t of text.matchAll(muster)) dateien.add(new URL(t[1], basis).href);
    };
    seiten.forEach(s => {
        suchen(s.text, s.url, /["'(]((?:assets|data|fonts)\/[^"'()\s$]+\.(?:js|css|png|jpg|webp|svg|ttf|woff2)(?:\?v=\d+)?)["')]/g);
    });

    const holen = async url => {
        const u = new URL(url);
        /* Bilder, Schriften und Dateien mit ?v=… nur laden, wenn sie noch fehlen. */
        const fest = u.search || !/\.(js|css|webmanifest)$/.test(u.pathname);
        const da = fest && await lager.match(url);
        if (da) return da.clone();
        const antwort = await fetch(url, { cache: 'no-cache' });
        if (antwort.ok) await lager.put(url, antwort.clone());
        return antwort;
    };
    const geholt = await Promise.all([...dateien].map(async url => {
        const antwort = await holen(url);
        return { url, text: antwort.ok && /\.(css|js)(\?|$)/.test(url) ? await antwort.text() : '' };
    }));
    /* Schriften aus den Stilen und die Symbole des Menüs. */
    const vorher = new Set(dateien);
    geholt.forEach(d => {
        if (/\.css/.test(d.url)) suchen(d.text, d.url, /url\(["']?([^"')]+\.(?:ttf|woff2|png|svg))["']?\)/g);
        if (/\/menue\.js/.test(d.url)) suchen(d.text, voll('assets/icons/'), /icon: '([^']+)'/g);
    });
    await Promise.all([...dateien].filter(u => !vorher.has(u)).map(holen));

    /* Erst jetzt die Seiten, damit nie eine neue Seite ohne ihre Skripte daliegt. */
    await Promise.all(seiten.map(s => lager.put(s.url, s.antwort)));

    /* Alte ?v=-Stände wegräumen. */
    const pfade = new Set([...dateien].map(u => new URL(u).pathname));
    for (const anfrage of await lager.keys()) {
        if (pfade.has(new URL(anfrage.url).pathname) && !dateien.has(anfrage.url)) await lager.delete(anfrage);
    }
}

self.addEventListener('install', e => {
    self.skipWaiting();
    e.waitUntil(allesHolen());
});

self.addEventListener('activate', e => {
    e.waitUntil((async () => {
        for (const name of await caches.keys()) {
            if (name.startsWith(PREFIX) && name !== LAGER) await caches.delete(name);
        }
        await self.clients.claim();
    })());
});

/* offline.js bittet ab und zu darum, auch die nicht besuchten Seiten zu erneuern. */
self.addEventListener('message', e => {
    if (e.data === 'auffrischen') e.waitUntil(allesHolen().catch(() => { /* später wieder */ }));
});

/* ---------- Anfragen beantworten ---------- */

/* Zuerst Internet; klappt das nicht oder dauert es zu lange, die abgelegte Fassung. */
async function netzZuerst(e, schluessel) {
    const lager = await caches.open(LAGER);
    let fertig = false;
    const netz = fetch(e.request).then(async antwort => {
        fertig = true;
        if (antwort.ok) await lager.put(schluessel, antwort.clone());
        return antwort;
    });
    e.waitUntil(netz.catch(() => { fertig = true; }));
    const abgelegt = await lager.match(schluessel);
    if (!abgelegt) return netz;
    return Promise.race([
        netz.then(a => (a.status >= 500 ? abgelegt : a), () => abgelegt),
        new Promise(ok => setTimeout(() => {
            if (!fertig) langsamBis = Date.now() + 30000;
            ok(abgelegt);
        }, Date.now() < langsamBis ? 200 : WARTEZEIT))
    ]);
}

/* Sofort vom Gerät, nebenbei erneuern. */
async function geraetZuerst(e) {
    const lager = await caches.open(LAGER);
    const abgelegt = await lager.match(e.request.url);
    const netz = fetch(e.request).then(async antwort => {
        if (antwort.status === 200) await lager.put(e.request.url, antwort.clone());
        return antwort;
    });
    if (abgelegt) {
        e.waitUntil(netz.catch(() => { /* kein Netz */ }));
        return abgelegt;
    }
    try {
        return await netz;
    } catch (fehler) {
        const andere = await lager.match(e.request.url, { ignoreSearch: true });
        if (andere) return andere;
        throw fehler;
    }
}

/* Firebase hat feste Versionsnummern in der Adresse und ändert sich nie. */
async function firebaseDatei(e) {
    const lager = await caches.open(LAGER);
    const abgelegt = await lager.match(e.request.url);
    if (abgelegt) return abgelegt;
    let antwort;
    try {
        antwort = await fetch(e.request.url, { mode: 'cors', credentials: 'omit' });
    } catch (fehler) {
        return fetch(e.request);
    }
    if (antwort.ok) e.waitUntil(lager.put(e.request.url, antwort.clone()));
    return antwort;
}

self.addEventListener('fetch', e => {
    if (e.request.method !== 'GET') return;
    const url = e.request.url;
    if (url.startsWith(FIREBASE)) { e.respondWith(firebaseDatei(e)); return; }
    if (!url.startsWith(self.registration.scope)) return;
    const u = new URL(url);
    /* Die Texterkennung für Fotos ist über 10 MB groß und bleibt draußen. */
    if (u.pathname.includes('/vendor/tesseract/')) return;
    if (e.request.mode === 'navigate') { e.respondWith(netzZuerst(e, seitenSchluessel(url))); return; }
    if (/\.(js|css|webmanifest)$/.test(u.pathname) && !u.search) { e.respondWith(netzZuerst(e, url)); return; }
    e.respondWith(geraetZuerst(e));
});
