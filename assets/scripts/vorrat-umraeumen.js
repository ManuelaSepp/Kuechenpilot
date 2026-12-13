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
            <label class="um-feld"><span>Abteilung</span><select data-abt${aus}><option value="">bleibt</option>${abts.map(a => `<option>${esc(a)}</option>`).join('')}<option value="${NEU}">+ Neue Abteilung …</option></select></label>
            <input type="text" class="um-neu" placeholder="Name der neuen Abteilung" hidden>
            <div class="um-reihe"><button type="button" class="um-ende">Fertig</button><button type="button" class="um-ok" disabled>Übernehmen</button></div>`;
        const ort = leiste.querySelector('[data-ort]'), abt = leiste.querySelector('[data-abt]'), neu = leiste.querySelector('.um-neu'), ok = leiste.querySelector('.um-ok');
        const pruefen = () => {
            neu.hidden = abt.value !== NEU;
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
        const anker = zeilen().find(r => !gewaehlt.has(r.dataset.stockName) && r.getBoundingClientRect().top >= 0);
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
        if (anker && anker.isConnected) window.scrollBy(0, anker.getBoundingClientRect().top - ankerTop);
        else window.scrollTo(0, y);
        markieren();
        const was = namen.length === 1 ? namen[0] : `${namen.length} Sachen`;
        const teile = [ort && `in „${ort}“`, abt && `unter „${abt}“`].filter(Boolean).join(' und ');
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
.um-ende{justify-self:center;border:0;background:none;color:var(--orange-dark);font-family:"Architects Daughter",cursive;font-size:1.05rem;text-decoration:underline;cursor:pointer;padding:2px 8px}`;
    document.head.appendChild(st);
})();
