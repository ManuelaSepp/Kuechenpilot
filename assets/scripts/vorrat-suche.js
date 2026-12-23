/*
 * Vorrat-Seite: Suchfeld „🔍 Was suchst du?“ über der Liste.
 * Zeigt nur passende Lebensmittel, in ihrer Ort-Karte (so sieht man, wo es steht).
 * Leere Orte und Abteilungen werden solange ausgeblendet.
 */
(function () {
    const bereich = document.getElementById('placeSections');
    if (!bereich) return;
    const P = window.KPPlaner;

    const box = document.createElement('div');
    box.className = 'vs-box';
    box.innerHTML = `<label class="vs-feld"><span aria-hidden="true">🔍</span>
            <input type="search" id="vorratSuche" placeholder="Was suchst du?" autocomplete="off" aria-label="Im Vorrat suchen">
            <button type="button" class="vs-weg" aria-label="Suche löschen" hidden>×</button></label>
        <p class="vs-info" aria-live="polite"></p>`;
    bereich.parentNode.insertBefore(box, bereich);
    const feld = box.querySelector('input');
    const weg = box.querySelector('.vs-weg');
    const info = box.querySelector('.vs-info');

    function norm(t) {
        t = String(t || '').toLocaleLowerCase('de').replace(/ß/g, 'ss').replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u');
        return t.normalize ? t.normalize('NFD').replace(/[̀-ͯ]/g, '') : t;
    }

    let laeuft = false;
    function filtern() {
        if (laeuft) return;
        laeuft = true;
        const q = norm(feld.value.trim());
        weg.hidden = !q;
        bereich.querySelectorAll('.place-sheet-new, .ort-alle').forEach(el => { el.hidden = !!q; });
        let treffer = 0;
        const orte = [];
        /* Lebensmittel direkt an einem Ort: Zeilen und Abteilungen ohne Treffer ausblenden */
        const inhaltFiltern = inhalt => {
            let n = 0;
            inhalt.querySelectorAll('.stock-option[data-stock-name]').forEach(row => {
                const ok = !q || norm(row.dataset.stockName).includes(q);
                row.classList.toggle('vs-aus', !ok);
                if (ok) n++;
            });
            inhalt.querySelectorAll('.stock-grid').forEach(grid => {
                const aus = !!q && !grid.querySelector('.stock-option:not(.vs-aus)');
                grid.classList.toggle('vs-aus', aus);
                grid.previousElementSibling.classList.toggle('vs-aus', aus);
            });
            return n;
        };
        bereich.querySelectorAll('.place-sheet').forEach(karte => {
            let inKarte = 0;
            karte.querySelectorAll('.ort-inhalt').forEach(inhalt => {
                const ort = inhalt.closest('.ort-karte');
                const n = inhaltFiltern(inhalt);
                if (ort !== karte) ort.classList.toggle('vs-aus', !!q && !n);
                inKarte += n;
                if (q && n) orte.push(ort.dataset.ort);
            });
            karte.classList.toggle('vs-aus', !!q && !inKarte);
            if (q) treffer += inKarte;
        });
        document.body.classList.toggle('vs-sucht', !!q);
        if (!q) info.textContent = '';
        else if (!treffer) info.textContent = 'Nichts gefunden. Fehlt es? Dann leg es mit „+ Ergänzen“ an einem Ort an.';
        else info.textContent = `${treffer} ${treffer === 1 ? 'Treffer' : 'Treffer'} in: ${orte.join(', ')}`;
        laeuft = false;
    }

    feld.addEventListener('input', filtern);
    feld.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); if (e.key === 'Escape') { feld.value = ''; filtern(); } });
    weg.addEventListener('click', () => { feld.value = ''; filtern(); feld.focus(); });
    /* Liste wird nach „Wohin?“, Ergänzen usw. neu gebaut → Suche wieder anwenden */
    new MutationObserver(() => { if (feld.value.trim()) filtern(); }).observe(bereich, { childList: true, subtree: true });

    const st = document.createElement('style');
    st.textContent = `
.vs-box{margin:0 0 16px}
.vs-feld{display:flex;align-items:center;gap:8px;height:50px;padding:0 6px 0 14px;border:2px solid rgba(245,166,35,.55);border-radius:999px;background:#fff;font-size:1.15rem}
.vs-feld:focus-within{border-color:var(--orange);box-shadow:0 0 0 3px rgba(245,166,35,.15)}
.vs-feld input{flex:1;min-width:0;height:100%;border:0;background:none;font:inherit;font-size:1.05rem;color:var(--text);outline:none}
.vs-feld input::-webkit-search-cancel-button{display:none}
.vs-weg{width:36px;height:36px;border:0;border-radius:50%;background:#fff3dd;color:var(--orange-dark);font-size:1.3rem;cursor:pointer}
.vs-info{margin:8px 4px 0;max-width:none;text-align:left;color:var(--orange-dark);font-family:"Architects Daughter",cursive;font-size:1.08rem;min-height:0}
.vs-info:empty{display:none}
.vs-aus{display:none!important}
.ort-alle[hidden]{display:none}
/* Beim Suchen sind alle Orte mit Treffern offen */
.vs-sucht #placeSections .ort-koerper{display:block}
.vs-sucht #placeSections :is(.ort-griff,.ort-pfeil,.place-empty,.place-save,.ort-direkt){display:none}
.vs-sucht #placeSections .place-tools,.vs-sucht #placeSections .place-head small{display:none}`;
    document.head.appendChild(st);
})();
