/*
 * Spracheingabe 🎤 und Vorlesen 🔊 im Küchenpilot.
 * - Neben jedes Textfeld kommt ein kleines Mikrofon. Antippen, sprechen, fertig.
 *   Browser ohne Spracherkennung (z. B. Firefox) bekommen keinen Knopf.
 * - Einkaufsliste: „500 g Hack und 2 Milch“ wird zu zwei Einträgen.
 * - Rezeptseite: „🔊 Vorlesen“ liest die Schritte nacheinander vor (geht auch in Firefox).
 * Felder ohne Mikrofon: data-keine-sprache.
 * Zahlenfelder bekommen nur mit data-sprache="ersetzen" eins; Gesprochenes ersetzt dort den alten Wert.
 */
(function () {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const kannVorlesen = 'speechSynthesis' in window;

    const css = document.createElement('style');
    css.textContent = `
.kp-mic-wrap{position:relative;display:block;min-width:0}
.kp-mic-wrap>input,.kp-mic-wrap>textarea{width:100%;box-sizing:border-box;padding-right:52px!important}
.kp-mic-wrap>button.kp-mic{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:40px!important;height:40px!important;min-height:0!important;margin:0!important;border-radius:50%!important;border:2px solid rgba(245,166,35,.55)!important;background:#fff8ec!important;color:#3d2f22!important;box-shadow:none!important;font-size:1.15rem!important;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0!important;z-index:2}
.kp-mic-wrap>textarea+button.kp-mic{top:8px;transform:none}
.kp-mic-wrap>button.kp-mic.hoert{background:#e8553d!important;border-color:#e8553d!important;color:#fff!important;animation:kpPuls 1.1s ease-in-out infinite}
@keyframes kpPuls{0%,100%{box-shadow:0 0 0 0 rgba(232,85,61,.45)}50%{box-shadow:0 0 0 9px rgba(232,85,61,0)}}
.kp-hoer-blase{position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:9999;max-width:min(92vw,420px);background:#3d2f22;color:#fff;border-radius:22px;padding:12px 18px;font-size:1rem;line-height:1.35;box-shadow:0 8px 24px rgba(0,0,0,.25);text-align:center}
.kp-hoer-blase strong{display:block;font-family:'Architects Daughter',cursive;font-size:1.15rem;color:#ffd08a;margin-bottom:2px}
.kp-hoer-blase em{font-style:normal;opacity:.9}
.kp-vorlesen{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0 12px}
.kp-vorlesen button{font-family:'Architects Daughter',cursive;font-size:1rem;border:2px solid rgba(245,166,35,.6);background:#fff8ec;color:#3d2f22;border-radius:999px;padding:7px 12px;cursor:pointer;white-space:nowrap}
.kp-vorlesen [data-kp-info]{flex-basis:100%}
.kp-vorlesen button.an{background:#f5a623;border-color:#f5a623;color:#fff}
.kp-vorlesen button[hidden]{display:none}
#stepList li.kp-liest{outline:3px solid #f5a623;outline-offset:3px;border-radius:12px;background:#fff3dc}
`;
    document.head.appendChild(css);

    /* ---------- Zuhören ---------- */
    let blase = null, aktiv = null;
    function zeigeBlase(text) {
        if (!blase) { blase = document.createElement('div'); blase.className = 'kp-hoer-blase'; blase.setAttribute('role', 'status'); document.body.appendChild(blase); }
        blase.innerHTML = `<strong>🎤 Ich höre zu …</strong><em>${text ? text.replace(/[<>&]/g, '') : 'Sag einfach, was du brauchst.'}</em>`;
        blase.hidden = false;
    }
    function versteckeBlase() { if (blase) blase.hidden = true; }

    function hoeren(knopf, fertig) {
        if (aktiv) { aktiv.stop(); return; }
        const r = new SR();
        r.lang = 'de-DE';
        r.interimResults = true;
        r.maxAlternatives = 1;
        aktiv = r;
        knopf.classList.add('hoert');
        knopf.setAttribute('aria-label', 'Zuhören beenden');
        zeigeBlase('');
        let endText = '';
        r.onresult = e => {
            let zwischen = '';
            for (let i = e.resultIndex; i < e.results.length; i++) {
                if (e.results[i].isFinal) endText += e.results[i][0].transcript;
                else zwischen += e.results[i][0].transcript;
            }
            zeigeBlase((endText + ' ' + zwischen).trim());
        };
        r.onerror = e => {
            if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
                zeigeBlase('Ich darf das Mikrofon nicht benutzen. Erlaube es oben in der Adresszeile.');
                setTimeout(versteckeBlase, 3500);
            }
        };
        r.onend = () => {
            aktiv = null;
            knopf.classList.remove('hoert');
            knopf.setAttribute('aria-label', 'Sprechen statt tippen');
            versteckeBlase();
            const t = endText.trim();
            if (t) fertig(aufraeumen(t));
        };
        try { r.start(); } catch (err) { aktiv = null; knopf.classList.remove('hoert'); versteckeBlase(); }
    }

    /* Gesprochenes in Küchen-Schreibweise: „500 Gramm“ → „500 g“, „zwei“ → „2“ */
    const ZAHLEN = { ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, zwölf: 12, halbe: 0.5, halben: 0.5 };
    function aufraeumen(t) {
        return t
            .replace(/\b(\d+(?:[.,]\d+)?)\s*(kilogramm|kilo)\b/gi, '$1 kg')
            .replace(/\b(\d+(?:[.,]\d+)?)\s*gramm\b/gi, '$1 g')
            .replace(/\b(\d+(?:[.,]\d+)?)\s*milliliter\b/gi, '$1 ml')
            .replace(/\b(\d+(?:[.,]\d+)?)\s*liter\b/gi, '$1 l')
            .replace(/\b(\d+(?:[.,]\d+)?)\s*esslöffel\b/gi, '$1 EL')
            .replace(/\b(\d+(?:[.,]\d+)?)\s*teelöffel\b/gi, '$1 TL')
            .replace(/\b(\d+(?:[.,]\d+)?)\s*packungen?\b/gi, '$1 Pck.')
            .replace(/(^|[\s,])(ein|eine|einen|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|zwölf)\s+(?=\S)/gi,
                (m, vor, w) => vor + ZAHLEN[w.toLowerCase()] + ' ')
            .trim();
    }

    /* Einkaufsliste: „Hack und 2 Milch, Brot“ → mehrere Einträge */
    function teile(t) {
        return t.split(/\s*(?:,|;|\bund\b|\bdann\b|\bnoch\b)\s*/i).map(s => s.trim()).filter(Boolean);
    }

    function feldPasst(el) {
        if (el.dataset.kpMic || el.hasAttribute('data-keine-sprache') || el.hidden || el.readOnly || el.disabled) return false;
        if (el.tagName === 'TEXTAREA' || el.dataset.sprache) return true;
        return el.tagName === 'INPUT' && /^(text|search)$/.test(el.type) && el.inputMode !== 'decimal' && el.inputMode !== 'numeric';
    }

    function mikrofonDran(el) {
        el.dataset.kpMic = '1';
        const wrap = document.createElement('span');
        wrap.className = 'kp-mic-wrap';
        const st = getComputedStyle(el);
        if (st.flexGrow !== '0') wrap.style.flex = st.flex;
        if (st.gridColumnStart !== 'auto') wrap.style.gridColumn = st.gridColumn;
        const hatFokus = document.activeElement === el;
        el.parentNode.insertBefore(wrap, el);
        wrap.appendChild(el);
        if (hatFokus) el.focus(); /* beim Umhängen geht der Fokus (und am Handy die Tastatur) sonst verloren */
        const knopf = document.createElement('button');
        knopf.type = 'button';
        knopf.className = 'kp-mic';
        knopf.textContent = '🎤';
        knopf.setAttribute('aria-label', 'Sprechen statt tippen');
        wrap.appendChild(knopf);
        knopf.addEventListener('click', () => hoeren(knopf, text => einsetzen(el, text)));
    }

    function einsetzen(el, text) {
        const form = el.form;
        if (el.id === 'ownInput' && form) {
            /* Die Liste baut sich nach jedem Eintrag neu auf, darum das Feld jedes Mal frisch holen */
            teile(text).forEach(teil => {
                const feld = document.getElementById('ownInput');
                if (!feld || !feld.form) return;
                feld.value = teil;
                feld.form.requestSubmit ? feld.form.requestSubmit() : feld.form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            });
            /* Nach dem Sprechen keine Tastatur aufklappen */
            if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
            return;
        }
        if (el.tagName === 'TEXTAREA') {
            const vorher = el.value.replace(/\s+$/, '');
            if (el.id === 'zutaten') {
                el.value = vorher + (vorher ? '\n' : '') + teile(text).join('\n');
            } else if (/^(schritte|tipps|linkNotiz|importText)$/.test(el.id)) {
                const satz = text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.');
                el.value = vorher + (vorher ? '\n' : '') + satz;
            } else {
                /* Listen wie „Mag ich nicht“: mit Komma anhängen */
                el.value = vorher + (vorher ? ', ' : '') + text;
            }
        } else if (el.type === 'search' || el.dataset.sprache === 'ersetzen') {
            el.value = text;
        } else {
            el.value = (el.value.trim() ? el.value.trim() + ' ' : '') + text;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function alleFelder() {
        if (!SR) return;
        document.querySelectorAll('input, textarea').forEach(el => { if (feldPasst(el)) mikrofonDran(el); });
    }

    /* ---------- Vorlesen (Rezeptseite) ---------- */
    let liest = false, schrittNr = 0;
    function stimme() {
        const v = speechSynthesis.getVoices().filter(s => /^de/i.test(s.lang));
        return v.find(s => /female|anna|petra|helena|katja|google/i.test(s.name)) || v[0] || null;
    }
    function lies(liste, i, leiste) {
        const items = [...liste.querySelectorAll('li')];
        items.forEach(li => li.classList.remove('kp-liest'));
        if (i >= items.length) { stopp(leiste); return; }
        schrittNr = i;
        const li = items[i];
        li.classList.add('kp-liest');
        li.scrollIntoView({ block: 'center', behavior: 'smooth' });
        const u = new SpeechSynthesisUtterance(`Schritt ${i + 1}. ${li.textContent.trim()}`);
        u.lang = 'de-DE';
        const s = stimme(); if (s) u.voice = s;
        u.rate = 0.95;
        speechSynthesis.cancel();
        speechSynthesis.speak(u);
        leiste.querySelector('[data-kp-info]').textContent = `Schritt ${i + 1} von ${items.length}`;
    }
    function stopp(leiste) {
        liest = false;
        speechSynthesis.cancel();
        document.querySelectorAll('#stepList li.kp-liest').forEach(li => li.classList.remove('kp-liest'));
        leiste.querySelector('[data-kp-start]').classList.remove('an');
        leiste.querySelector('[data-kp-start]').textContent = '🔊 Vorlesen';
        leiste.querySelectorAll('[data-kp-nav]').forEach(b => { b.hidden = true; });
        leiste.querySelector('[data-kp-info]').textContent = '';
    }
    function vorleseLeiste() {
        if (!kannVorlesen) return;
        const liste = document.getElementById('stepList');
        if (!liste || !liste.querySelector('li') || liste.dataset.kpVorlesen) return;
        liste.dataset.kpVorlesen = '1';
        const leiste = document.createElement('div');
        leiste.className = 'kp-vorlesen';
        leiste.innerHTML = `<button type="button" data-kp-start>🔊 Vorlesen</button>
            <button type="button" data-kp-nav="-1" hidden aria-label="Schritt zurück">◀</button>
            <button type="button" data-kp-nav="1" hidden aria-label="Nächster Schritt">Weiter ▶</button>
            <span data-kp-info style="font-size:.9rem;color:#7a6a58"></span>`;
        liste.parentNode.insertBefore(leiste, liste);
        leiste.addEventListener('click', e => {
            const b = e.target.closest('button'); if (!b) return;
            if (b.hasAttribute('data-kp-start')) {
                if (liest) { stopp(leiste); return; }
                liest = true;
                b.classList.add('an'); b.textContent = '⏹ Stopp';
                leiste.querySelectorAll('[data-kp-nav]').forEach(x => { x.hidden = false; });
                lies(liste, 0, leiste);
            } else if (b.dataset.kpNav) {
                const n = Math.max(0, schrittNr + Number(b.dataset.kpNav));
                lies(liste, n, leiste);
            }
        });
    }

    function alles() { alleFelder(); vorleseLeiste(); }
    let wartet = false;
    new MutationObserver(() => {
        if (wartet) return;
        wartet = true;
        requestAnimationFrame(() => { wartet = false; alles(); });
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', alles); else alles();

    window.KPSprache = { kannHoeren: !!SR, kannVorlesen, aufraeumen, teile };
})();
