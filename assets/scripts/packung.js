/*
 * Vorrat: Standard-Packungsgrößen.
 * - Ein Haken ohne Menge wird mit „1 Packung“ (bzw. Flasche, Becher, Dose …) vorgeschlagen.
 * - Unter der Menge steht „1 Packung = 250 g · ändern“. Eine eigene Größe merkt sich die App
 *   pro Lebensmittel (kuechenpilotPackungen). Gescannte Sachen nehmen die Größe vom Strichcode.
 * Damit rechnet „Gekocht“ richtig ab, ohne dass man Gramm eintippen muss.
 */
(function () {
    'use strict';

    const P = window.KPPlaner;
    if (!P || !P.packungsGroesse) return;

    const zahl = n => String(Math.round(n * 100) / 100).replace('.', ',');

    const css = document.createElement('style');
    css.textContent = `
.pack-info{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin:2px 0 0 30px;font-size:.86rem;color:var(--muted,#8a7a60)}
.pack-info b{color:var(--text,#3b3024);font-weight:600}
.pack-info .pack-link{border:0;background:none;padding:2px 0;color:var(--orange-dark,#c4790f);font:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.pack-info input{width:70px;height:34px;border:2px solid rgba(245,166,35,.45);border-radius:10px;background:#fff;font:inherit;font-size:.92rem;text-align:center;padding:2px 4px;color:var(--text,#3b3024)}
.pack-info select{height:34px;border:2px solid rgba(245,166,35,.45);border-radius:10px;background:#fff;font:inherit;font-size:.92rem;padding:2px 4px;color:var(--text,#3b3024)}
.pack-info .pack-ok{height:34px;padding:0 12px;border:2px solid var(--orange,#f5a623);border-radius:999px;background:#fff3dd;color:var(--orange-dark,#c4790f);font-family:"Architects Daughter",cursive;font-size:1rem;cursor:pointer}
.stock-option.is-inactive .pack-info{display:none}
@media (max-width:760px){.stock-option[data-stock-name]>.pack-info{grid-column:1/-1;grid-row:auto}}`;
    document.head.appendChild(css);

    /* Zählt diese Einheit Packungen (und keine g/ml)? */
    function zaehlt(unit, size) {
        return P.istBehaelter(unit) || (unit === 'Stück' && size && size.unit !== 'Stück');
    }

    function optionSicher(select, wert) {
        if (![...select.options].some(o => o.value === wert)) {
            const o = document.createElement('option');
            o.value = o.textContent = wert;
            select.appendChild(o);
        }
    }

    function zeile(row) {
        const name = row.dataset.stockName;
        const amount = row.querySelector('.stock-amount');
        const unit = row.querySelector('.stock-unit');
        const quantity = row.querySelector('.stock-quantity');
        if (!name || !amount || !unit || !quantity || row.dataset.packung) return;
        row.dataset.packung = '1';

        let size = P.packungsGroesse(name);
        /* Standard vorschlagen: leerer Haken → 1 Packung */
        if (size && !amount.value.trim()) {
            optionSicher(unit, size.art);
            amount.value = '1';
            unit.value = size.art;
        }

        const info = document.createElement('div');
        info.className = 'pack-info';
        quantity.after(info);

        function zeigen() {
            size = P.packungsGroesse(name);
            if (!size || !zaehlt(unit.value, size)) { info.hidden = true; info.innerHTML = ''; return; }
            info.hidden = false;
            info.innerHTML = `<span>1 ${P.esc(unit.value)} = <b>${zahl(size.amount)} ${P.esc(size.unit)}</b></span>
                <button type="button" class="pack-link" aria-label="Packungsgröße für ${P.esc(name)} ändern">ändern</button>`;
            info.querySelector('.pack-link').addEventListener('click', bearbeiten);
        }

        function bearbeiten() {
            info.innerHTML = `<span>1 ${P.esc(unit.value)} =</span>
                <input type="text" inputmode="decimal" autocomplete="off" value="${zahl(size.amount)}" aria-label="Packungsgröße für ${P.esc(name)}">
                <select aria-label="Einheit der Packungsgröße">${['g', 'kg', 'ml', 'l', 'Stück'].map(u => `<option${u === size.unit ? ' selected' : ''}>${u}</option>`).join('')}</select>
                <button type="button" class="pack-ok">Merken</button>`;
            const feld = info.querySelector('input');
            const einheit = info.querySelector('select');
            feld.focus();
            feld.select();
            const merken = () => {
                const n = P.parseNumber(feld.value);
                if (n && n > 0) {
                    const u = einheit.value;
                    const g = u === 'kg' ? { amount: n * 1000, unit: 'g' } : u === 'l' ? { amount: n * 1000, unit: 'ml' } : { amount: n, unit: u };
                    P.setPackungsGroesse(name, g);
                }
                zeigen();
            };
            info.querySelector('.pack-ok').addEventListener('click', merken);
            feld.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); merken(); } });
        }

        unit.addEventListener('change', zeigen);
        zeigen();
    }

    function alle() {
        document.querySelectorAll('.stock-option[data-stock-name]').forEach(zeile);
    }

    alle();
    /* neue Zeilen (Ergänzen, Scannen, Zurückholen) */
    new MutationObserver(alle).observe(document.body, { childList: true, subtree: true });
})();
