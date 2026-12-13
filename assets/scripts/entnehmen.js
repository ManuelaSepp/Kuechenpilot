/*
 * Vorrat-Seite: „− Genommen“ neben der Menge. Öffnet ein kleines Fenster
 * „Wie viel hast du genommen?“ mit Schnellknöpfen (1, 2, 200 g, Hälfte, Alles)
 * oder Feld zum Eintippen. Zeigt gleich, was danach noch da ist.
 * Bei 0: Haken weg → dieselbe Frage „… nachkaufen?“ wie sonst (nachkaufen.js).
 * Nutzt die Fenster-Optik aus strichcode.js (.sc-back / .sc-sheet).
 */
(function () {
    const P = window.KPPlaner;
    if (!P) return;
    const esc = P.esc;
    const ZAEHLBAR = ['Stück', 'Packung', 'Dose', 'Glas', 'Flasche', 'Päckchen', 'Portion', 'Bund'];
    /* Umrechnung innerhalb einer Einheiten-Familie */
    const FAMILIE = { g: { g: 1, kg: 1000 }, kg: { g: 1, kg: 1000 }, ml: { ml: 1, l: 1000 }, l: { ml: 1, l: 1000 } };
    const MEHRZAHL = { 'Stück': 'Stück', 'Packung': 'Packungen', 'Dose': 'Dosen', 'Glas': 'Gläser', 'Flasche': 'Flaschen', 'Päckchen': 'Päckchen', 'Portion': 'Portionen', 'Bund': 'Bund' };

    function zahl(n) {
        const r = Math.round(n * 100) / 100;
        return String(r).replace('.', ',');
    }
    function mitEinheit(n, unit) {
        if (ZAEHLBAR.includes(unit)) return `${zahl(n)} ${n === 1 ? unit : (MEHRZAHL[unit] || unit)}`;
        return `${zahl(n)} ${unit}`;
    }

    function vorschlaege(hat, unit) {
        let liste;
        if (ZAEHLBAR.includes(unit) || !unit) liste = [1, 2, 3].map(n => ({ n, label: String(n) }));
        else if (unit === 'g' || unit === 'ml') liste = [50, 100, 200, 250, 500].map(n => ({ n, label: `${n} ${unit}` }));
        else liste = [0.25, 0.5, 1].map(n => ({ n, label: `${zahl(n)} ${unit}` }));
        liste = liste.filter(x => x.n < hat).slice(0, 3);
        if (hat > 1 && !(ZAEHLBAR.includes(unit) && hat <= 3)) liste.push({ n: hat / 2, label: 'Hälfte' });
        liste.push({ n: hat, label: 'Alles' });
        return liste;
    }

    let back = null;
    function schliessen() {
        if (back) back.remove();
        back = null;
        document.documentElement.style.overflow = '';
    }

    function oeffnen(row) {
        const name = row.dataset.stockName;
        const amountInput = row.querySelector('.stock-amount');
        const unit = row.querySelector('.stock-unit').value;
        const hat = P.parseNumber(amountInput.value);
        if (hat === null || hat <= 0) { amountInput.focus(); return; }
        const fam = FAMILIE[unit];
        const einheiten = fam ? Object.keys(fam) : [unit];
        const startEinheit = fam && unit.length > 1 ? Object.keys(fam)[0] : unit; /* kg → lieber in g tippen */

        schliessen();
        back = document.createElement('div');
        back.className = 'sc-back';
        back.innerHTML = `<div class="sc-sheet" role="dialog" aria-modal="true" aria-label="${esc(name)}: etwas genommen">
            <h3>Etwas <span>genommen?</span></h3>
            <p><b>${esc(name)}</b>: Da sind gerade <b>${esc(mitEinheit(hat, unit))}</b>. Wie viel hast du rausgenommen?</p>
            <div class="en-chips">${vorschlaege(hat, unit).map(x => `<button type="button" data-n="${x.n}">${esc(x.label)}</button>`).join('')}</div>
            <div class="sc-field"><label for="enMenge">Oder eintippen</label>
                <div class="nk-menge">
                    <input type="text" id="enMenge" inputmode="decimal" autocomplete="off" placeholder="z. B. ${ZAEHLBAR.includes(unit) ? '1' : '200'}">
                    ${einheiten.length > 1
                        ? `<select id="enEinheit" aria-label="Einheit">${einheiten.map(u => `<option${u === startEinheit ? ' selected' : ''}>${esc(u)}</option>`).join('')}</select>`
                        : `<span class="en-einheit">${esc(unit)}</span>`}
                </div>
            </div>
            <p class="en-rest" aria-live="polite"></p>
            <div class="sc-act"><button type="button" class="sec" data-nein>Abbrechen</button><button type="button" class="main" data-ja disabled>Abbuchen</button></div>
        </div>`;
        document.body.appendChild(back);
        document.documentElement.style.overflow = 'hidden';

        const feld = back.querySelector('#enMenge');
        const einheitSel = back.querySelector('#enEinheit');
        const rest = back.querySelector('.en-rest');
        const ja = back.querySelector('[data-ja]');

        /* genommene Menge in der Einheit des Vorrats */
        function genommen() {
            const n = P.parseNumber(feld.value);
            if (n === null || n <= 0) return null;
            if (!einheitSel) return n;
            return n * fam[einheitSel.value] / fam[unit];
        }
        function zeigen() {
            const g = genommen();
            back.querySelectorAll('.en-chips button').forEach(b => b.classList.toggle('on', g !== null && Math.abs(Number(b.dataset.n) - g) < 1e-9));
            ja.disabled = g === null;
            if (g === null) { rest.innerHTML = ''; return; }
            const r = hat - g;
            rest.innerHTML = r > 1e-9
                ? `Danach noch da: <b>${esc(mitEinheit(Math.round(r * 100) / 100, unit))}</b>`
                : `Danach ist <b>nichts mehr da</b>. Ich frage dich, ob es auf die Einkaufsliste soll.`;
        }

        back.querySelectorAll('.en-chips button').forEach(b => b.addEventListener('click', () => {
            const n = Number(b.dataset.n);
            if (einheitSel) einheitSel.value = unit;
            feld.value = zahl(n);
            zeigen();
        }));
        feld.addEventListener('input', zeigen);
        if (einheitSel) einheitSel.addEventListener('change', zeigen);
        back.addEventListener('click', e => { if (e.target === back) schliessen(); });
        back.querySelector('[data-nein]').addEventListener('click', schliessen);

        function abbuchen() {
            const g = genommen();
            if (g === null) return;
            const r = Math.round((hat - g) * 100) / 100;
            schliessen();
            if (r > 0) {
                amountInput.value = zahl(r);
                if (window.kpVorratSpeichern) window.kpVorratSpeichern();
                meldung(row, `✓ Noch ${mitEinheit(r, unit)} da`);
            } else {
                amountInput.value = '';
                const box = row.querySelector('input[type="checkbox"]');
                row.dataset.aufgebraucht = '1';
                box.checked = false;
                box.dispatchEvent(new Event('change', { bubbles: true })); /* → „nachkaufen?“ */
                delete row.dataset.aufgebraucht;
                if (window.kpVorratSpeichern) window.kpVorratSpeichern();
            }
        }
        ja.addEventListener('click', abbuchen);
        feld.addEventListener('keydown', e => { if (e.key === 'Enter') abbuchen(); });
    }

    function meldung(row, text) {
        const alt = row.querySelector('.en-note');
        if (alt) alt.remove();
        const n = document.createElement('span');
        n.className = 'en-note';
        n.textContent = text;
        row.querySelector('.stock-quantity').appendChild(n);
        setTimeout(() => n.remove(), 2600);
    }

    /* Knopf in jede Mengen-Zeile setzen (auch für später ergänzte Einträge) */
    function knopf(row) {
        const q = row.querySelector('.stock-quantity');
        if (!q || q.querySelector('.en-btn')) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'en-btn';
        b.textContent = '− Genommen';
        b.setAttribute('aria-label', `Von ${row.dataset.stockName} etwas genommen`);
        b.addEventListener('click', () => oeffnen(row));
        q.appendChild(b);
        const input = row.querySelector('.stock-amount');
        const pruefen = () => { const n = P.parseNumber(input.value); b.hidden = !(n > 0); };
        input.addEventListener('input', pruefen);
        pruefen();
    }
    function alleKnoepfe() {
        document.querySelectorAll('#stockForm .stock-option[data-stock-name]').forEach(knopf);
    }

    const st = document.createElement('style');
    st.textContent = `
.stock-option[data-stock-name] .stock-quantity{grid-template-columns:66px 92px auto;align-items:center}
.en-btn{height:38px;padding:0 10px;border:1.5px solid rgba(245,166,35,.55);border-radius:999px;background:#fffaf0;color:var(--orange-dark);font-family:"Architects Daughter",cursive;font-size:.98rem;white-space:nowrap;cursor:pointer;justify-self:start}
.en-btn:hover,.en-btn:focus-visible{background:#fff3dd;border-color:var(--orange);outline:none}
.en-btn[hidden]{display:none}
.en-note{grid-column:1/-1;color:#3c8d40;font-family:"Architects Daughter",cursive;font-size:1rem}
@media (max-width:760px){.stock-option[data-stock-name] .stock-quantity{grid-template-columns:48px minmax(0,1fr) auto;padding-left:26px}.stock-option[data-stock-name] .stock-quantity select{padding:4px 2px 4px 6px}.en-btn{height:38px;padding:0 7px;font-size:.9rem}}
@media (min-width:761px){.stock-option[data-stock-name]{grid-template-columns:minmax(0,1fr) auto auto;align-items:center;column-gap:8px}.stock-option[data-stock-name]>.stock-item-check{grid-column:1;grid-row:1}.stock-option[data-stock-name]>.place-line.is-compact{grid-column:2;grid-row:1}.stock-option[data-stock-name]>.remove-stock{grid-column:3;grid-row:1}.stock-option[data-stock-name]>.stock-quantity{grid-column:1/-1;grid-row:2;padding-left:30px}.stock-option[data-stock-name]>.place-line:not(.is-compact){grid-column:1/-1;grid-row:3}}
.en-chips{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:12px 0 4px}
.en-chips button{min-height:44px;min-width:56px;padding:4px 14px;border:2px solid rgba(245,166,35,.55);border-radius:999px;background:#fff;color:var(--orange-dark);font-family:"Architects Daughter",cursive;font-size:1.12rem;cursor:pointer}
.en-chips button.on{background:var(--orange);border-color:var(--orange);color:#fff}
.en-einheit{display:flex;align-items:center;padding:0 6px;font-size:1rem}
.sc-sheet .en-rest{min-height:1.4em;font-size:1.02rem;color:#3c8d40}
.nk-menge{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:8px}`;
    document.head.appendChild(st);

    alleKnoepfe();
    const form = document.getElementById('stockForm');
    if (form) new MutationObserver(alleKnoepfe).observe(form, { childList: true, subtree: true });
})();
