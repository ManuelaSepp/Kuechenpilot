/*
 * Vorrat-Seite: „🍳 Gekocht? Zutaten abziehen“.
 * Zutatenliste einfügen (z. B. aus Cookidoo kopiert), die App erkennt Menge + Zutat,
 * sucht sie im Vorrat und zeigt eine Liste zum Prüfen. „Gekocht – abziehen“ verringert
 * die Mengen. Was dabei leer wird, fragt nacheinander „… nachkaufen?“ (nachkaufen.js).
 * Ein Rezept muss dafür nicht angelegt werden.
 * Nutzt die Fenster-Optik aus strichcode.js (.sc-back / .sc-sheet).
 */
(function () {
    const P = window.KPPlaner;
    const ER = window.KPEigeneRezepte;
    if (!P || !ER) return;
    const esc = P.esc;

    /* Löffel & Prisen grob in g/ml umrechnen, wenn der Vorrat in g/ml geführt wird */
    const LOEFFEL = { 'tl': 5, 'el': 15, 'prise': 0.5, 'prisen': 0.5, 'msp.': 0.5 };
    /* g und ml gelten als gleich (bei Sahne, Milch, Joghurt fast gleich) */
    const FAMILIE = { g: 'm', kg: 'm', ml: 'm', l: 'm' };
    const FAKTOR = { g: 1, kg: 1000, ml: 1, l: 1000 };
    /* Zählbare Einheiten, die als gleichwertig gelten */
    const STUECKIG = { '': 'Stück', 'stück': 'Stück', 'stk.': 'Stück', 'stk': 'Stück',
        'pck.': 'Packung', 'packung': 'Packung', 'packungen': 'Packung', 'päckchen': 'Packung',
        'dose': 'Dose', 'dosen': 'Dose', 'glas': 'Glas', 'gläser': 'Glas', 'flasche': 'Flasche', 'bund': 'Bund' };
    /* Diese Zeilen sind keine Zutaten */
    const IGNORIEREN = /^(zutaten|zubereitung|nährwerte|portionen?|\d+\s*(portionen?|stück|personen)|wasser|leitungswasser|eiswürfel)\b/i;

    function zahl(n) {
        const r = n >= 10 ? Math.round(n) : Math.round(n * 100) / 100;
        return String(r).replace('.', ',');
    }

    /* Text → Zeilen. Cookidoo trennt manchmal Menge und Zutat auf zwei Zeilen („200 g“ / „Mehl“). */
    function zeilenZusammen(text) {
        const roh = String(text || '').split(/\r?\n/).map(z => z.replace(/^[-•*▢☐□]\s*/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
        const nurMenge = new RegExp(`^(?:ca\\.\\s*)?[\\d½¼¾⅓⅔][\\d\\s,./½¼¾⅓⅔–-]*\\s*(${ER.EINHEITEN.map(e => e.replace(/\./g, '\\.')).join('|')})?$`, 'i');
        const out = [];
        for (let i = 0; i < roh.length; i++) {
            if (nurMenge.test(roh[i]) && roh[i + 1] && !nurMenge.test(roh[i + 1])) { out.push(`${roh[i]} ${roh[i + 1]}`); i++; }
            else out.push(roh[i]);
        }
        return out.join('\n');
    }

    function erkennen(text) {
        return ER.parseZutaten(zeilenZusammen(text))
            .filter(z => z.name && !IGNORIEREN.test(z.name.trim()) && z.name.length < 90);
    }

    function zeilen() {
        return [...document.querySelectorAll('#stockForm .stock-option[data-stock-name]')]
            .filter(r => r.querySelector('input[type="checkbox"]').checked);
    }

    /* Rezeptmenge in Vorrats-Einheit umrechnen (oder null, wenn es nicht passt) */
    function umrechnen(menge, einheit, vorratEinheit, name) {
        const m = P.parseNumber(menge);
        if (m === null) return null;
        /* „2 Knoblauchzehen“ sind nicht 2 Knollen */
        if (/zehe/i.test(name || '') && !/zehe/i.test(vorratEinheit || '')) return null;
        const e = String(einheit || '').toLowerCase();
        const v = String(vorratEinheit || '');
        if (FAMILIE[e] && FAMILIE[v] && FAMILIE[e] === FAMILIE[v]) return m * FAKTOR[e] / FAKTOR[v];
        if (LOEFFEL[e] !== undefined && FAMILIE[v]) return m * LOEFFEL[e] / FAKTOR[v];
        const s = STUECKIG[e], sv = STUECKIG[v.toLowerCase()];
        if (s && sv && s === sv) return m;
        if (s === 'Stück' && sv) return m; /* „2 Dosen Tomaten“ ohne Einheit erkannt → Stückzahl */
        return null;
    }

    /* Jede erkannte Zutat dem passenden Vorrats-Eintrag zuordnen */
    function zuordnen(zutaten) {
        const rows = zeilen();
        const details = rows.map(r => ({ name: r.dataset.stockName, amount: r.querySelector('.stock-amount').value, unit: r.querySelector('.stock-unit').value, custom: r.dataset.custom === 'true' }));
        const stock = P.getStock(details);
        const treffer = [], fehlt = [];
        zutaten.forEach(z => {
            const teile = P.splitList(z);
            teile.forEach(teil => {
                const cls = P.classify(teil);
                if (!cls) return;
                const found = P.findStock({ name: cls.name, group: cls.group, category: cls.category }, stock);
                if (!found) { if (!fehlt.includes(cls.name)) fehlt.push(cls.name); return; }
                const row = rows[found.index];
                const nimm = teile.length === 1 ? umrechnen(z.menge, z.einheit, found.unit, z.name) : null;
                const alt = treffer.find(t => t.row === row);
                const rezept = z.menge ? [z.menge, z.einheit || teil.replace(/[,(].*$/, '').trim()].join(' ') : '';
                if (alt) {
                    if (nimm !== null) alt.nimm = (alt.nimm || 0) + nimm;
                    if (rezept) alt.rezept += ` + ${rezept}`;
                    return;
                }
                treffer.push({ row, name: found.name, hat: found.amount, unit: found.unit, nimm, rezept: rezept || '' });
            });
        });
        return { treffer, fehlt };
    }

    let back = null, sheet = null;
    function schliessen() {
        if (back) back.remove();
        back = null; sheet = null;
        document.documentElement.style.overflow = '';
    }
    function fenster(html) {
        schliessen();
        back = document.createElement('div');
        back.className = 'sc-back';
        back.innerHTML = `<div class="sc-sheet za-sheet" role="dialog" aria-modal="true" aria-label="Zutaten vom Vorrat abziehen">${html}</div>`;
        sheet = back.firstElementChild;
        document.body.appendChild(back);
        document.documentElement.style.overflow = 'hidden';
        back.addEventListener('click', e => { if (e.target === back) schliessen(); });
        sheet.querySelectorAll('[data-zu]').forEach(b => b.addEventListener('click', schliessen));
    }

    let letzterText = '';
    function schritt1() {
        fenster(`<h3>Gekocht? <span>Zutaten abziehen</span></h3>
            <p>Kopier die Zutatenliste (z. B. aus Cookidoo) und füg sie hier ein. Ich suche alles in deinem Vorrat.</p>
            <textarea id="zaText" rows="9" placeholder="500 g Kartoffeln&#10;1 Zwiebel, halbiert&#10;200 g Sahne&#10;1 TL Salz">${esc(letzterText)}</textarea>
            <p class="za-msg" aria-live="polite"></p>
            <div class="sc-act"><button type="button" class="sec" data-zu>Abbrechen</button><button type="button" class="main" data-weiter>Weiter</button></div>`);
        const feld = sheet.querySelector('#zaText');
        sheet.querySelector('[data-weiter]').addEventListener('click', () => {
            letzterText = feld.value;
            const zutaten = erkennen(feld.value);
            if (!zutaten.length) { sheet.querySelector('.za-msg').textContent = 'Füg zuerst die Zutaten hier ein, eine pro Zeile.'; feld.focus(); return; }
            schritt2(zuordnen(zutaten));
        });
        setTimeout(() => feld.focus(), 50);
    }

    function schritt2({ treffer, fehlt }) {
        const mit = [], ohne = [];
        treffer.forEach((t, i) => ((t.hat !== null && t.hat > 0) ? mit : ohne).push(i));
        const karten = mit.map(i => {
            const t = treffer[i];
            const vorschlag = t.nimm !== null ? zahl(Math.min(t.nimm, t.hat)) : '';
            return `<li class="za-item" data-i="${i}">
                <label class="za-kopf"><input type="checkbox"${vorschlag ? ' checked' : ''}><b>${esc(t.name)}</b>${t.rezept ? `<small>Rezept: ${esc(t.rezept)}</small>` : ''}</label>
                <div class="za-menge"><span>Abziehen</span><input type="text" inputmode="decimal" value="${vorschlag}" placeholder="?" aria-label="${esc(t.name)}: wie viel abziehen"><span>${esc(t.unit)}</span><em>(da: ${esc(zahl(t.hat))} ${esc(t.unit)})</em></div>
            </li>`;
        }).join('');
        const chips = ohne.map(i => `<button type="button" class="za-chip" data-i="${i}" aria-pressed="false">${esc(treffer[i].name)}</button>`).join('');
        fenster(`<h3>Stimmt das <span>so?</span></h3>
            ${mit.length ? `<p>Das ziehe ich von deinem Vorrat ab. Du kannst Mengen ändern oder Haken wegnehmen.</p><ul class="za-liste">${karten}</ul>` : ''}
            ${ohne.length ? `<div class="za-ohne"><b>Ohne Menge im Vorrat</b><p>Die bleiben, wie sie sind. Tipp nur an, was jetzt <b>leer</b> ist:</p><div class="za-chips">${chips}</div></div>` : ''}
            ${fehlt.length ? `<div class="za-fehlt"><b>Nicht im Vorrat</b> (bleibt so): ${fehlt.map(esc).join(', ')}</div>` : ''}
            ${treffer.length ? '' : '<p>Davon habe ich nichts in deinem Vorrat gefunden.</p>'}
            <div class="sc-act"><button type="button" class="sec" data-zurueck>Zurück</button>${treffer.length ? '<button type="button" class="main" data-ab>Jetzt abziehen</button>' : ''}</div>`);
        sheet.querySelector('[data-zurueck]').addEventListener('click', schritt1);
        sheet.querySelectorAll('.za-item').forEach(li => {
            const box = li.querySelector('input[type="checkbox"]');
            const feld = li.querySelector('.za-menge input');
            feld.addEventListener('input', () => { box.checked = P.parseNumber(feld.value) > 0; });
        });
        sheet.querySelectorAll('.za-chip').forEach(c => c.addEventListener('click', () => {
            const an = c.getAttribute('aria-pressed') !== 'true';
            c.setAttribute('aria-pressed', String(an));
            c.textContent = (an ? '✓ ' : '') + treffer[Number(c.dataset.i)].name + (an ? ' ist leer' : '');
        }));
        const ab = sheet.querySelector('[data-ab]');
        if (ab) ab.addEventListener('click', () => abziehen(treffer));
    }

    function abziehen(treffer) {
        const ergebnis = [], leer = [];
        sheet.querySelectorAll('.za-chip[aria-pressed="true"]').forEach(c => {
            const t = treffer[Number(c.dataset.i)];
            leer.push(t.row); ergebnis.push(`${t.name}: leer`);
        });
        sheet.querySelectorAll('.za-item').forEach(li => {
            const t = treffer[Number(li.dataset.i)];
            if (!li.querySelector('input[type="checkbox"]').checked) return;
            const feld = li.querySelector('.za-menge input');
            const amountInput = t.row.querySelector('.stock-amount');
            const n = P.parseNumber(feld.value);
            if (n === null || n <= 0) return;
            const rest = Math.round((t.hat - n) * 100) / 100;
            if (rest > 0) { amountInput.value = zahl(rest); ergebnis.push(`${t.name}: noch ${zahl(rest)} ${t.unit}`); }
            else { amountInput.value = ''; leer.push(t.row); ergebnis.push(`${t.name}: aufgebraucht`); }
        });
        if (window.kpVorratSpeichern) window.kpVorratSpeichern();
        letzterText = '';
        fenster(`<h3>Abgezogen <span>✓</span></h3>
            ${ergebnis.length ? `<ul class="za-fertig">${ergebnis.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : '<p>Es wurde nichts abgezogen.</p>'}
            ${leer.length ? `<p class="sc-note">Gleich frage ich dich, was davon auf die Einkaufsliste soll.</p>` : ''}
            <div class="sc-act"><button type="button" class="main" data-ok>Fertig</button></div>`);
        sheet.querySelector('[data-ok]').addEventListener('click', () => { schliessen(); nacheinanderFragen(leer); });
    }

    /* Leere Sachen: Haken weg → „… nachkaufen?“ (nachkaufen.js), eins nach dem anderen */
    function nacheinanderFragen(rows) {
        const row = rows.shift();
        if (!row) { if (window.kpVorratSpeichern) window.kpVorratSpeichern(); return; }
        const box = row.querySelector('input[type="checkbox"]');
        row.dataset.aufgebraucht = '1';
        box.checked = false;
        box.dispatchEvent(new Event('change', { bubbles: true }));
        delete row.dataset.aufgebraucht;
        if (window.kpVorratSpeichern) window.kpVorratSpeichern();
        const warten = setInterval(() => {
            if (document.querySelector('.sc-back')) return;
            clearInterval(warten);
            nacheinanderFragen(rows);
        }, 250);
    }

    const st = document.createElement('style');
    st.textContent = `
.za-start{display:flex;justify-content:center;width:100%;margin-top:10px;min-height:52px;padding:8px 10px;border:2px solid rgba(245,166,35,.55);border-radius:18px;background:#fff;color:var(--orange-dark);font-family:"Architects Daughter",cursive;font-size:1.15rem;line-height:1.2;cursor:pointer;align-items:center;gap:8px}
.za-start:hover,.za-start:focus-visible{border-color:var(--orange-dark);outline:none}
.za-sheet textarea{width:100%;box-sizing:border-box;border:2px solid rgba(245,166,35,.55);border-radius:14px;background:#fff;padding:10px 12px;font:inherit;font-size:1rem;line-height:1.45;color:inherit;resize:vertical;margin-top:8px}
.za-msg{color:#b4532a!important;min-height:1.2em}
.za-liste{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:8px}
.za-item{border:2px solid rgba(245,166,35,.35);border-radius:14px;padding:8px 10px;background:#fff}
.za-item:has(.za-kopf input:checked){border-color:var(--orange);background:#fffaf0}
.za-kopf{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;cursor:pointer}
.za-kopf input{width:22px;height:22px;accent-color:var(--orange);flex:none}
.za-kopf b{font-family:"Architects Daughter",cursive;font-weight:normal;font-size:1.15rem}
.za-kopf small{flex-basis:100%;padding-left:30px;color:var(--muted,#666);font-size:.82rem}
.za-menge{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding-left:30px;margin-top:6px;font-size:.92rem}
.za-sheet .za-menge input{width:74px;height:40px;padding:4px 8px;border:2px solid rgba(245,166,35,.55);border-radius:10px;font:inherit;font-size:1rem;text-align:right;background:#fff}
.za-menge em{font-style:normal;color:var(--muted,#666);font-size:.85rem}
.za-ohne{margin-top:12px;padding:10px 12px;border:2px solid rgba(245,166,35,.35);border-radius:14px;background:#fff}
.za-ohne>b,.za-fehlt>b{font-family:"Architects Daughter",cursive;font-weight:normal;font-size:1.1rem}
.za-sheet .za-ohne p{text-align:left;font-size:.88rem;margin:2px 0 8px;color:var(--muted,#555)}
.za-chips{display:flex;flex-wrap:wrap;gap:6px}
.za-chip{min-height:38px;padding:4px 12px;border-radius:999px;border:2px solid rgba(245,166,35,.55);background:#fff;font:inherit;font-size:.92rem;color:inherit;cursor:pointer}
.za-chip[aria-pressed="true"]{background:#fde3d6;border-color:#d9663a;color:#a8401c}
.za-fehlt{margin-top:10px;padding:8px 10px;border:2px dashed rgba(0,0,0,.15);border-radius:14px;font-size:.88rem;color:var(--muted,#555);line-height:1.45}
.za-fertig{margin:10px 0 0;padding-left:20px;line-height:1.6}`;
    document.head.appendChild(st);

    /* Knopf unter „📷 Einräumen / Verbraucht“ in der Kopfkachel */
    const ziel = document.querySelector('.welcome-card .card-main');
    if (!ziel) return;
    const knopf = document.createElement('button');
    knopf.type = 'button';
    knopf.className = 'za-start';
    knopf.innerHTML = '🍳 Gekocht? Zutaten abziehen';
    const reihe = ziel.querySelector('.sc-row');
    if (reihe) reihe.insertAdjacentElement('afterend', knopf); else ziel.appendChild(knopf);
    knopf.addEventListener('click', schritt1);

    window.KPZutatenAbziehen = { erkennen, zuordnen, umrechnen };
})();
