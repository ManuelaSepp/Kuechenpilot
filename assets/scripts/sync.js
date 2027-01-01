/*
 * Abgleich zwischen Geräten (Handy, PC, …) über Firebase.
 *
 * Einbinden im <head> jeder Seite, VOR allen anderen Skripten:
 *   <script src="assets/scripts/sync.js?v=1"></script>
 *
 * So funktioniert es:
 * - Alle Daten der App liegen wie bisher im Browser (localStorage, Schlüssel "kuechenpilot…").
 * - Nach der Anmeldung mit Google gehört das Gerät zu einem "Haushalt". Jeder Haushalt hat
 *   in Firestore ein Dokument haushalte/{id} mit dem Feld "daten" (Schlüssel → Text).
 * - Jede Änderung im Browser wird kurz danach in den Haushalt geschrieben, und Änderungen
 *   von anderen Geräten kommen automatisch zurück.
 * - Ohne FIREBASE_CONFIG (unten) oder ohne Anmeldung läuft die App genau wie bisher.
 * - Im Testmodus (?test=1) ist der Abgleich aus, damit Tests nichts in die Cloud schreiben.
 */
(function () {
    'use strict';

    /* Öffentliche Web-Konfiguration aus der Firebase-Konsole (kein Geheimnis). null = Abgleich aus. */
    const FIREBASE_CONFIG = {
        apiKey: 'AIzaSyCnMzYytQZ9odrv_PeyLFJmCotHsp-FEo8',
        authDomain: 'kuechenpilot-aeb62.firebaseapp.com',
        projectId: 'kuechenpilot-aeb62',
        storageBucket: 'kuechenpilot-aeb62.firebasestorage.app',
        messagingSenderId: '1096173161571',
        appId: '1:1096173161571:web:253a2c295203f07d9e3c56'
    };

    const SDK_VERSION = '10.12.2';
    const PREFIX = 'kuechenpilot';
    const META = 'kpSync.'; // eigene Merkzettel des Abgleichs, werden selbst nicht abgeglichen
    const M_HAUSHALT = META + 'haushalt';
    const M_OFFEN = META + 'offen';
    const M_KARTE_WEG = META + 'karteWeg';
    const M_SCROLL = META + 'scroll';
    const M_ZULETZT = META + 'zuletzt';
    const M_CODE = META + 'code';
    const M_BASIS = META + 'einkaufBasis'; // Einkaufsliste, wie sie vor den ungesendeten Änderungen war
    const EINKAUF = 'kuechenpilotEinkauf';

    const ls = window.localStorage;
    const origSet = Storage.prototype.setItem;
    const origRemove = Storage.prototype.removeItem;

    const testModus = /[?&]test=1/.test(location.search);
    const config = window.KP_FIREBASE_CONFIG_TEST || FIREBASE_CONFIG;
    const aktiv = !!config && !testModus;

    const KP = window.KPSync = {
        aktiv: aktiv,
        angemeldet: false,
        oeffnen: function () {} // wird unten ersetzt
    };
    if (!aktiv) return;

    /* ---------- kleine Helfer ---------- */

    function lesen(k) { try { return ls.getItem(k); } catch (e) { return null; } }
    function schreibenRoh(k, v) { try { origSet.call(ls, k, v); } catch (e) { /* voll o. ä. */ } }
    function loeschenRoh(k) { try { origRemove.call(ls, k); } catch (e) { /* egal */ } }

    function appSchluessel() {
        try { return Object.keys(ls).filter(k => k.startsWith(PREFIX)).sort(); } catch (e) { return []; }
    }
    function lokaleDaten() {
        const d = {};
        appSchluessel().forEach(k => { d[k] = lesen(k); });
        return d;
    }
    function gleich(a, b) {
        const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
        if (ka.length !== kb.length) return false;
        return ka.every((k, i) => k === kb[i] && a[k] === b[k]);
    }
    function offeneLesen() {
        try { return new Set(JSON.parse(lesen(M_OFFEN) || '[]')); } catch (e) { return new Set(); }
    }
    function offeneSpeichern(set) { schreibenRoh(M_OFFEN, JSON.stringify([...set])); }
    function esc(t) {
        return String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    /* ---------- 1. Jede Änderung im Browser merken (sofort, noch vor Firebase) ---------- */

    const offen = offeneLesen();
    let senden = null; // wird gesetzt, sobald Firebase bereit ist

    function geaendert(k, vorher) {
        if (!k || !String(k).startsWith(PREFIX)) return;
        if (String(k) === EINKAUF && !offen.has(EINKAUF)) schreibenRoh(M_BASIS, vorher || '{}');
        offen.add(String(k));
        offeneSpeichern(offen);
        if (senden) senden();
    }
    Storage.prototype.setItem = function (k, v) {
        const vorher = this === ls && String(k) === EINKAUF ? lesen(k) : null;
        origSet.call(this, k, v);
        if (this === ls) geaendert(k, vorher);
    };
    Storage.prototype.removeItem = function (k) {
        const vorher = this === ls && String(k) === EINKAUF ? lesen(k) : null;
        origRemove.call(this, k);
        if (this === ls) geaendert(k, vorher);
    };

    /* ---------- Einkaufsliste zusammenführen ---------- */
    /* Eine hakt im Laden ohne Internet ab, der andere schreibt daheim etwas dazu: Beides soll bleiben.
       basis = gemeinsamer Stand davor, meins = dieses Gerät, deren = Wolke. */

    const alsObjekt = x => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
    const alsListe = x => (Array.isArray(x) ? x : []);
    const selbe = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    /* Wer etwas geändert hat, gewinnt; haben es beide, gewinnt dieses Gerät. */
    function objekteZusammen(basis, meins, deren, beide) {
        const erg = {};
        new Set([...Object.keys(deren), ...Object.keys(meins)]).forEach(k => {
            let v;
            if (selbe(meins[k], basis[k])) v = deren[k];
            else if (selbe(deren[k], basis[k])) v = meins[k];
            else if (beide && meins[k] !== undefined && deren[k] !== undefined) v = beide(alsObjekt(basis[k]), alsObjekt(meins[k]), alsObjekt(deren[k]));
            else v = meins[k] !== undefined ? meins[k] : deren[k];
            if (v !== undefined) erg[k] = v;
        });
        return erg;
    }

    const HAKEN = ['gekauft', 'habeIch', 'dochKaufen', 'eingeraeumt'];
    /* Haken eigener Einträge heißen "eigen:<Platz>:<Name>". Weil sich die Plätze beim Zusammenführen
       verschieben, bekommen Einträge hier so lange eine Kennung aus ihrem Namen. */
    function wocheZerlegen(w) {
        const anzahl = {}, eintraege = {};
        const kennungen = alsListe(w.eigene).map(e => {
            const name = String(typeof e === 'string' ? e : (e && e.text) || '').trim().toLowerCase();
            anzahl[name] = (anzahl[name] || 0) + 1;
            const id = name + '#' + anzahl[name];
            eintraege[id] = e;
            return id;
        });
        const haken = {};
        HAKEN.forEach(h => {
            haken[h] = {};
            alsListe(w[h]).forEach(k => {
                const m = /^eigen:(\d+):(.*)$/.exec(k);
                if (!m) haken[h][k] = true;
                else if (kennungen[m[1]]) haken[h]['eigen|' + kennungen[m[1]] + '|' + m[2]] = true;
            });
        });
        return { eintraege, haken };
    }
    function wochenZusammen(basis, meins, deren) {
        const b = wocheZerlegen(basis), m = wocheZerlegen(meins), d = wocheZerlegen(deren);
        const erg = objekteZusammen(basis, meins, deren);
        const eintraege = objekteZusammen(b.eintraege, m.eintraege, d.eintraege);
        const reihenfolge = Object.keys(eintraege);
        erg.eigene = reihenfolge.map(id => eintraege[id]);
        HAKEN.forEach(h => {
            erg[h] = [];
            Object.keys(objekteZusammen(b.haken[h], m.haken[h], d.haken[h])).forEach(k => {
                const t = /^eigen\|(.*#\d+)\|(.*)$/.exec(k);
                if (!t) { erg[h].push(k); return; }
                const platz = reihenfolge.indexOf(t[1]);
                if (platz >= 0) erg[h].push(`eigen:${platz}:${t[2]}`);
            });
        });
        erg.angepasst = objekteZusammen(alsObjekt(basis.angepasst), alsObjekt(meins.angepasst), alsObjekt(deren.angepasst));
        return erg;
    }
    function einkaufZusammen(basis, meins, deren) {
        if (meins === null || deren === undefined || deren === basis || deren === meins) return meins;
        try {
            const lies = t => alsObjekt(JSON.parse(t || '{}'));
            return JSON.stringify(objekteZusammen(lies(basis), lies(meins), lies(deren), wochenZusammen));
        } catch (e) { return meins; }
    }
    KP.einkaufZusammen = einkaufZusammen;

    /* Scroll-Position nach automatischem Neuladen wiederherstellen. */
    try {
        const s = sessionStorage.getItem(M_SCROLL);
        if (s) {
            sessionStorage.removeItem(M_SCROLL);
            window.addEventListener('load', () => setTimeout(() => window.scrollTo(0, Number(s) || 0), 50));
        }
    } catch (e) { /* egal */ }

    /* ---------- 2. Aussehen ---------- */

    const CSS = `
        .kp-cloud-button {
            position: fixed; top: 14px; right: 134px; z-index: 1000;
            width: 52px; height: 52px; display: inline-flex; align-items: center; justify-content: center;
            padding: 0; border: 2px solid #f5a623; border-radius: 16px; background: #fffdf8;
            box-shadow: 0 10px 22px rgba(166, 112, 34, 0.18); color: #df8f12; cursor: pointer;
        }
        .kp-cloud-button svg { width: 26px; height: 26px; }
        .kp-cloud-button.kp-menu-in-hero { position: absolute; top: 12px; right: 120px; width: 46px; height: 46px; }
        .kp-cloud-button.kp-cloud-neben-allein { right: 66px; }
        .kp-cloud-button:hover { background: #fff1d6; }
        .kp-cloud-button:focus-visible { outline: 3px solid rgba(245, 166, 35, 0.45); outline-offset: 2px; }
        .kp-cloud-button i {
            position: absolute; right: -5px; bottom: -5px; width: 20px; height: 20px; border-radius: 50%;
            display: none; place-items: center; font-style: normal; font-size: 12px; font-weight: 700;
            color: #fff; background: #3a9d5d; border: 2px solid #fffdf8; font-family: Arial, sans-serif;
        }
        .kp-cloud-button.kp-ok i { display: grid; }
        .kp-cloud-button.kp-wartet i { display: grid; background: #f5a623; }
        .kp-cloud-button.kp-fehler i { display: grid; background: #c8553d; }

        .kp-sync-card {
            position: relative; z-index: 3; width: min(100%, 922px); margin-top: 22px;
            padding: 22px 22px 18px; background: #fffdf8; border: 2px solid rgba(245, 166, 35, 0.42);
            border-radius: 28px; box-shadow: 0 16px 36px rgba(166, 112, 34, 0.16); text-align: center;
        }
        .kp-sync-card h2 { margin: 0 0 8px; font-size: 1.5rem; font-weight: 600; font-family: "Architects Daughter", sans-serif; }
        .kp-sync-card p { margin: 0 auto 16px; max-width: 520px; font-family: Comfortaa, sans-serif; font-size: 1rem; line-height: 1.45; color: #555; }
        .kp-sync-later { display: block; margin: 12px auto 0; border: 0; background: none; color: #777; text-decoration: underline; font-family: Comfortaa, sans-serif; font-size: 0.9rem; cursor: pointer; }

        .kp-g-btn {
            display: inline-flex; align-items: center; justify-content: center; gap: 12px; min-height: 56px;
            padding: 10px 22px; border: 2px solid #f5a623; border-radius: 18px; background: #fff; color: #df8f12;
            font-family: "Architects Daughter", sans-serif; font-size: 1.25rem; font-weight: 600; cursor: pointer;
            box-shadow: 0 10px 22px rgba(166, 112, 34, 0.12);
        }
        .kp-g-btn:hover, .kp-g-btn:focus-visible { background: #fff1d6; outline: none; }
        .kp-g-btn b {
            display: inline-grid; place-items: center; width: 30px; height: 30px; border-radius: 50%;
            background: #fff; border: 1px solid #ddd; font-family: Arial, sans-serif; font-weight: 700; color: #4285F4;
        }

        .kp-mail-btn {
            display: block; margin: 12px auto 0; padding: 8px 16px; border: 0; background: none; color: #df8f12;
            font-family: "Architects Daughter", sans-serif; font-size: 1.15rem; font-weight: 600; cursor: pointer;
            text-decoration: underline; text-underline-offset: 4px;
        }
        .kp-feld { display: block; margin: 0 0 12px; text-align: left; font-family: Comfortaa, sans-serif; font-size: 0.9rem; color: #555; }
        .kp-feld input {
            display: block; width: 100%; margin-top: 4px; padding: 12px 14px; border: 2px solid rgba(245, 166, 35, 0.6);
            border-radius: 14px; font-family: Comfortaa, sans-serif; font-size: 1rem; color: #333; background: #fff;
        }
        .kp-feld input:focus { outline: 3px solid rgba(245, 166, 35, 0.35); border-color: #f5a623; }
        .kp-sync-layer {
            position: fixed; inset: 0; z-index: 2000; background: rgba(51, 36, 10, 0.45);
            display: flex; align-items: center; justify-content: center; padding: 16px; overflow-y: auto;
        }
        .kp-sync-sheet {
            width: 100%; max-width: 440px; margin: auto; padding: 24px 20px 20px; background: #fffdf8;
            border: 2px solid #f5a623; border-radius: 26px; text-align: center; color: #333;
            box-shadow: 0 20px 40px rgba(60, 40, 10, 0.25);
        }
        .kp-sync-sheet h2 { margin: 0 0 10px; font-size: 1.55rem; font-weight: 600; font-family: "Architects Daughter", sans-serif; }
        .kp-sync-sheet p { margin: 0 0 14px; font-family: Comfortaa, sans-serif; font-size: 1rem; line-height: 1.45; color: #444; }
        .kp-sync-sheet .kp-klein { font-size: 0.9rem; color: #777; }
        .kp-sync-sheet .kp-fehltext { color: #b0432c; }
        .kp-opt {
            display: block; width: 100%; margin: 10px 0; padding: 14px 14px; border: 2px solid #f5a623; border-radius: 18px;
            background: #fff; color: #333; font-family: "Architects Daughter", sans-serif; font-size: 1.2rem; text-align: left; cursor: pointer;
        }
        .kp-opt small { display: block; margin-top: 4px; font-family: Comfortaa, sans-serif; font-size: 0.85rem; color: #666; }
        .kp-opt.kp-haupt { background: #f5a623; color: #fff; }
        .kp-opt.kp-haupt small { color: #fff; }
        .kp-opt.kp-mitte { text-align: center; }
        .kp-opt:hover, .kp-opt:focus-visible { outline: 3px solid rgba(245, 166, 35, 0.35); outline-offset: 2px; }
        .kp-link { border: 0; background: none; color: #777; text-decoration: underline; font-family: Comfortaa, sans-serif; font-size: 0.92rem; cursor: pointer; padding: 6px; }
        .kp-code {
            display: inline-block; margin: 4px 0 12px; padding: 10px 18px; border: 2px dashed #f5a623; border-radius: 16px;
            background: #fff; font-family: "Courier New", monospace; font-size: 2rem; font-weight: 700; letter-spacing: 0.18em; color: #333;
        }
        .kp-code-input {
            width: 100%; padding: 12px 14px; margin: 0 0 6px; border: 2px solid rgba(245, 166, 35, 0.6); border-radius: 14px;
            font-family: "Courier New", monospace; font-size: 1.5rem; letter-spacing: 0.15em; text-align: center; text-transform: uppercase;
        }
        .kp-sync-banner {
            position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 1500;
            width: min(calc(100% - 32px), 440px); display: flex; align-items: center; gap: 12px; padding: 12px 14px;
            background: #fffdf8; border: 2px solid #f5a623; border-radius: 18px; box-shadow: 0 12px 26px rgba(60, 40, 10, 0.22);
            font-family: Comfortaa, sans-serif; font-size: 0.95rem; color: #333;
        }
        .kp-sync-banner button {
            flex: none; padding: 8px 14px; border: 2px solid #f5a623; border-radius: 14px; background: #f5a623; color: #fff;
            font-family: "Architects Daughter", sans-serif; font-size: 1.05rem; cursor: pointer;
        }
        @media (max-width: 760px) {
            .kp-sync-card { padding: 20px 16px 16px; border-radius: 26px; }
            .kp-g-btn { width: 100%; max-width: 340px; }
        }
    `;

    const WOLKE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.1 4.5 4.5 0 0 0 7 18z"/></svg>';

    let wolke = null, karte = null;
    let zustand = 'aus'; // aus | wartet | ok | fehler

    function zustandZeigen(z) {
        zustand = z;
        try { document.dispatchEvent(new CustomEvent('kp-sync-zustand', { detail: z })); } catch (e) { /* egal */ }
        if (!wolke) return;
        wolke.classList.remove('kp-ok', 'kp-wartet', 'kp-fehler');
        const i = wolke.querySelector('i');
        if (z === 'ok') { wolke.classList.add('kp-ok'); i.textContent = '✓'; }
        if (z === 'wartet') { wolke.classList.add('kp-wartet'); i.textContent = '…'; }
        if (z === 'fehler') { wolke.classList.add('kp-fehler'); i.textContent = '!'; }
        const titel = z === 'ok' ? 'Abgeglichen' : z === 'wartet' ? 'Wird abgeglichen …' : z === 'fehler' ? 'Abgleich gerade nicht möglich' : 'Handy und PC abgleichen';
        wolke.title = titel;
        wolke.setAttribute('aria-label', titel);
        if (karte) karte.hidden = !!KP.angemeldet || lesen(M_KARTE_WEG) === '1';
    }

    function oberflaecheBauen() {
        const style = document.createElement('style');
        style.textContent = CSS;
        document.head.appendChild(style);

        wolke = document.createElement('button');
        wolke.type = 'button';
        wolke.className = 'kp-cloud-button';
        wolke.innerHTML = WOLKE + '<i></i>';
        wolke.addEventListener('click', () => KP.oeffnen());

        /* Neben dem ↻-Knopf, den menue.js in die Kopfkachel setzt. */
        const reload = document.querySelector('.kp-reload-button');
        if (reload && reload.parentElement) {
            if (reload.classList.contains('kp-menu-in-hero')) wolke.classList.add('kp-menu-in-hero');
            if (reload.classList.contains('kp-reload-allein')) wolke.classList.add('kp-cloud-neben-allein');
            reload.parentElement.insertBefore(wolke, reload);
        } else {
            document.body.appendChild(wolke);
        }

        /* Startseite: Einladung zum Anmelden unter der Begrüßung. */
        const seite = location.pathname.split('/').pop() || 'index.html';
        const hero = document.querySelector('.start-page .hero-shell');
        if (seite === 'index.html' && hero) {
            karte = document.createElement('section');
            karte.className = 'kp-sync-card';
            karte.hidden = true;
            karte.innerHTML = `
                <h2>☁️ Handy und PC gleich halten</h2>
                <p>Melde dich einmal an – dann siehst du auf Handy und PC dieselben Personen, Vorräte, Wochenkorb und Einkaufsliste.</p>
                <button type="button" class="kp-g-btn"><b>G</b>Mit Google anmelden</button>
                <button type="button" class="kp-mail-btn">✉️ Mit E-Mail anmelden</button>
                <button type="button" class="kp-sync-later">Nicht jetzt</button>`;
            karte.querySelector('.kp-g-btn').addEventListener('click', () => anmelden());
            karte.querySelector('.kp-mail-btn').addEventListener('click', () => mailFenster('an'));
            karte.querySelector('.kp-sync-later').addEventListener('click', () => { schreibenRoh(M_KARTE_WEG, '1'); karte.hidden = true; });
            hero.insertAdjacentElement('afterend', karte);
        }

        /* Mehr-Seite: Platz für den Abgleich (Knopf öffnet das Fenster). */
        const platz = document.getElementById('kpSyncPlatz');
        if (platz) platz.hidden = false;
        document.querySelectorAll('.kp-nur-sync').forEach(el => { el.hidden = false; });
        document.querySelectorAll('[data-kp-sync-oeffnen]').forEach(b => b.addEventListener('click', () => KP.oeffnen()));

        zustandZeigen(zustand);
    }

    /* ---------- 3. Fenster ---------- */

    let schicht = null;
    function fenster(html, nichtSchliessbar) {
        fensterZu();
        schicht = document.createElement('div');
        schicht.className = 'kp-sync-layer';
        schicht.innerHTML = `<div class="kp-sync-sheet" role="dialog" aria-modal="true">${html}</div>`;
        if (!nichtSchliessbar) {
            schicht.addEventListener('click', e => { if (e.target === schicht) fensterZu(); });
        }
        document.body.appendChild(schicht);
        const erst = schicht.querySelector('button, input');
        if (erst) erst.focus();
        return schicht;
    }
    function fensterZu() { if (schicht) { schicht.remove(); schicht = null; } }
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && schicht && !schicht.dataset.fest) fensterZu(); });

    function zeitText(ms) {
        if (!ms) return 'noch nicht';
        const s = Math.round((Date.now() - ms) / 1000);
        if (s < 60) return 'gerade eben';
        if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
        const d = new Date(ms);
        return d.toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' Uhr';
    }

    KP.oeffnen = function () {
        if (!fb && zustand === 'fehler') {
            fenster(`<h2>☁️ Gerade offline</h2><p>Deine Änderungen bleiben auf diesem Gerät gespeichert. Sobald wieder Internet da ist, geht der Abgleich von allein weiter.</p><button type="button" class="kp-opt kp-mitte" data-zu>OK</button>`);
            schicht.querySelector('[data-zu]').onclick = fensterZu;
            return;
        }
        if (!fb) {
            fenster(`<h2>☁️ Einen Moment …</h2><p>Die Verbindung wird gerade aufgebaut.</p><button type="button" class="kp-opt kp-mitte" data-zu>OK</button>`);
            schicht.querySelector('[data-zu]').onclick = fensterZu;
            return;
        }
        if (!KP.angemeldet) {
            fenster(`
                <h2>☁️ Handy und PC gleich halten</h2>
                <p>${codeNachAnmeldung ? 'Melde dich jetzt an, danach trittst du dem Haushalt bei.' : 'Melde dich auf jedem Gerät mit <b>demselben</b> Konto an. Dann siehst du überall dieselben Daten.'}</p>
                <button type="button" class="kp-g-btn" data-an><b>G</b>Mit Google anmelden</button>
                <button type="button" class="kp-mail-btn" data-mail>✉️ Mit E-Mail anmelden</button>
                ${codeNachAnmeldung ? '' : `<p class="kp-klein" style="margin-top:16px">Jemand hat dich eingeladen?</p>
                <button type="button" class="kp-link" data-code>Einladungscode eingeben</button>`}
                <p class="kp-fehltext" data-fehler hidden></p>`);
            schicht.querySelector('[data-an]').onclick = () => anmelden();
            schicht.querySelector('[data-mail]').onclick = () => mailFenster('an');
            const c = schicht.querySelector('[data-code]');
            if (c) c.onclick = () => codeEingeben();
            return;
        }
        const name = (nutzer && (nutzer.displayName || nutzer.email)) || 'dir';
        const mitglieder = (haushaltDaten && haushaltDaten.mitglieder || []).length;
        fenster(`
            <h2>☁️ ${zustand === 'fehler' ? 'Gerade offline' : 'Abgeglichen'}</h2>
            <p>Angemeldet als <b>${esc(name)}</b><br>Zuletzt abgeglichen: ${esc(zeitText(Number(lesen(M_ZULETZT))))}</p>
            <p class="kp-klein">${zustand === 'fehler'
                ? 'Deine Änderungen bleiben auf diesem Gerät gespeichert und werden nachgeschickt, sobald wieder Internet da ist.'
                : 'Änderungen auf anderen Geräten erscheinen hier automatisch – und umgekehrt.'}
                ${mitglieder > 1 ? `<br>In diesem Haushalt: ${mitglieder} Konten.` : ''}</p>
            <button type="button" class="kp-opt kp-mitte kp-haupt" data-zu>Fertig</button>
            <button type="button" class="kp-opt kp-mitte" data-einladen>Jemanden einladen<small>z. B. deinen Mann – er sieht dann dieselben Daten</small></button>
            <button type="button" class="kp-link" data-code>Einladungscode eingeben</button>
            <button type="button" class="kp-link" data-ab>Abmelden</button>`);
        schicht.querySelector('[data-zu]').onclick = fensterZu;
        schicht.querySelector('[data-einladen]').onclick = () => einladen();
        schicht.querySelector('[data-code]').onclick = () => codeEingeben();
        schicht.querySelector('[data-ab]').onclick = () => abmelden();
    };

    function fehlerZeigen(text) {
        const el = schicht && schicht.querySelector('[data-fehler]');
        if (el) { el.textContent = text; el.hidden = false; } else {
            fenster(`<h2>Hoppla</h2><p>${esc(text)}</p><button type="button" class="kp-opt kp-mitte" data-zu>OK</button>`);
            schicht.querySelector('[data-zu]').onclick = fensterZu;
        }
    }

    function anmeldeFehlerText(e) {
        const c = e && e.code || '';
        if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') return '';
        if (c === 'auth/unauthorized-domain') return 'Diese Seite ist in Firebase noch nicht freigegeben (Authentication → Einstellungen → Autorisierte Domains).';
        if (c === 'auth/network-request-failed') return 'Keine Internetverbindung. Versuch es gleich noch einmal.';
        if (c === 'auth/invalid-email') return 'Diese E-Mail-Adresse sieht nicht richtig aus.';
        if (c === 'auth/invalid-credential' || c === 'auth/wrong-password' || c === 'auth/user-not-found' || c === 'auth/invalid-login-credentials')
            return 'E-Mail oder Passwort stimmt nicht. Noch kein Konto? Dann unten „Neu hier? Konto anlegen“.';
        if (c === 'auth/email-already-in-use') return 'Für diese E-Mail gibt es schon ein Konto. Melde dich einfach an.';
        if (c === 'auth/weak-password') return 'Das Passwort braucht mindestens 6 Zeichen.';
        if (c === 'auth/too-many-requests') return 'Zu viele Versuche. Warte bitte ein paar Minuten.';
        if (c === 'auth/operation-not-allowed') return 'Diese Anmeldeart ist in Firebase noch nicht eingeschaltet.';
        return 'Die Anmeldung hat nicht geklappt. Versuch es bitte noch einmal.';
    }

    /* ---------- 4. Firebase laden ---------- */

    let fb = null, auth = null, db = null, nutzer = null;
    let haushaltId = null, haushaltRef = null, haushaltDaten = null, abmeldenListener = null;
    let codeNachAnmeldung = null;

    function skript(src) {
        return new Promise((ok, fehl) => {
            const s = document.createElement('script');
            s.src = src; s.async = false;
            s.onload = ok; s.onerror = () => fehl(new Error('laden: ' + src));
            document.head.appendChild(s);
        });
    }

    async function firebaseLaden() {
        if (!window.firebase) {
            const b = `https://www.gstatic.com/firebasejs/${SDK_VERSION}/`;
            await skript(b + 'firebase-app-compat.js');
            await Promise.all([skript(b + 'firebase-auth-compat.js'), skript(b + 'firebase-firestore-compat.js')]);
        }
        fb = window.firebase;
        if (!fb.apps.length) fb.initializeApp(config);
        auth = fb.auth();
        auth.languageCode = 'de';
        db = fb.firestore();
        if (window.KP_FIREBASE_EMU_TEST) { // nur für automatische Tests
            auth.useEmulator('http://127.0.0.1:9099');
            db.useEmulator('127.0.0.1', 8080);
        }
        try { await auth.setPersistence(fb.auth.Auth.Persistence.LOCAL); } catch (e) { /* egal */ }
        try { await auth.getRedirectResult(); } catch (e) { /* egal */ }
        auth.onAuthStateChanged(nutzerGeaendert);
    }

    async function anmelden() {
        if (!auth) return KP.oeffnen();
        const provider = new fb.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        try {
            await auth.signInWithPopup(provider);
        } catch (e) {
            if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) {
                try { await auth.signInWithRedirect(provider); return; } catch (e2) { e = e2; }
            }
            const t = anmeldeFehlerText(e);
            if (t) fehlerZeigen(t);
        }
    }

    /* Anmelden mit E-Mail und Passwort (für alle ohne Google-Konto). modus: an | neu | vergessen */
    function mailFenster(modus, mailVorher) {
        if (!auth) return KP.oeffnen();
        const titel = modus === 'neu' ? 'Konto anlegen' : modus === 'vergessen' ? 'Passwort vergessen' : 'Mit E-Mail anmelden';
        const knopf = modus === 'neu' ? 'Konto anlegen' : modus === 'vergessen' ? 'Link zum Zurücksetzen schicken' : 'Anmelden';
        fenster(`
            <h2>${titel}</h2>
            ${modus === 'vergessen' ? '<p>Du bekommst eine E-Mail mit einem Link, über den du ein neues Passwort festlegst.</p>' : ''}
            ${modus === 'neu' ? '<p>Nimm auf jedem Gerät dieselbe E-Mail und dasselbe Passwort.</p>' : ''}
            <form data-form novalidate>
                <label class="kp-feld">E-Mail<input type="email" name="mail" autocomplete="email" inputmode="email" required></label>
                ${modus === 'vergessen' ? '' : `<label class="kp-feld">Passwort${modus === 'neu' ? ' (mind. 6 Zeichen)' : ''}<input type="password" name="pw" autocomplete="${modus === 'neu' ? 'new-password' : 'current-password'}" required></label>`}
                <p class="kp-fehltext" data-fehler hidden></p>
                <button type="submit" class="kp-opt kp-mitte kp-haupt">${knopf}</button>
            </form>
            ${modus === 'an' ? '<button type="button" class="kp-link" data-neu>Neu hier? Konto anlegen</button><br><button type="button" class="kp-link" data-vergessen>Passwort vergessen?</button>' : ''}
            ${modus !== 'an' ? '<button type="button" class="kp-link" data-an>Zurück zur Anmeldung</button>' : ''}
            <br><button type="button" class="kp-link" data-zu>Abbrechen</button>`);
        const f = schicht.querySelector('[data-form]');
        if (mailVorher) f.mail.value = mailVorher;
        f.mail.focus();
        const mail = () => f.mail.value.trim();
        const weiter = (m) => () => mailFenster(m, mail());
        schicht.querySelector('[data-zu]').onclick = fensterZu;
        const n = schicht.querySelector('[data-neu]'); if (n) n.onclick = weiter('neu');
        const v = schicht.querySelector('[data-vergessen]'); if (v) v.onclick = weiter('vergessen');
        const a = schicht.querySelector('[data-an]'); if (a) a.onclick = weiter('an');
        f.addEventListener('submit', async ev => {
            ev.preventDefault();
            const knopfEl = f.querySelector('button[type=submit]');
            if (!mail()) { fehlerZeigen('Bitte gib deine E-Mail-Adresse ein.'); return; }
            knopfEl.disabled = true;
            try {
                if (modus === 'vergessen') {
                    await auth.sendPasswordResetEmail(mail());
                    fenster(`<h2>📬 Schau in dein Postfach</h2><p>Falls es für <b>${esc(mail())}</b> ein Konto gibt, ist jetzt eine E-Mail unterwegs. Schau auch im Spam-Ordner nach.</p><button type="button" class="kp-opt kp-mitte kp-haupt" data-an>Zurück zur Anmeldung</button>`);
                    schicht.querySelector('[data-an]').onclick = () => mailFenster('an', mail());
                    return;
                }
                if (modus === 'neu') await auth.createUserWithEmailAndPassword(mail(), f.pw.value);
                else await auth.signInWithEmailAndPassword(mail(), f.pw.value);
                fensterZu();
            } catch (e) {
                knopfEl.disabled = false;
                fehlerZeigen(anmeldeFehlerText(e) || 'Das hat nicht geklappt. Versuch es bitte noch einmal.');
            }
        });
    }

    async function abmelden() {
        fensterZu();
        trennen();
        loeschenRoh(M_HAUSHALT);
        try { await auth.signOut(); } catch (e) { /* egal */ }
    }

    function trennen() {
        if (abmeldenListener) { abmeldenListener(); abmeldenListener = null; }
        haushaltId = null; haushaltRef = null; haushaltDaten = null; senden = null;
    }

    /* ---------- 5. Haushalt finden oder anlegen ---------- */

    async function nutzerGeaendert(u) {
        trennen();
        nutzer = u || null;
        KP.angemeldet = !!u;
        if (!u) { zustandZeigen('aus'); return; }
        zustandZeigen('wartet');
        try {
            if (codeNachAnmeldung) {
                const c = codeNachAnmeldung; codeNachAnmeldung = null;
                await beitreten(c);
                return;
            }
            const nRef = db.collection('nutzer').doc(u.uid);
            const n = await nRef.get();
            let hid = n.exists && n.data().haushalt;
            if (!hid) {
                hid = u.uid;
                const hRef = db.collection('haushalte').doc(hid);
                const h = await hRef.get().catch(() => null);
                if (!h || !h.exists) {
                    await hRef.set({
                        mitglieder: [u.uid],
                        daten: lokaleDaten(),
                        angelegt: fb.firestore.FieldValue.serverTimestamp(),
                        geaendert: fb.firestore.FieldValue.serverTimestamp()
                    });
                    schreibenRoh(M_HAUSHALT, hid);
                    offen.clear(); offeneSpeichern(offen);
                }
                await nRef.set({ haushalt: hid }, { merge: true });
            }
            await verbinden(hid);
        } catch (e) {
            console.warn('Küchenpilot-Abgleich:', e);
            zustandZeigen('fehler');
            spaeterNochmal(() => { if (nutzer === u && !haushaltRef) nutzerGeaendert(u); });
        }
    }

    /* Erstes Mal auf diesem Gerät: Daten vergleichen und ggf. fragen. */
    async function verbinden(hid) {
        const ref = db.collection('haushalte').doc(hid);
        wurdeGeaendert = false;
        if (lesen(M_HAUSHALT) !== hid) {
            const snap = await ref.get();
            const cloud = (snap.exists && snap.data().daten) || {};
            const lokal = lokaleDaten();
            const cloudLeer = !Object.keys(cloud).length;
            const lokalLeer = !Object.keys(lokal).length;
            if (cloudLeer && !lokalLeer) {
                await ref.update({ daten: lokal, geaendert: fb.firestore.FieldValue.serverTimestamp() });
            } else if (!cloudLeer && !lokalLeer && !gleich(cloud, lokal)) {
                const wahl = await fragen();
                if (wahl === 'geraet') {
                    await sichern(ref, cloud, 'Konto, ersetzt durch ein Gerät');
                    await ref.update({ daten: lokal, geaendert: fb.firestore.FieldValue.serverTimestamp() });
                } else {
                    await sichern(ref, lokal, 'Gerät, ersetzt durch das Konto');
                    uebernehmen(cloud);
                }
            } else if (!cloudLeer) {
                uebernehmen(cloud);
            }
            offen.clear(); offeneSpeichern(offen);
            schreibenRoh(M_HAUSHALT, hid);
            schreibenRoh(M_ZULETZT, String(Date.now()));
            if (wurdeGeaendert) { neuLaden(true); return; }
        }
        haushaltId = hid;
        haushaltRef = ref;
        lauschen();
    }

    function fragen() {
        return new Promise(ok => {
            const s = fenster(`
                <h2>Welche Daten behalten?</h2>
                <p>Auf diesem Gerät und in deinem Konto sind schon Daten gespeichert.</p>
                <button type="button" class="kp-opt kp-haupt" data-w="konto">Die aus meinem Konto<small>z. B. alles, was du auf dem anderen Gerät eingetragen hast</small></button>
                <button type="button" class="kp-opt" data-w="geraet">Die von diesem Gerät<small>ersetzt die Daten im Konto</small></button>
                <p class="kp-klein" style="margin-top:12px">Die andere Version wird vorher als Sicherung abgelegt.</p>`, true);
            s.dataset.fest = '1';
            s.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { fensterZu(); ok(b.dataset.w); });
        });
    }

    async function sichern(ref, daten, quelle) {
        if (!daten || !Object.keys(daten).length) return;
        try {
            await ref.collection('sicherungen').add({
                daten: daten, quelle: quelle,
                zeit: fb.firestore.FieldValue.serverTimestamp(),
                von: nutzer ? nutzer.uid : null
            });
        } catch (e) { console.warn('Sicherung fehlgeschlagen', e); }
        /* Zusätzlich eine Kopie auf diesem Gerät, falls etwas schiefgeht. */
        try { schreibenRoh(META + 'sicherung', JSON.stringify({ zeit: Date.now(), quelle: quelle, daten: daten })); } catch (e) { /* zu groß */ }
    }

    /* ---------- Tägliche Sicherung in der Wolke ---------- */
    /* Einmal am Tag (beim ersten Öffnen) eine Kopie des Haushalts ablegen. Feste ID pro Tag:
       Hat ein anderes Gerät heute schon gesichert, lehnt Firestore das zweite Anlegen ab – passt. */
    const M_TAG = META + 'tagSicherung';
    function heuteText() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    async function taeglichSichern() {
        const ref = haushaltRef;
        const daten = haushaltDaten && haushaltDaten.daten;
        if (!ref || !daten || !Object.keys(daten).length) return;
        const heute = heuteText();
        if (lesen(M_TAG) === haushaltId + '|' + heute) return;
        schreibenRoh(M_TAG, haushaltId + '|' + heute);
        try {
            await ref.collection('sicherungen').doc('tag-' + heute).set({
                daten: daten, quelle: 'Tägliche Sicherung',
                zeit: fb.firestore.FieldValue.serverTimestamp(),
                von: nutzer ? nutzer.uid : null
            });
        } catch (e) { /* heute schon gesichert (anderes Gerät) oder offline */ }
    }

    /* Liste der Sicherungen (neueste zuerst) für die Seite „Mehr“. */
    KP.sicherungen = async function () {
        if (!haushaltRef) return null;
        const snap = await haushaltRef.collection('sicherungen').orderBy('zeit', 'desc').limit(30).get();
        return snap.docs.map(d => {
            const x = d.data() || {};
            const daten = x.daten || {};
            return { id: d.id, zeit: x.zeit && x.zeit.toDate ? x.zeit.toDate() : null, quelle: x.quelle || '', bereiche: Object.keys(daten).length };
        });
    };

    /* Eine Sicherung zurückholen: der jetzige Stand wird vorher selbst gesichert. */
    KP.zurueckholen = async function (id) {
        const ref = haushaltRef;
        if (!ref) throw new Error('nicht angemeldet');
        const d = await ref.collection('sicherungen').doc(id).get();
        const daten = d.exists && d.data().daten;
        if (!daten || !Object.keys(daten).length) throw new Error('leer');
        const jetzt = (haushaltDaten && haushaltDaten.daten) || lokaleDaten();
        await sichern(ref, jetzt, 'Stand vor dem Zurückholen');
        clearTimeout(sendeTimer);
        offen.clear(); offeneSpeichern(offen);
        await ref.update({ daten: daten, geaendert: fb.firestore.FieldValue.serverTimestamp() });
        uebernehmen(daten);
        schreibenRoh(M_ZULETZT, String(Date.now()));
    };
    KP.verbunden = function () { return !!haushaltRef; };

    /* Cloud-Stand in den Browser schreiben. */
    let wurdeGeaendert = false;
    function uebernehmen(cloud, ausser) {
        const lokal = lokaleDaten();
        Object.keys(cloud).forEach(k => {
            if (!k.startsWith(PREFIX) || (ausser && ausser.has(k))) return;
            if (typeof cloud[k] === 'string' && lokal[k] !== cloud[k]) { schreibenRoh(k, cloud[k]); wurdeGeaendert = true; }
        });
        Object.keys(lokal).forEach(k => {
            if (ausser && ausser.has(k)) return;
            if (!(k in cloud)) { loeschenRoh(k); wurdeGeaendert = true; }
        });
    }

    /* ---------- 6. Laufender Abgleich ---------- */

    let sendeTimer = null, sendetGerade = false;
    function sendenPlanen() {
        clearTimeout(sendeTimer);
        zustandZeigen('wartet');
        sendeTimer = setTimeout(jetztSenden, 700);
    }
    /* In einer Transaktion: Sie klappt nur mit Internet und sieht den neuesten Stand der Wolke.
       So überschreibt eine offline geänderte Liste nicht, was andere inzwischen eingetragen haben. */
    async function jetztSenden() {
        if (!haushaltRef || !offen.size || sendetGerade) return;
        const ref = haushaltRef;
        const gesendet = {};
        [...offen].forEach(k => { gesendet[k] = lesen(k); });
        const basis = lesen(M_BASIS);
        let einkauf;
        sendetGerade = true;
        try {
            const versuch = db.runTransaction(async t => {
                const upd = { geaendert: fb.firestore.FieldValue.serverTimestamp() };
                Object.keys(gesendet).forEach(k => { upd['daten.' + k] = gesendet[k] === null ? fb.firestore.FieldValue.delete() : gesendet[k]; });
                if (EINKAUF in gesendet) {
                    const snap = await t.get(ref);
                    einkauf = einkaufZusammen(basis, gesendet[EINKAUF], ((snap.data() || {}).daten || {})[EINKAUF]);
                    if (einkauf !== null) upd['daten.' + EINKAUF] = einkauf;
                }
                t.update(ref, upd);
            });
            await Promise.race([versuch, new Promise((ok, fehl) => setTimeout(() => fehl(new Error('Zeit abgelaufen')), 30000))]);
            sendetGerade = false;
            if (haushaltRef !== ref) return;
            Object.keys(gesendet).forEach(k => { if (lesen(k) === gesendet[k]) offen.delete(k); });
            /* Falls währenddessen wieder etwas geändert wurde, steht es noch in "offen". */
            offeneSpeichern(offen);
            schreibenRoh(M_ZULETZT, String(Date.now()));
            if (EINKAUF in gesendet) {
                if (offen.has(EINKAUF)) schreibenRoh(M_BASIS, gesendet[EINKAUF] || '{}');
                else {
                    loeschenRoh(M_BASIS);
                    if (einkauf !== gesendet[EINKAUF]) { schreibenRoh(EINKAUF, einkauf); neuLaden(); }
                }
            }
            zustandZeigen(offen.size ? 'wartet' : 'ok');
            if (offen.size) sendenPlanen();
        } catch (e) {
            sendetGerade = false;
            console.warn('Küchenpilot-Abgleich: senden', e);
            zustandZeigen('fehler');
            setTimeout(() => { if (haushaltRef === ref) sendenPlanen(); }, 15000);
        }
    }

    function lauschen() {
        let erstes = true;
        senden = sendenPlanen;
        abmeldenListener = haushaltRef.onSnapshot(snap => {
            if (!snap.exists) return;
            haushaltDaten = snap.data();
            if (snap.metadata.hasPendingWrites) return;
            wurdeGeaendert = false;
            /* Was hier noch nicht gesendet ist, hat Vorrang. */
            uebernehmen(haushaltDaten.daten || {}, offen);
            if (!snap.metadata.fromCache) { schreibenRoh(M_ZULETZT, String(Date.now())); taeglichSichern(); }
            if (wurdeGeaendert) neuLaden(erstes);
            erstes = false;
            if (!offen.size) zustandZeigen(snap.metadata.fromCache ? zustand : 'ok');
        }, e => {
            console.warn('Küchenpilot-Abgleich: lauschen', e);
            zustandZeigen('fehler');
        });
        if (offen.size) sendenPlanen(); else zustandZeigen('ok');
    }

    /* Neue Daten von einem anderen Gerät: Seite neu laden – aber nicht mitten im Tippen. */
    function neuLaden(sofort) {
        const el = document.activeElement;
        const tippt = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
        const offenesFenster = document.querySelector('dialog[open], .kp-sync-layer, .kp-menu-layer:not([hidden]), [data-nicht-neu-laden]');
        if (sofort || (!tippt && !offenesFenster)) {
            try { sessionStorage.setItem(M_SCROLL, String(window.scrollY || 0)); } catch (e) { /* egal */ }
            location.reload();
            return;
        }
        if (document.querySelector('.kp-sync-banner')) return;
        const b = document.createElement('div');
        b.className = 'kp-sync-banner';
        b.innerHTML = '<span>Neue Daten vom anderen Gerät sind da.</span><button type="button">Anzeigen</button>';
        b.querySelector('button').onclick = () => { try { sessionStorage.setItem(M_SCROLL, String(window.scrollY || 0)); } catch (e) {} location.reload(); };
        document.body.appendChild(b);
    }

    /* ---------- 7. Einladen und beitreten ---------- */

    const ZEICHEN = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    function neuerCode() {
        const a = new Uint32Array(6);
        crypto.getRandomValues(a);
        return [...a].map(n => ZEICHEN[n % ZEICHEN.length]).join('');
    }

    async function einladen() {
        if (!haushaltId) return;
        fenster('<h2>Jemanden einladen</h2><p>Einen Moment …</p>');
        try {
            const code = neuerCode();
            await db.collection('einladungen').doc(code).set({
                haushalt: haushaltId,
                von: nutzer.uid,
                ablauf: fb.firestore.Timestamp.fromMillis(Date.now() + 48 * 3600 * 1000)
            });
            fenster(`
                <h2>Jemanden einladen</h2>
                <p>Die andere Person öffnet den Küchenpilot, tippt oben auf die Wolke ☁️ und dann auf <b>„Einladungscode eingeben“</b>:</p>
                <div class="kp-code">${code}</div>
                <p class="kp-klein">Der Code gilt 2 Tage. Danach sieht die Person dieselben Daten wie du. Kinder ohne eigenes Handy brauchen keinen Code – sie sind einfach Personen in der App.</p>
                <button type="button" class="kp-opt kp-mitte kp-haupt" data-zu>Fertig</button>`);
            schicht.querySelector('[data-zu]').onclick = fensterZu;
        } catch (e) {
            console.warn(e);
            fehlerZeigen('Der Code konnte gerade nicht erstellt werden. Ist Internet da?');
        }
    }

    function codeEingeben() {
        fenster(`
            <h2>Einladungscode eingeben</h2>
            <p>Gib den Code ein, den du bekommen hast. Danach siehst du dieselben Daten wie die Person, die dich eingeladen hat.</p>
            <input class="kp-code-input" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Einladungscode">
            <p class="kp-fehltext" data-fehler hidden></p>
            <button type="button" class="kp-opt kp-mitte kp-haupt" data-ok>${KP.angemeldet ? 'Beitreten' : 'Weiter zur Anmeldung'}</button>
            <button type="button" class="kp-link" data-zu>Abbrechen</button>`);
        const inp = schicht.querySelector('input');
        schicht.querySelector('[data-zu]').onclick = fensterZu;
        schicht.querySelector('[data-ok]').onclick = async () => {
            const code = inp.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (code.length !== 6) { fehlerZeigen('Der Code hat 6 Zeichen.'); return; }
            if (KP.angemeldet) { await beitreten(code); return; }
            codeNachAnmeldung = code;
            schreibenRoh(M_CODE, code);
            KP.oeffnen();
        };
    }

    async function beitreten(code) {
        loeschenRoh(M_CODE);
        try {
            const e = await db.collection('einladungen').doc(code).get();
            if (!e.exists || e.data().ablauf.toMillis() < Date.now()) {
                fehlerZeigen('Diesen Code kenne ich nicht oder er ist abgelaufen. Lass dir bitte einen neuen geben.');
                if (!haushaltId) nutzerGeaendert(nutzer);
                return;
            }
            const hid = e.data().haushalt;
            const ref = db.collection('haushalte').doc(hid);
            await ref.update({
                mitglieder: fb.firestore.FieldValue.arrayUnion(nutzer.uid),
                einladung: code
            });
            await db.collection('nutzer').doc(nutzer.uid).set({ haushalt: hid }, { merge: true });
            const lokal = lokaleDaten();
            await sichern(ref, lokal, 'Gerät vor dem Beitritt');
            const snap = await ref.get();
            trennen();
            wurdeGeaendert = false;
            uebernehmen((snap.data() && snap.data().daten) || {});
            offen.clear(); offeneSpeichern(offen);
            schreibenRoh(M_HAUSHALT, hid);
            schreibenRoh(M_ZULETZT, String(Date.now()));
            fenster(`<h2>🎉 Geschafft</h2><p>Du bist jetzt im selben Haushalt und siehst dieselben Daten.</p><button type="button" class="kp-opt kp-mitte kp-haupt" data-zu>Los geht's</button>`);
            schicht.querySelector('[data-zu]').onclick = () => { fensterZu(); location.reload(); };
        } catch (err) {
            console.warn(err);
            fehlerZeigen('Das Beitreten hat nicht geklappt. Prüf bitte den Code und das Internet.');
            if (!haushaltId) nutzerGeaendert(nutzer);
        }
    }

    /* ---------- Start ---------- */

    /* Nach Weiterleitung (Anmeldung per Redirect) den gemerkten Code wieder aufnehmen. */
    if (lesen(M_CODE)) codeNachAnmeldung = lesen(M_CODE);

    function verbindungAufbauen() {
        firebaseLaden().catch(e => {
            console.warn('Küchenpilot-Abgleich: Firebase nicht erreichbar', e);
            fb = null;
            zustandZeigen('fehler');
            spaeterNochmal(verbindungAufbauen);
        });
    }

    /* Ohne Internet gestartet: weitermachen, sobald es wieder da ist (oder nach einer Weile, falls das Netz nur schwach war). */
    let nochmalTimer = null, nochmal = null;
    function spaeterNochmal(fn) {
        nochmal = fn;
        clearTimeout(nochmalTimer);
        nochmalTimer = setTimeout(jetztNochmal, 30000);
    }
    function jetztNochmal() {
        clearTimeout(nochmalTimer);
        const fn = nochmal;
        nochmal = null;
        if (fn) fn();
    }
    window.addEventListener('online', () => {
        if (nochmal) jetztNochmal();
        else if (haushaltRef) { if (offen.size) sendenPlanen(); else zustandZeigen('ok'); }
    });
    window.addEventListener('offline', () => { if (haushaltRef) zustandZeigen('fehler'); });

    function start() {
        oberflaecheBauen();
        verbindungAufbauen();
    }
    /* Nach menue.js starten, damit der ↻-Knopf schon da ist. */
    if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})();
