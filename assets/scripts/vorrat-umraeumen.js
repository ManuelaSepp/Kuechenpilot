/*
 * Vorrat-Seite: „↔ Mehrere umräumen“. Danach tippt man Lebensmittel an (orange markiert),
 * unten erscheint eine Leiste „3 ausgewählt · Wohin? [Ort] [Umräumen]“.
 * Die Seite bleibt stehen, kurzer Hinweis „3 Sachen sind jetzt im Kühlschrank“.
 */
(function () {
    const P = window.KPPlaner;
    const bereich = document.getElementById('placeSections');
    if (!P || !bereich) return;
    const esc = P.esc;

    const start = document.createElement('div');
    start.className = 'um-start';
    start.innerHTML = '<button type="button" class="um-start-btn">↔ Mehrere umräumen / einsortieren</button>';
    bereich.parentNode.insertBefore(start, bereich);
    const startBtn = start.querySelector('button');

    const leiste = document.createElement('div');
    leiste.className = 'um-leiste';
    leiste.hidden = true;
    document.body.appendChild(leiste);

    let aktiv = false;
    const gewaehlt = new Set();

    function zeilen() { return [...bereich.querySelectorAll('.stock-option[data-stock-name]')]; }

    function markieren() {
        zeilen().forEach(r => r.classList.toggle('um-an', gewaehlt.has(r.dataset.stockName)));
    }

    const NEU = '__neu__';
    function leisteZeigen(text) {
        if (!aktiv) { leiste.hidden = true; return; }
        leiste.hidden = false;
        const orte = P.getLagerorte();
        const abts = window.kpAbteilungen ? window.kpAbteilungen() : [];
        const n = gewaehlt.size;
        const aus = n ? '' : ' disabled';
        leiste.innerHTML = `
            <p class="um-zahl">${text ? esc(text) : (n ? `<b>${n}</b> ausgewählt. Was soll sich ändern?` : 'Tippe an, was du umräumen oder einsortieren willst.')}</p>
            <label class="um-feld"><span>Ort</span><select data-ort${aus}><option value="">bleibt</option>${orte.map(o => `<option>${esc(o)}</option>`).join('')}</select></label>
            <label class="um-feld"><span>Abteilung</span><select data-abt${aus}><option value="">bleibt</option>${abts.map(a => `<option value="${esc(a)}">${esc(P.abteilungsName(a))}</option>`).join('')}<option value="${NEU}">+ Neue Abteilung …</option></select></label>
            <input type="text" class="um-neu" placeholder="Name der neuen Abteilung" data-schon-da-feld="abt-leiste" autocomplete="off" hidden>
            ${window.kpSchonDa ? window.kpSchonDa('abt-leiste', abts.map(P.abteilungsName), 'Abteilungen gibt es').replace('class="schon-da"', 'class="schon-da" hidden') : ''}
            <div class="um-reihe"><button type="button" class="um-ende">Fertig</button><button type="button" class="um-ok" disabled>Übernehmen</button></div>`;
        const ort = leiste.querySelector('[data-ort]'), abt = leiste.querySelector('[data-abt]'), neu = leiste.querySelector('.um-neu'), ok = leiste.querySelector('.um-ok');
        const pruefen = () => {
            neu.hidden = abt.value !== NEU;
            const sd = leiste.querySelector('.schon-da');
            if (sd) sd.hidden = neu.hidden;
            ok.disabled = !n || (!ort.value && !abt.value) || (abt.value === NEU && !neu.value.trim());
        };
        ort.addEventListener('change', pruefen);
        abt.addEventListener('change', () => { pruefen(); if (!neu.hidden) neu.focus(); });
        neu.addEventListener('input', pruefen);
        ok.addEventListener('click', umraeumen);
        leiste.querySelector('.um-ende').addEventListener('click', beenden);
    }

    function beginnen() {
        aktiv = true;
        gewaehlt.clear();
        document.body.classList.add('um-modus');
        startBtn.textContent = '✓ Fertig mit Umräumen';
        markieren();
        leisteZeigen();
    }
    function beenden() {
        aktiv = false;
        gewaehlt.clear();
        document.body.classList.remove('um-modus');
        startBtn.textContent = '↔ Mehrere umräumen / einsortieren';
        markieren();
        leisteZeigen();
    }
    startBtn.addEventListener('click', () => aktiv ? beenden() : beginnen());

    function umraeumen() {
        const ort = leiste.querySelector('[data-ort]').value;
        let abt = leiste.querySelector('[data-abt]').value;
        if (abt === NEU) abt = P.addAbteilung(leiste.querySelector('.um-neu').value);
        const namen = [...gewaehlt];
        if ((!ort && !abt) || !namen.length) return;
        /* Anker: erste sichtbare, nicht ausgewählte Zeile – sie soll danach an derselben Stelle stehen */
        const anker = zeilen().find(r => !gewaehlt.has(r.dataset.stockName) && r.offsetParent && r.getBoundingClientRect().top >= 0);
        const ankerTop = anker ? anker.getBoundingClientRect().top : 0;
        const y = window.scrollY;
        namen.forEach(n => {
            if (ort) P.setOrtFuer(n, ort);
            if (abt) P.setAbteilungFuer(n, abt);
        });
        gewaehlt.clear();
        if (window.kpVorratOrdnen) window.kpVorratOrdnen();
        if (window.kpVorratSpeichern) window.kpVorratSpeichern();
        /* stehen bleiben, nicht wegspringen */
        if (anker && anker.offsetParent) window.scrollBy(0, anker.getBoundingClientRect().top - ankerTop);
        else window.scrollTo(0, y);
        markieren();
        const was = namen.length === 1 ? namen[0] : `${namen.length} Sachen`;
        const teile = [ort && `in „${ort}“`, abt && `unter „${P.abteilungsName(abt)}“`].filter(Boolean).join(' und ');
        verwaltung();
        leisteZeigen(`✓ ${was} ${namen.length === 1 ? 'ist' : 'sind'} jetzt ${teile}.`);
    }

    /* Im Umräum-Modus wählt ein Tipp auf die Zeile aus, statt den Haken umzuschalten. */
    bereich.addEventListener('click', e => {
        if (!aktiv) return;
        const row = e.target.closest('.stock-option[data-stock-name]');
        if (!row) return;
        e.preventDefault();
        e.stopPropagation();
        const n = row.dataset.stockName;
        if (gewaehlt.has(n)) gewaehlt.delete(n); else gewaehlt.add(n);
        markieren();
        leisteZeigen();
    }, true);

    new MutationObserver(() => { if (aktiv) markieren(); }).observe(bereich, { childList: true, subtree: true });

    /* ---------- Eigene Abteilungen verwalten (umbenennen, löschen) ---------- */
    const verw = document.createElement('section');
    verw.className = 'stock-sheet abt-verwaltung';
    bereich.parentNode.insertBefore(verw, bereich.nextSibling);
    let bearbeiten = null, fragLoeschen = null, verwHinweis = '';
    function verwaltung() {
        const eigene = P.getEigeneAbteilungen();
        verw.innerHTML = `<h2>Deine Abteilungen</h2>
            <p class="abt-info">${eigene.length ? 'Hier kannst du deine Abteilungen umbenennen oder löschen.' : 'Noch keine eigenen Abteilungen. Leg hier eine an.'} Sachen ordnest du oben über „↔ Mehrere umräumen / einsortieren“ zu. Die anderen Abteilungen (z. B. Kühlregal) benennst du auf der Einkaufsliste um: Laden antippen, dann „↕ Reihenfolge“.</p>
            <div class="abt-neu"><input type="text" data-abt-neu placeholder="z. B. Backzutaten" aria-label="Name der neuen Abteilung" data-schon-da-feld="abt" autocomplete="off"><button type="button" class="abt-ok" data-abt-anlegen>Anlegen</button></div>
            ${window.kpSchonDa && window.kpAbteilungen ? window.kpSchonDa('abt', window.kpAbteilungen().map(P.abteilungsName), 'Abteilungen gibt es') : ''}
            <ul class="abt-liste">${eigene.map((a, i) => bearbeiten === a
                ? `<li><input type="text" value="${esc(a)}" data-abt-name aria-label="Neuer Name für ${esc(a)}"><button type="button" class="abt-ok" data-abt-save="${i}">Speichern</button><button type="button" class="abt-link" data-abt-cancel>Abbrechen</button></li>`
                : fragLoeschen === a
                ? `<li class="abt-frage"><span>„${esc(a)}“ löschen? Die Sachen darin kommen zurück in ihre normale Abteilung.</span><button type="button" class="abt-ok" data-abt-del-ja="${i}">Ja, löschen</button><button type="button" class="abt-link" data-abt-cancel>Nein</button></li>`
                : `<li><span class="abt-n">${esc(a)}</span><button type="button" class="abt-link" data-abt-ren="${i}">Umbenennen</button><button type="button" class="abt-link" data-abt-del="${i}">Löschen</button></li>`).join('')}</ul>
            <p class="abt-hinweis" aria-live="polite">${esc(verwHinweis)}</p>`;
        verwHinweis = '';
        const f = verw.querySelector('[data-abt-name]');
        if (f) { f.focus(); f.select(); }
    }
    function neuOrdnen() {
        const y = window.scrollY;
        if (window.kpVorratOrdnen) window.kpVorratOrdnen();
        window.scrollTo(0, y);
        verwaltung();
    }
    function speichernName(i) {
        const alt = P.getEigeneAbteilungen()[i];
        const neu = verw.querySelector('[data-abt-name]').value.trim();
        if (neu && neu !== alt) {
            if (P.renameAbteilung(alt, neu)) verwHinweis = `✓ „${alt}“ heißt jetzt „${neu}“.`;
            else verwHinweis = `Eine Abteilung „${neu}“ gibt es schon.`;
        }
        bearbeiten = null;
        neuOrdnen();
    }
    verw.addEventListener('click', e => {
        const t = e.target;
        const eigene = P.getEigeneAbteilungen();
        if (t.closest('[data-abt-ren]')) { bearbeiten = eigene[+t.closest('[data-abt-ren]').dataset.abtRen]; fragLoeschen = null; verwaltung(); }
        else if (t.closest('[data-abt-del]')) { fragLoeschen = eigene[+t.closest('[data-abt-del]').dataset.abtDel]; bearbeiten = null; verwaltung(); }
        else if (t.closest('[data-abt-cancel]')) { bearbeiten = null; fragLoeschen = null; verwaltung(); }
        else if (t.closest('[data-abt-save]')) speichernName(+t.closest('[data-abt-save]').dataset.abtSave);
        else if (t.closest('[data-abt-anlegen]')) anlegen();
        else if (t.closest('[data-abt-del-ja]')) {
            const name = eigene[+t.closest('[data-abt-del-ja]').dataset.abtDelJa];
            P.removeAbteilung(name);
            fragLoeschen = null;
            verwHinweis = `✓ „${name}“ ist gelöscht.`;
            neuOrdnen();
        }
    });
    function anlegen() {
        const f = verw.querySelector('[data-abt-neu]');
        const n = f.value.trim();
        if (!n) { f.focus(); return; }
        const vorher = P.getEigeneAbteilungen().length;
        const echt = P.addAbteilung(n);
        verwHinweis = P.getEigeneAbteilungen().length > vorher ? `✓ „${echt}“ ist angelegt.` : `„${P.abteilungsName(echt)}“ gibt es schon.`;
        verwaltung();
    }
    verw.addEventListener('keydown', e => {
        if (e.target.matches('[data-abt-neu]') && e.key === 'Enter') { e.preventDefault(); anlegen(); return; }
        if (!e.target.matches('[data-abt-name]')) return;
        if (e.key === 'Enter') { e.preventDefault(); speichernName(P.getEigeneAbteilungen().indexOf(bearbeiten)); }
        if (e.key === 'Escape') { bearbeiten = null; verwaltung(); }
    });
    verwaltung();
    window.kpAbteilungenVerwalten = verwaltung;

    const st = document.createElement('style');
    st.textContent = `
.um-start{display:flex;justify-content:flex-end;margin:-6px 0 14px}
.um-start-btn{min-height:40px;padding:4px 14px;border:1.5px solid rgba(245,166,35,.55);border-radius:999px;background:#fffaf0;color:var(--orange-dark);font-family:"Architects Daughter",cursive;font-size:1.05rem;cursor:pointer}
.um-modus .um-start-btn{background:var(--orange);border-color:var(--orange);color:#fff}
.um-modus #placeSections .stock-option[data-stock-name]{cursor:pointer;padding-left:44px;position:relative}
.um-modus #placeSections .stock-option[data-stock-name]::before{content:"";position:absolute;left:10px;top:14px;width:24px;height:24px;border:2px solid rgba(245,166,35,.6);border-radius:50%;background:#fff}
.um-modus #placeSections .stock-option.um-an{border-color:var(--orange)!important;background:#fff3dd!important;box-shadow:0 0 0 2px rgba(245,166,35,.45)}
.um-modus #placeSections .stock-option.um-an::before{content:"✓";background:var(--orange);border-color:var(--orange);color:#fff;font-size:.95rem;line-height:22px;text-align:center;font-weight:bold}
.um-modus #placeSections .stock-option .stock-item-check input,.um-modus #placeSections .stock-option .place-line,.um-modus #placeSections .stock-option .remove-stock,.um-modus #placeSections .stock-option .stock-quantity{pointer-events:none}
.um-modus #placeSections .stock-option .stock-item-check input{display:none}
.um-modus #placeSections .stock-option .remove-stock,.um-modus #placeSections .stock-option .place-line.is-compact{opacity:.35}
.um-modus{padding-bottom:260px}
.um-leiste{position:fixed;left:0;right:0;bottom:0;z-index:900;padding:12px 16px 16px;background:var(--card,#fffdf8);border-top:3px solid var(--orange);border-radius:22px 22px 0 0;box-shadow:0 -8px 24px rgba(0,0,0,.15);font-family:"Comfortaa",sans-serif;display:grid;gap:8px;max-width:620px;margin:0 auto}
.um-leiste[hidden]{display:none}
.um-zahl{margin:0;max-width:none;text-align:center;font-size:1rem;color:var(--text)}
.um-zahl b{color:var(--orange-dark)}
.um-feld{display:grid;grid-template-columns:86px minmax(0,1fr);align-items:center;gap:8px;margin:0}
.um-feld span{font-family:"Architects Daughter",cursive;color:var(--orange-dark);font-size:1.08rem}
.um-feld select,.um-neu{height:44px;min-width:0;border:2px solid rgba(245,166,35,.55);border-radius:12px;background:#fff;padding:4px 8px;font:inherit;font-size:1rem}
.um-neu[hidden]{display:none}
.um-reihe{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:12px}
.um-ok{min-height:46px;padding:4px 18px;border:2px solid var(--orange);border-radius:999px;background:var(--orange);color:#fff;font-family:"Architects Daughter",cursive;font-size:1.12rem;cursor:pointer}
.um-ok:disabled,.um-feld select:disabled{opacity:.45}
.abt-verwaltung{margin-top:24px}
.abt-info{margin:4px 0 10px;max-width:none;text-align:left;font-size:.98rem;color:var(--muted)}
.abt-neu{display:flex;flex-wrap:wrap;gap:8px}
.abt-neu input{flex:1 1 180px;min-width:0;height:44px;border:2px solid rgba(245,166,35,.45);border-radius:12px;background:#fff;padding:4px 10px;font:inherit;font-size:1rem}
.abt-liste:empty{display:none}
.abt-liste{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:8px}
.abt-liste li{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;padding:8px 12px;border:1.5px solid rgba(245,166,35,.4);border-radius:14px;background:#fff}
.abt-n{flex:1 1 100%;font-family:"Architects Daughter",cursive;font-size:1.15rem;color:#b06f0c}
.abt-liste input{flex:1 1 160px;min-width:0;height:42px;border:2px solid rgba(245,166,35,.55);border-radius:10px;padding:4px 10px;font:inherit;font-size:1rem}
.abt-frage span{flex:1 1 100%;font-size:.98rem}
.abt-ok{min-height:40px;padding:4px 14px;border:2px solid var(--orange);border-radius:999px;background:var(--orange);color:#fff;font-family:"Architects Daughter",cursive;font-size:1.02rem;cursor:pointer}
.abt-link{border:0;background:none;padding:6px 4px;color:var(--orange-dark);font-family:"Architects Daughter",cursive;font-size:1.02rem;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.abt-hinweis{margin:8px 0 0;max-width:none;text-align:left;color:#3c8d40;font-size:1rem}
.abt-hinweis:empty{display:none}
.um-ende{justify-self:center;border:0;background:none;color:var(--orange-dark);font-family:"Architects Daughter",cursive;font-size:1.05rem;text-decoration:underline;cursor:pointer;padding:2px 8px}`;
    document.head.appendChild(st);
})();
