/*
 * Kleine ⓘ-Knöpfe mit kurzen Tipps auf jeder Seite.
 * Einbinden vor </body>: <script src="assets/scripts/tipps.js?v=1"></script>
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
            kopf: 'Tipp einfach auf eine Kachel. Beim ersten Mal lohnt sich „Personen“: Dann passen Mengen und Ersatz-Zutaten automatisch zu euch.',
            anker: 'start'
        },
        'personen.html': {
            kopf: 'Leg jede Person einmal an, die regelmäßig mitisst – Kinder auch, die brauchen kein eigenes Konto. Tipp auf einen Namen, um Allergien, Ernährungsform und Portionsgröße einzutragen.',
            anker: 'personen',
            extra: [{ such: 'h2', text: 'Deine Küche', tipp: 'Sag mir, für wie viele dein Airfryer reicht. Wird es mehr, zeige ich dir bei Airfryer-Rezepten die Backofen-Werte dazu.' }]
        },
        'heute.html': {
            kopf: 'Hier steht dein Gericht für heute. Gefällt es dir nicht, tipp auf „Lieber etwas anderes“. Tippe auf einen Namen, wenn jemand heute nicht mitisst – Gäste zählst du mit Plus und Minus dazu.',
            anker: 'heute'
        },
        'wochenkorb.html': {
            kopf: 'Plane hier deine Woche: „+ Rezept hinzufügen“ für einen Tag, oder lass freie Tage aus deinem Vorrat füllen. Unter jedem Gericht kannst du Namen abwählen und Gäste dazuzählen.',
            anker: 'wochenkorb'
        },
        'rezepte.html': {
            kopf: 'Stöbere über die Kategorien oder tipp auf „🔍 Suchen“ – auch nach einer Zutat. Mit „+ Eigenes Rezept“ kommen deine Lieblinge dazu.',
            anker: 'rezepte',
            extra: [
                { such: 'h2', text: 'Zutaten', tipp: 'Die Mengen sind schon für eure Runde umgerechnet. Verträgt jemand etwas nicht, steht der Ersatz gleich bei der Zutat.' },
                { such: 'h2', text: 'Zubereitung', tipp: 'Tipp auf einen Schritt, um ihn abzuhaken. Orange Mengen sind schon umgerechnet. Fertig? Dann „Gekocht“ – ich ziehe die Zutaten vom Vorrat ab.' }
            ]
        },
        'rezept-bearbeiten.html': {
            kopf: 'Nur der Name ist Pflicht. Hast du ein Rezept im Netz gefunden, kopier den Text und füge ihn bei „Rezepttext einfügen“ ein – oder merk dir nur den Link.',
            anker: 'eigene-rezepte'
        },
        'einkauf.html': {
            kopf: 'Hier steht alles aus deinem Wochenkorb, ohne das, was du schon hast. Im Laden abhaken – danach „In den Vorrat legen“, dann weiß ich, was jetzt da ist.',
            anker: 'einkauf',
            extra: [{ such: 'h2', text: 'Zeit für Nachschub?', tipp: 'Das kaufst du sonst regelmäßig. Noch genug da? Dann „Hab noch“, sonst „Auf die Liste“.' }]
        },
        'vorrat.html': {
            kopf: 'Ein typischer Grundvorrat ist schon angehakt – hak ab, was gerade fehlt. Unter jedem Lebensmittel kannst du mit „📍 Ort“ sagen, wo es steht.',
            anker: 'vorrat'
        },
        'grundvorrat.html': {
            kopf: 'Hak an, was du fast immer im Haus hast. Das kommt dann nicht auf die Einkaufsliste.',
            anker: 'vorrat'
        },
        'wo-steht-was.html': {
            kopf: 'Jede Karte ist ein Ort bei dir zu Hause. Tipp auf ein Lebensmittel, um es umzuziehen. Gestrichelte sind nur mein Vorschlag.',
            anker: 'wo-steht-was',
            extra: [{ such: 'h2', text: 'Neuer Lagerort', tipp: 'Zum Beispiel „Keller“, „Speisekammer“ oder „Oma ihr Gefrierschrank“ – alles erlaubt.' }]
        },
        'kaloriengrab.html': {
            kopf: 'Trag ein, was auf dem Teller war – aus deinen Rezepten oder frei. Bei „Wie viel davon?“ heißt 1 eine Portion, 0,5 eine halbe.',
            anker: 'kalorien',
            extra: [{ such: 'h2', text: 'Eintragen', tipp: 'Nachschlag zählt auch: einfach 1,5 oder 2 eintragen. Ich verrate es niemandem.' }]
        },
        'mehr.html': {
            kopf: 'Hier findest du die Anleitung, das Abgleichen zwischen Handy und PC und deine Datensicherung.',
            anker: 'abgleich'
        },
        'anleitung.html': {
            kopf: 'Tipp auf eine Überschrift, um sie aufzuklappen. Die kleinen ⓘ findest du auch auf allen anderen Seiten.',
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
            color: #333; font-family: "Comfortaa", sans-serif; font-size: 1.02rem; line-height: 1.5;
        }
        @media (min-width: 761px) { .kp-tipp-layer { align-items: center; } }
        .kp-tipp-karte h2 { margin: 0 0 8px; font-family: "Architects Daughter", "Comfortaa", sans-serif; font-size: 1.35rem; color: #df8f12; }
        .kp-tipp-karte p { margin: 0 0 14px; }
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
                el.appendChild(knopf(x.tipp, cfg.anker, false));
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
