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
    start.innerHTML = '<button type="button" class="um-start-btn">↔ Mehrere umräumen</button>';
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

    function leisteZeigen(text) {
        if (!aktiv) { leiste.hidden = true; return; }
        leiste.hidden = false;
        const orte = P.getLagerorte();
        const n = gewaehlt.size;
        leiste.innerHTML = `
            <p class="um-zahl">${text ? esc(text) : (n ? `<b>${n}</b> ausgewählt. Wohin damit?` : 'Tippe an, was zusammen umziehen soll.')}</p>
            <div class="um-reihe">
                <select aria-label="Neuer Ort"${n ? '' : ' disabled'}>${orte.map(o => `<option>${esc(o)}</option>`).join('')}</select>
                <button type="button" class="um-ok"${n ? '' : ' disabled'}>Umräumen</button>
            </div>
            <button type="button" class="um-ende">Fertig</button>`;
        leiste.querySelector('.um-ok').addEventListener('click', umraeumen);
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
        startBtn.textContent = '↔ Mehrere umräumen';
        markieren();
        leisteZeigen();
    }
    startBtn.addEventListener('click', () => aktiv ? beenden() : beginnen());

    function umraeumen() {
        const ort = leiste.querySelector('select').value;
        const namen = [...gewaehlt];
        if (!ort || !namen.length) return;
        /* Anker: erste sichtbare, nicht verschobene Zeile – sie soll danach an derselben Stelle stehen */
        const anker = zeilen().find(r => !gewaehlt.has(r.dataset.stockName) && r.getBoundingClientRect().top >= 0);
        const ankerTop = anker ? anker.getBoundingClientRect().top : 0;
        const y = window.scrollY;
        namen.forEach(n => P.setOrtFuer(n, ort));
        gewaehlt.clear();
        if (window.kpVorratOrdnen) window.kpVorratOrdnen();
        if (window.kpVorratSpeichern) window.kpVorratSpeichern();
        /* stehen bleiben, nicht zum neuen Ort springen */
        if (anker && anker.isConnected) window.scrollBy(0, anker.getBoundingClientRect().top - ankerTop);
        else window.scrollTo(0, y);
        markieren();
        leisteZeigen(namen.length === 1 ? `✓ ${namen[0]} ist jetzt in „${ort}“.` : `✓ ${namen.length} Sachen sind jetzt in „${ort}“.`);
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
.um-modus{padding-bottom:170px}
.um-leiste{position:fixed;left:0;right:0;bottom:0;z-index:900;padding:12px 16px 16px;background:var(--card,#fffdf8);border-top:3px solid var(--orange);border-radius:22px 22px 0 0;box-shadow:0 -8px 24px rgba(0,0,0,.15);font-family:"Comfortaa",sans-serif;display:grid;gap:8px;max-width:620px;margin:0 auto}
.um-leiste[hidden]{display:none}
.um-zahl{margin:0;max-width:none;text-align:center;font-size:1rem;color:var(--text)}
.um-zahl b{color:var(--orange-dark)}
.um-reihe{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px}
.um-reihe select{height:46px;min-width:0;border:2px solid rgba(245,166,35,.55);border-radius:12px;background:#fff;padding:4px 8px;font:inherit;font-size:1rem}
.um-ok{min-height:46px;padding:4px 18px;border:2px solid var(--orange);border-radius:999px;background:var(--orange);color:#fff;font-family:"Architects Daughter",cursive;font-size:1.12rem;cursor:pointer}
.um-ok:disabled,.um-reihe select:disabled{opacity:.45}
.um-ende{justify-self:center;border:0;background:none;color:var(--orange-dark);font-family:"Architects Daughter",cursive;font-size:1.05rem;text-decoration:underline;cursor:pointer;padding:2px 8px}`;
    document.head.appendChild(st);
})();
