/* „Schon da:“ – zeigt beim Anlegen eines neuen Lagerorts oder einer neuen Abteilung,
   was es schon gibt. Beim Tippen wird Passendes orange markiert. */
(function () {
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const klein = s => String(s).trim().toLocaleLowerCase('de');

    /* Liefert das HTML der Liste. id verbindet sie mit dem Eingabefeld (data-schon-da-feld="id"). */
    window.kpSchonDa = function (id, liste, wort) {
        if (!liste || !liste.length) return '';
        return `<div class="schon-da" data-schon-da="${esc(id)}">
            <p class="schon-da-titel">Diese ${esc(wort || 'gibt es')} schon:</p>
            <div class="schon-da-chips">${liste.map(n => `<span class="schon-da-chip" data-n="${esc(klein(n))}">${esc(n)}</span>`).join('')}</div>
            <p class="schon-da-msg" aria-live="polite"></p>
        </div>`;
    };

    function pruefen(feld) {
        const box = document.querySelector(`[data-schon-da="${CSS.escape(feld.dataset.schonDaFeld)}"]`);
        if (!box) return;
        const q = klein(feld.value);
        let gleich = null;
        box.querySelectorAll('.schon-da-chip').forEach(c => {
            const treffer = q.length > 0 && c.dataset.n.includes(q);
            c.classList.toggle('is-treffer', treffer);
            c.style.order = treffer ? -1 : 0;
            if (q && c.dataset.n === q) gleich = c.textContent;
        });
        box.querySelector('.schon-da-msg').textContent = gleich ? `„${gleich}“ gibt es schon.` : '';
    }
    document.addEventListener('input', e => {
        if (e.target.matches && e.target.matches('[data-schon-da-feld]')) pruefen(e.target);
    });

    const st = document.createElement('style');
    st.textContent = `
.schon-da{width:100%;margin:10px 0 0;padding:10px 12px;border-radius:14px;background:rgba(245,166,35,.08)}
.schon-da[hidden]{display:none}
.schon-da-titel{margin:0 0 6px;max-width:none;text-align:left;font-size:.92rem;color:var(--muted,#7a6a55)}
.schon-da-chips{display:flex;flex-wrap:wrap;gap:6px}
.schon-da-chip{display:inline-block;padding:3px 10px;border:1.5px solid rgba(245,166,35,.45);border-radius:999px;background:#fff;color:var(--text,#4a3b2a);font-size:.92rem;line-height:1.35}
.schon-da-chip.is-treffer{background:var(--orange,#f5a623);border-color:var(--orange,#f5a623);color:#fff;font-weight:bold}
.schon-da-msg{margin:6px 0 0;max-width:none;text-align:left;font-size:.95rem;color:var(--orange-dark,#c46d00);min-height:0}
.schon-da-msg:empty{display:none}
.um-leiste .schon-da{margin:0;max-height:132px;overflow:auto}`;
    document.head.appendChild(st);
})();
