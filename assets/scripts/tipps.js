/*
 * Kleine ⓘ-Knöpfe mit kurzen Tipps auf jeder Seite.
 * Einbinden vor </body>: <script src="assets/scripts/tipps.js?v=2"></script>
 *
 * - Ein ⓘ oben links in der Kopfkachel erklärt die Seite.
 * - Weitere ⓘ stehen direkt neben einzelnen Überschriften (auch wenn sie erst später erscheinen).
 * - Antippen zeigt eine kleine Karte mit dem Tipp und einem Link in die Anleitung.
 * - Ausblenden: in der Tipp-Karte, auf „Mehr“ oder in der Anleitung. Gemerkt pro Gerät (kpTippsAus).
 */
(function () {
    'use strict';

    const AUS = 'kpTippsAus';

    function tippsAus() { try { return localStorage.getItem(AUS) === '1'; } catch (e) { return false; } }
    function setzeTippsAus(aus) {
        try { if (aus) localStorage.setItem(AUS, '1'); else localStorage.removeItem(AUS); } catch (e) { /* egal */ }
        document.documentElement.classList.toggle('kp-tipps-aus', aus);
        document.dispatchEvent(new CustomEvent('kp-tipps', { detail: { aus } }));
    }
    window.KPTipps = { aus: tippsAus, setzeAus: setzeTippsAus };

    /* Seite → { kopf: Tipp zur ganzen Seite, anker: Abschnitt der Anleitung, extra: [{ such, text }] } */
    const TIPPS = {
        'index.html': {
            kopf: 'Fang am besten bei „Personen“ an und trag ein, wer bei euch mitisst. Dann stimmen die Mengen.',
            anker: 'start'
        },
        'personen.html': {
            kopf: 'Trag hier alle ein, die bei euch mitessen, auch die Kinder. Tipp auf einen Namen für Allergien, Ernährung und Portionsgröße: 100 % ist eine normale Portion, ein Kind z. B. 60 %.',
            anker: 'personen',
            extra: [{ such: 'h2', text: 'Deine Küche', tipp: 'Stell ein, für wie viele dein Airfryer reicht. Falls bei euch die Personenanzahl höher ist, zeige ich dir die Backofen-Werte.' }]
        },
        'heute.html': {
            kopf: 'Das ist mein Vorschlag für heute. Keine Lust drauf? Tipp auf „Lieber etwas anderes“.',
            anker: 'heute'
        },
        'wochenkorb.html': {
            kopf: 'Plane hier deine Woche: Bei jedem Tag kannst du mit „+ Rezept“ ein Gericht auswählen. Isst jemand an dem Tag nicht mit? Dann tipp unter dem Gericht auf seinen Namen. Mit „🥤 Shake-Tag“ bekommt, wer Shakes trinkt, nur eine halbe Portion. Mit „🍲 Für 2 Tage“ kochst du doppelt und hast am nächsten Tag Reste.',
            anker: 'wochenkorb'
        },
        'rezepte.html': {
            kopf: 'Such über die Kategorien oder mit „🔍 Suchen“, auch nach einer Zutat.',
            anker: 'rezepte',
            extra: [
                { such: 'h2', text: 'Zutaten', tipp: 'Die Mengen sind schon für euch umgerechnet. Ersatz für Allergien steht direkt bei der Zutat.' },
                { such: 'h2', text: 'Zubereitung', tipp: 'Tipp auf einen Schritt, wenn er erledigt ist. Am Ende „Gekocht“, dann ziehe ich die Zutaten vom Vorrat ab.' }
            ]
        },
        'rezept-bearbeiten.html': {
            kopf: 'Wähl oben, wie du anfangen willst. Kochbuch? Bei „Einfügen oder fotografieren“ ein Foto machen, die App liest den Text und füllt alles aus. Rezept aus Cookidoo? Zutaten einfügen und bei der Zubereitung „Kochen mache ich in Cookidoo“ anhaken.',
            anker: 'eigene-rezepte'
        },
        'einkauf.html': {
            kopf: 'Hier steht, was dir für den Wochenkorb noch fehlt. Tipp auf einen unterstrichenen Namen, um Menge, Name oder Abteilung zu ändern, und aufs Kästchen zum Abhaken. Kaufst du in mehreren Läden ein? Leg sie oben mit „+ Laden“ an und tipp bei einer Sache auf „🛒 Laden?“. Tippst du oben auf einen Laden, kannst du mit „↕ Reihenfolge“ seine Abteilungen so sortieren, wie du durchläufst. Nach dem Einkaufen tipp auf „In den Vorrat legen“.',
            anker: 'einkauf',
            extra: [{ such: 'h2', text: 'Zeit für Nachschub?', tipp: 'Das kaufst du sonst regelmäßig. Noch genug da? Dann „Hab noch“.' }]
        },
        'vorrat.html': {
            kopf: 'Tipp auf einen Ort, dann klappt er auf. Am ≡ kannst du ihn festhalten und verschieben. Haken heißt: ist da. Mit 🔍 findest du schnell, wo etwas steht. Mit „+ Ergänzen“ trägst du direkt an einem Ort etwas nach, mit „Wohin?“ räumst du um, mit „↔ Mehrere umräumen / einsortieren“ gleich mehrere auf einmal, auch in eigene Abteilungen. Mit „− Genommen“ neben der Menge ziehst du ab, was du rausgenommen hast. Mit 📷 „Einräumen“ und „Verbraucht“ scannst du Strichcodes, statt zu tippen.',
            anker: 'vorrat',
            extra: [
                { such: '.sc-sheet h3', text: '📷 Einräumen', anker: 'strichcode', tipp: 'Scanne alles nacheinander. Zweimal dasselbe heißt 2×, mit − nimmst du eins weg. Bei „📍 Wohin?“ wählst du gleich den Ort, ganz unten in der Auswahl kannst du einen neuen Ort eintippen. Was auf der Einkaufsliste stand, wird abgehakt. Zum Schluss „Fertig“.' },
                { such: '.sc-sheet h3', text: 'Gefunden! 🎉', anker: 'strichcode', tipp: 'Nimm den Namen, unter dem es bei dir im Vorrat steht (z. B. „Spaghetti“ statt der Marke). Die App merkt sich Name und Abteilung für diesen Strichcode.' },
                { such: '.sc-sheet h3', text: 'Den kenne ich noch nicht', anker: 'strichcode', tipp: 'Den Strichcode gibt es in der freien Datenbank noch nicht. Tipp einmal den Namen ein, ab dann erkennt ihn die App sofort.' },
                { such: '.sc-sheet h3', text: 'Alles gescannt?', anker: 'strichcode', tipp: 'Prüf kurz Abteilung und Ort. Gestimmt? Dann „Einräumen“, und alles ist auf einmal im Vorrat.' },
                { such: '.sc-sheet h3', text: '📷 Verbraucht', anker: 'strichcode', tipp: 'Scanne, was weg ist, und stell mit − und + ein, wie viel. War es die letzte Packung, fragt die App, ob es auf die Einkaufsliste soll.' },
                { such: '.sc-sheet h3', text: 'Etwas genommen?', anker: 'vorrat', tipp: 'Tipp auf eine Schnellauswahl oder gib selbst ein, wie viel du rausgenommen hast. Bei kg und l geht auch g und ml. Ist alles weg, fragt die App, ob es auf die Einkaufsliste soll.' },
                { such: 'h2', text: 'Neuer Lagerort', tipp: 'Zum Beispiel „Keller“ oder „Speisekammer“. Schubladen und Fächer legst du im aufgeklappten Ort mit „+ Unterort“ an.' },
                { such: 'h2', text: 'Weitere Lebensmittel', tipp: 'Fehlt etwas? Hier eintragen, es landet gleich am passenden Ort.' }
            ]
        },
        'grundvorrat.html': {
            kopf: 'Hak an, was du fast immer zu Hause hast. Das kommt dann nicht auf die Einkaufsliste.',
            anker: 'vorrat'
        },
        'wo-steht-was.html': {
            kopf: 'Tipp auf ein Lebensmittel, um seinen Platz zu ändern. Gestrichelt heißt: Den Platz habe ich nur geraten.',
            anker: 'wo-steht-was',
            extra: [{ such: 'h2', text: 'Neuer Lagerort', tipp: 'Zum Beispiel „Keller“ oder „Speisekammer“. Alles erlaubt.' }]
        },
        'kaloriengrab.html': {
            kopf: 'Trag ein, was du gegessen hast. Bei „Wie viel davon?“ ist 1 eine Portion, 0,5 eine halbe.',
            anker: 'kalorien',
            extra: [{ such: 'h2', text: 'Eintragen', tipp: 'Nachschlag gehabt? Trag 2 ein. Ich verrate es niemandem.' }]
        },
        'kroetenwanderung.html': {
            kopf: 'Mach ein Bildschirmfoto vom Kassenbon in der Lidl- oder Edeka-App und tipp auf „+ Einkauf eintragen“. Laden, Datum und Summe lese ich für dich heraus. Du kannst auch mehrere Bons auf einmal auswählen. Tipp auf einen Einkauf, dann siehst du die Artikel mit Preis und kannst sie in den Vorrat einräumen.',
            anker: 'kroetenwanderung'
        },
        'mehr.html': {
            kopf: 'Hier findest du die Anleitung, die Anmeldung für Handy und PC und deine Datensicherung.',
            anker: 'abgleich'
        },
        'anleitung.html': {
            kopf: 'Tipp auf ein Thema, dann klappt es auf.',
            anker: 'start'
        }
    };

    const CSS = `
        .kp-info {
            display: inline-flex; align-items: center; justify-content: center;
            width: 30px; height: 30px; padding: 0; margin: 0 0 0 8px;
            border: 2px solid #f5a623; border-radius: 50%;
            background: #fffdf8; color: #df8f12;
            font: 700 1rem/1 Georgia, "Times New Roman", serif; font-style: italic;
            vertical-align: middle; cursor: pointer;
            box-shadow: 0 4px 10px rgba(166, 112, 34, 0.14);
        }
        .kp-info:hover, .kp-info:focus-visible { background: #f5a623; color: #fff; outline: none; }
        .kp-info.kp-info-kopf { position: absolute; top: 20px; left: 18px; margin: 0; width: 40px; height: 40px; font-size: 1.25rem; z-index: 4; }
        html.kp-tipps-aus .kp-info { display: none !important; }
        .kp-tipp-layer {
            position: fixed; inset: 0; z-index: 1100;
            background: rgba(51, 36, 10, 0.30);
            display: flex; align-items: flex-end; justify-content: center; padding: 16px;
        }
        .kp-tipp-layer[hidden] { display: none; }
        .kp-tipp-karte {
            width: min(100%, 460px); margin-bottom: 8px;
            padding: 20px 20px 16px; border: 2px solid #f5a623; border-radius: 22px;
            background: #fffdf8; box-shadow: 0 16px 36px rgba(166, 112, 34, 0.25);
            color: #333; font-family: "Comfortaa", sans-serif; font-size: 1.02rem; line-height: 1.5; text-align: left;
        }
        @media (min-width: 761px) { .kp-tipp-layer { align-items: center; } }
        .kp-tipp-karte h2 { margin: 0 0 8px; font-family: "Architects Daughter", "Comfortaa", sans-serif; font-size: 1.35rem; color: #df8f12; }
        .kp-tipp-karte p { margin: 0 0 14px; text-align: left !important; }
        .kp-tipp-karte .kp-tipp-aus { text-align: left; }
        .kp-tipp-knoepfe { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
        .kp-tipp-ok {
            min-height: 46px; padding: 8px 20px; border: 2px solid #f5a623; border-radius: 14px;
            background: #f5a623; color: #fff; font-family: "Architects Daughter", "Comfortaa", sans-serif;
            font-size: 1.1rem; cursor: pointer;
        }
        .kp-tipp-karte a { color: #df8f12; font-weight: 600; }
        .kp-tipp-aus {
            display: block; margin-top: 12px; padding: 0; border: 0; background: none;
            color: #777; font: inherit; font-size: 0.9rem; text-decoration: underline; cursor: pointer;
        }
    `;

    function seite() { return location.pathname.split('/').pop() || 'index.html'; }

    let schicht = null;
    function zeigen(text, anker) {
        if (!schicht) {
            schicht = document.createElement('div');
            schicht.className = 'kp-tipp-layer';
            schicht.hidden = true;
            schicht.addEventListener('click', e => { if (e.target === schicht) schliessen(); });
            document.addEventListener('keydown', e => { if (e.key === 'Escape' && schicht && !schicht.hidden) schliessen(); });
            document.body.appendChild(schicht);
        }
        const link = seite() === 'anleitung.html' ? '' : `<a href="anleitung.html#${anker || 'start'}">Mehr in der Anleitung →</a>`;
        schicht.innerHTML = `
            <div class="kp-tipp-karte" role="dialog" aria-modal="true" aria-label="Tipp">
                <h2>💡 Kleiner Tipp</h2>
                <p></p>
                <div class="kp-tipp-knoepfe"><button type="button" class="kp-tipp-ok">Alles klar</button>${link}</div>
                <button type="button" class="kp-tipp-aus">Diese ⓘ-Tipps ausblenden (auf „Mehr“ wieder einschalten)</button>
            </div>`;
        schicht.querySelector('p').textContent = text;
        schicht.querySelector('.kp-tipp-ok').addEventListener('click', schliessen);
        schicht.querySelector('.kp-tipp-aus').addEventListener('click', () => { setzeTippsAus(true); schliessen(); });
        schicht.hidden = false;
        schicht.querySelector('.kp-tipp-ok').focus();
    }
    function schliessen() { if (schicht) schicht.hidden = true; }

    function knopf(text, anker, kopf) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'kp-info' + (kopf ? ' kp-info-kopf' : '');
        b.textContent = 'i';
        b.title = 'Tipp anzeigen';
        b.setAttribute('aria-label', 'Tipp anzeigen');
        b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); zeigen(text, anker); });
        return b;
    }

    function extrasSetzen(cfg) {
        (cfg.extra || []).forEach(x => {
            document.querySelectorAll(x.such).forEach(el => {
                if (el.dataset.kpTipp || el.closest('.kp-tipp-karte, .kp-menu-panel')) return;
                if (el.textContent.trim() !== x.text) return;
                el.dataset.kpTipp = '1';
                el.appendChild(knopf(x.tipp, x.anker || cfg.anker, false));
            });
        });
    }

    function bauen() {
        const style = document.createElement('style');
        style.textContent = CSS;
        document.head.appendChild(style);
        document.documentElement.classList.toggle('kp-tipps-aus', tippsAus());

        const cfg = TIPPS[seite()];
        if (!cfg) return;

        const kachel = document.querySelector('.welcome-card') || document.querySelector('.today-card') || document.querySelector('.hero-shell');
        if (kachel && cfg.kopf) {
            if (getComputedStyle(kachel).position === 'static') kachel.style.position = 'relative';
            kachel.appendChild(knopf(cfg.kopf, cfg.anker, true));
        }

        if (cfg.extra) {
            extrasSetzen(cfg);
            /* Manche Überschriften erscheinen erst später (z. B. wenn ein Rezept geöffnet wird). */
            let geplant = false;
            new MutationObserver(() => {
                if (geplant) return;
                geplant = true;
                requestAnimationFrame(() => { geplant = false; extrasSetzen(cfg); });
            }).observe(document.body, { childList: true, subtree: true });
        }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bauen);
    else bauen();
})();
