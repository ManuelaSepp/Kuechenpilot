/*
 * Vorrat-Seite: Wird bei einem Lebensmittel der Haken weggenommen, fragt die App
 * „… nachkaufen?“ – mit Mengenfeld. Ja → eigener Eintrag auf der Einkaufsliste
 * (kuechenpilotEinkauf[Woche].eigene: { text, kat, menge, einheit }).
 * Steht es schon offen auf der Liste, kommt nur ein kurzer Hinweis. Schon Gekauftes zählt nicht als offen.
 * Nutzt die Fenster-Optik aus strichcode.js (.sc-back / .sc-sheet).
 */
(function () {
    const P = window.KPPlaner;
    if (!P) return;
    const esc = P.esc;
    const EINHEITEN = ['Stück', 'Packung', 'g', 'kg', 'ml', 'l', 'Dose', 'Glas', 'Flasche', 'Päckchen', 'Bund'];

    function abteilung(row) {
        if (row.dataset.cat && P.CATEGORY_ORDER.includes(row.dataset.cat)) return row.dataset.cat;
        const sheet = row.closest('.stock-sheet');
        const h = sheet && !sheet.classList.contains('place-sheet') && sheet.querySelector('h2');
        if (h && P.CATEGORY_ORDER.includes(h.textContent.trim())) return h.textContent.trim();
        const c = P.classify(row.dataset.stockName);
        return (c && c.category) || 'Sonstiges';
    }

    function aufDieListe(name, kat, menge, einheit) {
        const woche = P.currentWeek();
        const state = P.getShopState(woche);
        const eintrag = { text: name, kat };
        const m = P.parseNumber(menge);
        if (m !== null && m > 0) { eintrag.menge = m; eintrag.einheit = einheit; }
        P.notizHinzu(woche, state, eintrag);
        P.saveShopState(woche, state);
    }

    let back = null;
    function schliessen() {
        if (back) back.remove();
        back = null;
        document.documentElement.style.overflow = '';
    }

    /* Kurzer Hinweis statt Frage, damit klar ist, warum nicht gefragt wird */
    function schonDrauf(name) {
        schliessen();
        const hinweis = document.createElement('div');
        hinweis.className = 'sc-back';
        hinweis.innerHTML = `<div class="sc-sheet" role="status"><h3>Steht schon auf der <span>Liste</span> ✓</h3><p>„${esc(name)}“ steht schon offen auf deiner Einkaufsliste.</p></div>`;
        back = hinweis;
        document.body.appendChild(hinweis);
        document.documentElement.style.overflow = 'hidden';
        const zu = () => { if (back === hinweis) schliessen(); };
        hinweis.addEventListener('click', zu);
        setTimeout(zu, 2200);
    }

    function fragen(row) {
        const name = row.dataset.stockName;
        const kat = abteilung(row);
        const unitSel = row.querySelector('.stock-unit');
        const vorEinheit = unitSel && unitSel.value ? unitSel.value : 'Stück';
        const einheiten = EINHEITEN.includes(vorEinheit) ? EINHEITEN : [vorEinheit, ...EINHEITEN];
        schliessen();
        back = document.createElement('div');
        back.className = 'sc-back';
        back.innerHTML = `<div class="sc-sheet" role="dialog" aria-modal="true" aria-label="${esc(name)} nachkaufen?">
            <h3>${esc(name)} <span>nachkaufen?</span></h3>
            <p>${row.dataset.aufgebraucht ? `${esc(name)} ist aufgebraucht.` : `Du hast den Haken weggenommen, also ist ${esc(name)} gerade nicht mehr da.`} Soll es auf die Einkaufsliste?</p>
            <div class="sc-field"><label for="nkMenge">Wie viel? <small style="font-family:Comfortaa,sans-serif;color:#777;font-size:.85rem">(freiwillig)</small></label>
                <div class="nk-menge">
                    <input type="text" id="nkMenge" inputmode="decimal" autocomplete="off" placeholder="Menge">
                    <select id="nkEinheit" aria-label="Einheit">${einheiten.map(u => `<option${u === vorEinheit ? ' selected' : ''}>${esc(u)}</option>`).join('')}</select>
                </div>
            </div>
            <div class="sc-act"><button type="button" class="sec" data-nein>Nein</button><button type="button" class="main" data-ja>Ja, auf die Liste</button></div>
        </div>`;
        document.body.appendChild(back);
        document.documentElement.style.overflow = 'hidden';
        back.addEventListener('click', e => { if (e.target === back) schliessen(); });
        back.querySelector('[data-nein]').addEventListener('click', schliessen);
        const ja = () => {
            aufDieListe(name, kat, back.querySelector('#nkMenge').value.trim(), back.querySelector('#nkEinheit').value);
            /* Vorrat gleich mit speichern, damit die Einkaufsliste weiß, dass es fehlt */
            if (window.kpVorratSpeichern) window.kpVorratSpeichern();
            const sheet = back.querySelector('.sc-sheet');
            sheet.innerHTML = `<h3>Steht auf der <span>Liste</span> ✓</h3><p>${esc(name)} kommt auf deine Einkaufsliste.</p>`;
            setTimeout(schliessen, 1400);
        };
        back.querySelector('[data-ja]').addEventListener('click', ja);
        back.querySelector('#nkMenge').addEventListener('keydown', e => { if (e.key === 'Enter') ja(); });
    }

    const st = document.createElement('style');
    st.textContent = `.nk-menge{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:8px}`;
    document.head.appendChild(st);

    /* nur echte Klicks (change), nicht „Alle abwählen“ o. ä. */
    document.addEventListener('change', e => {
        const box = e.target;
        if (!box || box.type !== 'checkbox' || box.checked) return;
        const row = box.closest('.stock-option[data-stock-name]');
        if (!row || !row.closest('#stockForm')) return;
        if (P.stehtAufListe(P.currentWeek(), row.dataset.stockName)) { schonDrauf(row.dataset.stockName); return; }
        fragen(row);
    });
})();
