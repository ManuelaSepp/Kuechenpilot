/*
 * Strichcode scannen auf der Vorrat-Seite.
 *
 * Seit 08.12.2026 für alle sichtbar (vorher Test mit ?scannen=1).
 *
 * - „📷 Einräumen“: Scan-Runde. Alles nacheinander scannen, gleicher Code = Anzahl +1,
 *   zum Schluss „Alles gescannt?“ mit Wohin?-Vorschlag, dann alles auf einmal in den Vorrat.
 *   Was auf der Einkaufsliste stand, wird dabei abgehakt.
 * - „📷 Verbraucht“: einen Artikel scannen und Menge abbuchen. Letzte Packung → Einkaufsliste?
 *
 * Gemerkte Codes: kuechenpilotStrichcodes { "<code>": { name, menge: { amount, unit } | null, off } }
 *   (wird über die Wolke abgeglichen). Namen kommen aus Open Food Facts oder werden selbst eingetippt.
 * Laufende Scan-Runde: kpScanRunde (nur dieses Gerät).
 */
(function () {
    const FLAG = 'kpScannen';
    const CODES_KEY = 'kuechenpilotStrichcodes';
    const RUNDE_KEY = 'kpScanRunde';
    const FLASH_KEY = 'kpScanMeldung';
    const ZXING_SRC = 'assets/scripts/vendor/zxing.min.js';

    try { localStorage.removeItem(FLAG); } catch (e) { /* alter Test-Merker, nicht mehr nötig */ }

    const P = window.KPPlaner;
    if (!P) return;

    const ZAEHLBAR = ['Stück', 'Packung', 'Dose', 'Glas', 'Flasche', 'Päckchen', 'Portion', 'Tube'];
    const GEWICHT = { g: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], l: ['ml', 1000], cl: ['ml', 10] };

    /* ---------- Speicher ---------- */

    function codes() { return P.readJson(CODES_KEY, {}) || {}; }
    function codeMerken(code, eintrag) { const c = codes(); c[code] = eintrag; P.writeJson(CODES_KEY, c); }
    function runde() { const r = P.readJson(RUNDE_KEY, null); return Array.isArray(r) ? r : []; }
    function rundeSpeichern(r) { if (r.length) P.writeJson(RUNDE_KEY, r); else localStorage.removeItem(RUNDE_KEY); }

    /* ---------- Hilfen ---------- */

    const esc = P.esc;
    const zahl = n => String(Math.round(n * 100) / 100).replace('.', ',');

    function packText(n, menge) {
        const p = n === 1 ? '1 Packung' : `${zahl(n)} Packungen`;
        return menge ? `${p} à ${zahl(menge.amount)} ${menge.unit}` : p;
    }

    /* "500 g", "1,5 l", "6 x 1,5 l" → { amount, unit } in g oder ml (Gesamtmenge der Packung) */
    function mengeAus(text) {
        if (!text) return null;
        const t = String(text).toLowerCase().replace(',', '.');
        const m = t.match(/(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(kg|g|ml|cl|l)\b/);
        if (!m) return null;
        const [base, f] = GEWICHT[m[3]];
        const amount = (m[1] ? Number(m[1]) : 1) * Number(m[2]) * f;
        return amount > 0 ? { amount, unit: base } : null;
    }

    /* Menge (g/ml) in die Einheit eines Vorrat-Eintrags umrechnen, sonst null */
    function inEinheit(menge, unit) {
        if (!menge || !GEWICHT[unit]) return null;
        const [base, f] = GEWICHT[unit];
        return base === menge.unit ? menge.amount / f : null;
    }

    function standardNamen() {
        return [...document.querySelectorAll('input[name="stock"]')].map(i => i.value);
    }

    function alleNamen() {
        const set = new Set(standardNamen());
        (P.getStockDetails() || []).forEach(d => set.add(d.name));
        Object.values(codes()).forEach(c => c && c.name && set.add(c.name));
        return [...set].sort((a, b) => a.localeCompare(b, 'de'));
    }

    /* Bester Name aus dem Vorrat für einen Produktnamen von Open Food Facts.
       Genauere Treffer gewinnen: „Erdnuss Creme“ → Erdnussbutter, nicht Butter.
       Ist ein kurzer Treffer unsicher (z. B. „Butter“ neben „Erdnuss“), bleibt der Originalname. */
    const AUFSTRICH = ['creme', 'butter', 'mus', 'aufstrich'];
    /* Wörter, die aus einem einzelnen Treffer etwas anderes machen (Soja-Joghurt ist kein Joghurt) */
    const STOERWOERTER = new Set(('erdnuss erdnuesse erdnusscreme nuss nuesse haselnuss haselnuesse mandel mandeln cashew pistazie kokos kakao schoko '
        + 'schokolade nougat sesam soja hafer dinkel reis mandeldrink pflanzlich vegan vegane veganer veganes kraeuter knoblauch '
        + 'keks kekse cookies gebaeck waffel waffeln riegel chips eis creme aufstrich '
        + 'peanut peanuts almond almonds nut nuts hazelnut cashew coconut cocoa chocolate oat soy spread cream').split(' '));
    const woerter = t => P.normalize(t).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
    function namenVorschlag(produkt) {
        const w = woerter(produkt);
        if (!w.length) return '';
        const text = ' ' + w.join(' ') + ' ';
        /* zusammengesetzte Wörter: „erdnuss creme“ → erdnusscreme, erdnussbutter, erdnussmus … */
        const zusammen = new Set();
        const mitAufstrich = (x, auchSelbst) => {
            if (auchSelbst) zusammen.add(x);
            const a = AUFSTRICH.find(e => x.length > e.length + 2 && x.endsWith(e));
            if (a) AUFSTRICH.forEach(e => zusammen.add(x.slice(0, -a.length) + e));
        };
        /* ein Wort allein zählt nur mit anderer Endung (sonst wäre „Soja Joghurt“ wieder „Joghurt“) */
        w.forEach((x, i) => { mitAufstrich(x, false); if (w[i + 1]) mitAufstrich(x + w[i + 1], true); });
        let best = '', bestWert = 0;
        alleNamen().forEach(n => {
            const k = woerter(n);
            const kz = k.join('');
            if (kz.length < 3) return;
            let wert = 0;
            if (text.includes(' ' + k.join(' ') + ' ')) {
                /* ein einzelnes Wort ist unsicher, wenn ein Störwort danebensteht */
                const unsicher = k.length === 1 && w.some(x => STOERWOERTER.has(x) && !k[0].includes(x));
                if (!unsicher) wert = kz.length + (k.length > 1 ? 5 : 0);
            }
            if (!wert && k.length === 1 && zusammen.has(kz) && kz.length > 6) wert = kz.length + 5;
            if (wert > bestWert) { best = n; bestWert = wert; }
        });
        return best || produkt;
    }

    function kategorie(name) {
        const c = P.classify(name);
        return (c && c.category) || 'Sonstiges';
    }

    /* Abteilung aus den Kategorien von Open Food Facts (genaueste zuerst), sonst null */
    const ABT = P.CATEGORY_ORDER; /* Speicher-Werte */
    const abtListe = () => P.vorratAbteilungen(); /* zur Auswahl */
    // Obst & Gemüse, Fleisch & Fisch, Wurstwaren, Kühlregal, Brot & Backwaren, Vorratsschrank, Gewürze & Kräuter, Tiefkühl, Sonstiges
    const ABT_REGELN = [
        [/tiefkuehl|tiefgekuehlt|frozen|surgel/, 'Tiefkühl'],
        [/wurst|wuerst|salami|schinken|aufschnitt|sausage|\bham\b|hams|mortadella|bacon|speck|cold cuts|charcuterie|leberwurst|mettwurst/, 'Wurstwaren'],
        [/schokolade|chocolate|suessigkeit|sweets|snack|keks|biscuit|cookie|chips|muesli|cereal|getreideflocken/, 'Vorratsschrank'],
        [/fleisch|\bmeat|gefluegel|poultry|haehnchen|chicken|\bfisch|\bfish|seafood|meeresfruechte/, 'Fleisch & Fisch'],
        [/kaese|cheese|joghurt|yog(h)?urt|quark|\bmilch\b|^milch|milk|butter|sahne|\bcream|dairy|milchprodukt|molkerei|\beier\b|\beggs?\b|tofu|pudding|dessert/, 'Kühlregal'],
        [/\bbrot|bread|backwaren|broetchen|toast|kuchen|cake|baker/, 'Brot & Backwaren'],
        [/gewuerz|spice|kraeuter|herb|condiment|\bsalz\b|\bsalt\b/, 'Gewürze & Kräuter'],
        [/getraenk|beverage|drink|saft|juice|wasser|water|bier|beer|wein|wine/, 'Sonstiges'],
        [/obst|gemuese|fruit|vegetable|salat|salad|kartoffel|potato/, 'Obst & Gemüse'],
        [/nudel|pasta|teigware|reis|rice|konserve|canned|mehl|flour|zucker|sugar|oel|\boil|essig|vinegar|sauce|sosse|huelsenfr|legume|cereal|kaffee|coffee|tee\b|\btea\b|brotaufstrich|spread|honig|honey|marmelade|jam/, 'Vorratsschrank']
    ];
    function abteilungAusOff(sorten) {
        const norm = s => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/-/g, ' ');
        for (let i = sorten.length - 1; i >= 0; i--) {
            const s = norm(sorten[i]);
            const treffer = ABT_REGELN.find(([re]) => re.test(s));
            if (treffer) return treffer[1];
        }
        return null;
    }
    function abteilungFuer(eintrag) {
        const c = (eintrag && eintrag.cat && abtListe().includes(eintrag.cat) && eintrag.cat) || kategorie(eintrag.name);
        return c === 'Vorratsschrank' ? (P.vorratGruppe(eintrag.name) || 'Sonstiges') : c;
    }
    function abteilungsAuswahl(attr, aktuell, label) {
        return `<select ${attr} aria-label="${esc(label)}">${abtListe().map(a => `<option value="${esc(a)}"${a === aktuell ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select>`;
    }

    /* Vorrat-Eintrag zu einem Namen finden (Index in details) */
    /* Nur der genaue Name zählt: „Tee italienische Limone“ ist nicht „schwarzer Tee“.
       Den Namen hat man beim ersten Scannen selbst gewählt (Vorschlag aus dem Vorrat). */
    function findeIndex(details, name) {
        const k = P.normalize(name);
        return details.findIndex(d => P.normalize(d.name) === k);
    }

    function wohinVorschlag(name, cat) {
        return P.getOrtFuer(name) || P.vorschlagOrt(name, cat || kategorie(name));
    }

    /* Ort-Auswahl mit „+ Neuer Ort …“ am Ende */
    const NEU_ORT = '__neu';
    function ortAuswahl(attr, aktuell, label) {
        const orte = P.getLagerorte();
        if (aktuell && !orte.includes(aktuell)) orte.push(aktuell);
        return `<select ${attr} aria-label="${esc(label)}">${orte.map(o => `<option value="${esc(o)}"${o === aktuell ? ' selected' : ''}>${esc(o)}</option>`).join('')}<option value="${NEU_ORT}">+ Neuer Ort …</option></select>`;
    }

    /* Wählt jemand „+ Neuer Ort …“, erscheint direkt darunter ein Feld zum Eintippen.
       gewaehlt(select, ort) wird bei jeder Wahl aufgerufen (auch nach dem Anlegen). */
    function ortWahlBeleben(box, sel, gewaehlt) {
        box.addEventListener('change', e => {
            const s = e.target.closest(sel);
            if (!s) return;
            if (s.value !== NEU_ORT) { s.dataset.vorher = s.value; gewaehlt(s, s.value); return; }
            s.value = s.dataset.vorher || s.options[0].value;
            neuerOrtFeld(s, gewaehlt);
        });
        box.querySelectorAll(sel).forEach(s => { s.dataset.vorher = s.value; });
    }

    function neuerOrtFeld(s, gewaehlt, vorher) {
        const da = sheet.querySelector('.sc-neuort');
        if (da) da.remove();
        const id = 'scNeuOrt' + Date.now();
        const f = document.createElement('div');
        f.className = 'sc-neuort';
        f.innerHTML = `<label for="${id}">Neuer Ort</label>
            <input type="text" id="${id}" data-schon-da-feld="${id}" autocomplete="off" placeholder="z. B. Keller, Speisekammer" value="${esc(vorher || '')}">
            ${window.kpSchonDa ? window.kpSchonDa(id, P.getLagerorte(), 'Orte gibt es') : ''}
            <div class="sc-neuort-act"><button type="button" class="sec" data-nein>Abbrechen</button><button type="button" class="main" data-ja>Anlegen ✓</button></div>`;
        (s.closest('.sc-ortzeile, .sc-wahl, .sc-field') || s).after(f);
        const input = f.querySelector('input');
        input.focus();
        if (vorher) input.dispatchEvent(new Event('input', { bubbles: true }));
        const ja = () => {
            const name = input.value.trim();
            if (!name) { input.focus(); return; }
            /* Gibt es den Ort schon (andere Schreibweise)? Dann den nehmen. */
            const gleich = P.getLagerorte().find(o => P.normalize(o) === P.normalize(name));
            const ort = gleich || name;
            if (!gleich) P.addLagerort(ort);
            /* neuen Ort in allen Auswahlen anbieten */
            sheet.querySelectorAll('select').forEach(x => {
                const neu = x.querySelector(`option[value="${NEU_ORT}"]`);
                if (!neu || [...x.options].some(o => o.value === ort)) return;
                const o = document.createElement('option');
                o.value = ort; o.textContent = ort;
                x.insertBefore(o, neu);
            });
            s.value = ort;
            s.dataset.vorher = ort;
            f.remove();
            gewaehlt(s, ort);
        };
        f.querySelector('[data-ja]').addEventListener('click', ja);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ja(); } });
        f.querySelector('[data-nein]').addEventListener('click', () => f.remove());
    }

    /* ---------- Open Food Facts ---------- */

    async function offHolen(code) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 7000);
        try {
            const felder = 'product_name,product_name_de,abbreviated_product_name,generic_name,generic_name_de,product_name_en,brands,quantity,categories';
            const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${felder}`;
            const r = await fetch(url, { signal: ctrl.signal });
            if (!r.ok) return null;
            const j = await r.json();
            const p = j && j.status === 1 && j.product;
            if (!p) return null;
            const t = v => (v || '').trim();
            /* Sorte: die genaueste Kategorie (steht meist zuletzt), ohne "de:"/"en:" */
            const sorten = t(p.categories).split(',').map(s => s.replace(/^[a-z]{2}:/, '').trim()).filter(Boolean);
            const sorte = sorten.length ? sorten[sorten.length - 1] : '';
            const name = t(p.product_name_de) || t(p.product_name) || t(p.generic_name_de) || t(p.generic_name)
                || t(p.abbreviated_product_name) || t(p.product_name_en) || sorte;
            const marke = t(p.brands).split(',')[0].trim();
            if (!name && !marke) return null;
            return {
                titel: [marke && !name.toLowerCase().includes(marke.toLowerCase()) ? marke : '', name, t(p.quantity)].filter(Boolean).join(' '),
                name: name || marke,
                sorte,
                cat: abteilungAusOff(sorten),
                menge: mengeAus(p.quantity)
            };
        } catch (e) {
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    /* ---------- Kamera ---------- */

    let zxingLaden = null;
    function zxing() {
        if (window.ZXing) return Promise.resolve(window.ZXing);
        if (!zxingLaden) {
            zxingLaden = new Promise((ok, fehler) => {
                const s = document.createElement('script');
                s.src = ZXING_SRC;
                s.onload = () => ok(window.ZXing);
                s.onerror = fehler;
                document.head.appendChild(s);
            });
        }
        return zxingLaden;
    }

    async function leser() {
        if ('BarcodeDetector' in window) {
            try {
                const formate = await window.BarcodeDetector.getSupportedFormats();
                const wollen = ['ean_13', 'ean_8', 'upc_a', 'upc_e'].filter(f => formate.includes(f));
                if (wollen.length) {
                    const d = new window.BarcodeDetector({ formats: wollen });
                    return async quelle => {
                        const r = await d.detect(quelle);
                        return r && r[0] ? r[0].rawValue : null;
                    };
                }
            } catch (e) { /* weiter mit ZXing */ }
        }
        const Z = await zxing();
        const hints = new Map();
        hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E]);
        hints.set(Z.DecodeHintType.TRY_HARDER, true);
        const reader = new Z.MultiFormatReader();
        reader.setHints(hints);
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        return async quelle => {
            const w = quelle.videoWidth || quelle.width, h = quelle.videoHeight || quelle.height;
            if (!w || !h) return null;
            /* nur den mittleren Streifen auswerten (dort ist der Rahmen) – schneller */
            const sh = Math.round(h * 0.5), sy = Math.round((h - sh) / 2);
            canvas.width = w; canvas.height = sh;
            ctx.drawImage(quelle, 0, sy, w, sh, 0, 0, w, sh);
            try {
                const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)));
                return reader.decode(bmp).getText();
            } catch (e) {
                return null;
            }
        };
    }
    window.kpStrichcodeLeser = leser; // für Tests

    const kamera = {
        stream: null, video: null, lesen: null, laeuft: false, timer: null, onCode: null,
        zuletzt: null, zuletztZeit: 0,
        async holen(einfach) {
            return navigator.mediaDevices.getUserMedia({
                video: einfach ? { facingMode: 'environment' } : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
                audio: false
            });
        },
        laeuftStream() {
            return !!this.stream && this.stream.getVideoTracks().some(t => t.readyState === 'live');
        },
        async start(video, onCode, onFehler, versuch) {
            versuch = versuch || 0;
            this.video = video; this.onCode = onCode; this.onFehler = onFehler;
            this.zuletztZeit = Date.now(); // derselbe Code noch im Bild zählt nicht neu
            clearTimeout(this.wache);
            try {
                if (navigator.permissions && navigator.permissions.query) {
                    const st = await navigator.permissions.query({ name: 'camera' }).catch(() => null);
                    if (st && st.state === 'denied') { onFehler({ name: 'NotAllowedError' }); return; }
                }
                if (!this.laeuftStream()) {
                    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
                    this.stream = await this.holen(versuch > 0);
                }
                video.setAttribute('playsinline', '');
                video.setAttribute('autoplay', '');
                video.muted = true;
                video.srcObject = this.stream;
                /* play() hängt auf manchen Handys – nicht darauf warten */
                const p = video.play();
                if (p && p.catch) p.catch(() => {});
                if (!this.lesen) this.lesen = await leser();
            } catch (e) {
                onFehler(e);
                return;
            }
            this.laeuft = true;
            this.schleife();
            /* Wächter: bleibt das Bild schwarz, Kamera einmal neu holen, sonst Hinweis */
            this.wache = setTimeout(() => {
                if (!this.laeuft || this.video !== video || !document.contains(video)) return;
                if (video.videoWidth > 0 && video.readyState >= 2) return;
                if (versuch < 1) {
                    this.stopp();
                    this.start(video, onCode, onFehler, versuch + 1);
                } else {
                    this.stopp();
                    onFehler({ name: 'Schwarz' });
                }
            }, 4000);
        },
        schleife() {
            if (!this.laeuft) return;
            const weiter = () => { if (this.laeuft) this.timer = setTimeout(() => this.schleife(), 180); };
            if (!this.video || this.video.readyState < 2) return weiter();
            this.lesen(this.video).then(code => {
                if (!this.laeuft) return;
                const jetzt = Date.now();
                if (code && /^\d{8,14}$/.test(code)) {
                    /* gleicher Code direkt nochmal: erst zählen, wenn er kurz weg war */
                    if (code === this.zuletzt && jetzt - this.zuletztZeit < 1500) { this.zuletztZeit = jetzt; return weiter(); }
                    this.zuletzt = code; this.zuletztZeit = jetzt;
                    if (navigator.vibrate) navigator.vibrate(60);
                    this.onCode(code);
                } else if (this.zuletzt && jetzt - this.zuletztZeit > 1500) {
                    this.zuletzt = null;
                }
                weiter();
            }).catch(weiter);
        },
        pause() { this.laeuft = false; clearTimeout(this.timer); clearTimeout(this.wache); },
        weiter() { if (!this.laeuft && this.stream) { this.laeuft = true; this.schleife(); } },
        stopp() {
            this.pause();
            if (this.stream) this.stream.getTracks().forEach(t => t.stop());
            this.stream = null; this.zuletzt = null;
            if (this.video) this.video.srcObject = null;
        }
    };

    /* Kamera freigeben, wenn die Seite in den Hintergrund geht; beim Zurückkommen neu starten */
    document.addEventListener('visibilitychange', () => {
        if (!kamera.video || !document.contains(kamera.video)) return;
        if (document.hidden) { const lief = kamera.laeuft; kamera.stopp(); kamera.warAn = lief; }
        else if (kamera.warAn) { kamera.warAn = false; kamera.start(kamera.video, kamera.onCode, kamera.onFehler); }
    });
    window.addEventListener('pagehide', () => kamera.stopp());

    /* ---------- Oberfläche ---------- */

    const css = `
.sc-row{display:flex;gap:10px;margin-top:22px}
.sc-btn{flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;min-height:64px;padding:8px 6px;border:2px solid var(--orange);border-radius:18px;background:#fff3dd;color:var(--orange-dark);font-family:"Architects Daughter",cursive;font-size:1.15rem;line-height:1.15;cursor:pointer}
.sc-btn b{font-size:1.5rem;font-weight:normal}
.sc-btn.alt{background:#fff;border-color:rgba(245,166,35,.55)}
.sc-btn:hover,.sc-btn:focus-visible{border-color:var(--orange-dark);outline:none}
.sc-flash{margin:14px 0 0;padding:10px 12px;border-radius:14px;background:#eef7ec;color:#2f6f33;font-family:"Comfortaa",sans-serif;font-size:.95rem;line-height:1.4;text-align:left}
.sc-back{position:fixed;inset:0;background:rgba(60,40,10,.45);z-index:1000;display:flex;align-items:flex-end;justify-content:center}
.sc-sheet{width:min(100%,560px);max-height:94vh;overflow:auto;background:var(--card,#fffdf8);border-radius:26px 26px 0 0;border-top:3px solid var(--orange);padding:18px 18px 22px;font-family:"Comfortaa",sans-serif;color:var(--text,#333);box-shadow:0 -10px 30px rgba(0,0,0,.18)}
@media (min-width:700px){.sc-back{align-items:center}.sc-sheet{border-radius:26px;border:3px solid var(--orange)}}
.sc-sheet h3{margin:0 0 6px;font-family:"Architects Daughter",cursive;font-weight:normal;font-size:1.55rem;text-align:center}
.sc-sheet h3 span{color:var(--orange-dark)}
.sc-sheet p{margin:6px 0;font-size:.98rem;line-height:1.45;text-align:center;max-width:none}
.sc-cam{position:relative;height:210px;border-radius:20px;overflow:hidden;background:#2f2a25;margin:8px 0 10px}
.sc-cam video{width:100%;height:100%;object-fit:cover;display:block}
.sc-frame{position:absolute;left:28px;right:28px;top:45px;height:115px;border:3px solid #fff;border-radius:14px;box-shadow:0 0 0 999px rgba(0,0,0,.35);pointer-events:none}
.sc-line{position:absolute;left:38px;right:38px;top:102px;height:3px;background:#ff6b3d;box-shadow:0 0 10px #ff6b3d;pointer-events:none}
.sc-camtxt{position:absolute;left:0;right:0;bottom:12px;text-align:center;color:#fff;font-size:.95rem;pointer-events:none}
.sc-toast{position:absolute;left:12px;right:12px;top:10px;padding:6px 10px;border-radius:12px;background:#3c8d40;color:#fff;text-align:center;font-size:.95rem;opacity:0;transition:opacity .2s;pointer-events:none}
.sc-toast.on{opacity:1}
.sc-found{display:flex;gap:12px;align-items:center;background:#fffaf0;border:2px dashed rgba(245,166,35,.55);border-radius:16px;padding:10px 12px;margin:8px 0 12px}
.sc-found .pic{width:48px;height:48px;border-radius:12px;background:#fff3dd;display:flex;align-items:center;justify-content:center;font-size:1.6rem;flex:none}
.sc-found .t{font-size:.95rem;line-height:1.35;min-width:0;overflow-wrap:anywhere}
.sc-found .t small{display:block;color:var(--muted,#555);font-size:.8rem}
.sc-field{margin:10px 0}
.sc-field label{display:block;font-family:"Architects Daughter",cursive;font-size:1.1rem;color:var(--orange-dark);margin-bottom:4px}
.sc-sheet input[type=text],.sc-sheet select{width:100%;height:46px;border:2px solid rgba(245,166,35,.55);border-radius:12px;background:#fff;padding:6px 10px;font:inherit;font-size:1rem;color:inherit}
.sc-qty{display:flex;align-items:center;gap:10px}
.sc-qty button{width:44px;height:44px;flex:none;border-radius:50%;border:2px solid var(--orange);background:#fff3dd;color:var(--orange-dark);font-size:1.4rem;cursor:pointer}
.sc-qty .n{min-width:110px;text-align:center;font-size:1.05rem}
.sc-act{display:flex;gap:10px;margin-top:16px}
.sc-act button{flex:1;min-height:48px;border-radius:999px;font-family:"Architects Daughter",cursive;font-size:1.12rem;border:2px solid var(--orange);cursor:pointer;padding:4px 10px}
.sc-act .main{background:var(--orange);color:#fff}
.sc-act .sec{background:#fff;color:var(--orange-dark)}
.sc-act button:disabled{opacity:.5}
.sc-note{font-size:.85rem!important;color:var(--muted,#555)}
.sc-link{background:none;border:0;padding:2px 0;font:inherit;color:var(--orange-dark);text-decoration:underline;cursor:pointer}
.sc-ok{color:#3c8d40!important}
.sc-chips{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:8px}
.sc-chips button{padding:6px 14px;border-radius:999px;border:2px solid rgba(245,166,35,.55);background:#fff;font:inherit;font-size:.92rem;cursor:pointer;color:inherit}
.sc-chips button.on{background:var(--orange);color:#fff;border-color:var(--orange)}
.sc-lt{font-family:"Architects Daughter",cursive;font-size:1.1rem;color:var(--orange-dark);margin:6px 0 2px}
.sc-list{margin:4px 0 0;padding:0;list-style:none;border-top:2px dashed rgba(245,166,35,.45)}
.sc-list li{display:flex;align-items:center;gap:8px;padding:8px 2px;border-bottom:1px solid rgba(245,166,35,.25);font-size:.95rem}
.sc-list li .nm{flex:1;min-width:0;overflow-wrap:anywhere}
.sc-list li .nm small{display:block;font-size:.78rem;color:#3c8d40}
.sc-list li .anz{font-weight:bold;color:var(--orange-dark);white-space:nowrap}
.sc-list li .mini{width:30px;height:30px;border-radius:50%;border:2px solid rgba(245,166,35,.6);background:#fff;color:var(--orange-dark);font-size:1rem;cursor:pointer;flex:none;padding:0}
.sc-anz{display:flex;align-items:center;gap:4px;flex:none}
.sc-sheet .sc-anz input{width:52px;height:36px;border:2px solid rgba(245,166,35,.55);border-radius:10px;background:#fff;text-align:center;font:inherit;font-size:1rem;font-weight:bold;color:var(--orange-dark);padding:0 2px;-moz-appearance:textfield}
.sc-anz input::-webkit-outer-spin-button,.sc-anz input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.sc-fehler{color:#b3261e!important;font-size:.9rem!important;text-align:left!important;margin:4px 0 0!important}
.sc-sheet input.falsch{border-color:#b3261e}
.sc-code{font-family:monospace;letter-spacing:.06em}
.sc-list.ueber li{flex-wrap:wrap}
.sc-list.ueber .nm{flex:1 1 120px;font-weight:bold}
.sc-list.ueber .sc-wahl{flex:1 1 120px;min-width:0;display:flex;flex-direction:column;gap:2px}
.sc-list.ueber .sc-wahl small{font-family:"Architects Daughter",cursive;font-size:.9rem;color:var(--orange-dark)}
.sc-list.ueber select{width:100%;height:40px;font-size:.92rem;padding:4px 6px}
.sc-leer{color:var(--muted,#555);font-size:.9rem;padding:8px 2px}
.sc-list:not(.ueber) li{flex-wrap:wrap}
.sc-ortzeile{flex:1 1 100%;display:flex;align-items:center;gap:8px;min-width:0}
.sc-ortzeile small{font-family:"Architects Daughter",cursive;font-size:.95rem;color:var(--orange-dark);white-space:nowrap}
.sc-sheet .sc-ortzeile select{flex:1;min-width:0;height:38px;font-size:.92rem;padding:4px 6px}
.sc-gr{display:flex;align-items:center;gap:6px}
.sc-sheet .sc-gr input{width:72px;flex:none;height:38px;border:2px solid rgba(245,166,35,.55);border-radius:10px;background:#fff;text-align:center;font:inherit;font-size:1rem;color:var(--text);padding:0 4px}
.sc-sheet .sc-gr select{flex:none;width:auto;min-width:70px;height:38px;font-size:.92rem;padding:4px 6px}
.sc-gr-gross small{display:none}
.sc-neuort{flex:1 1 100%;margin:6px 0 2px;padding:10px 12px;border:2px dashed rgba(245,166,35,.6);border-radius:14px;background:#fffaf0}
.sc-neuort label{display:block;font-family:"Architects Daughter",cursive;font-size:1.05rem;color:var(--orange-dark);margin-bottom:4px}
.sc-neuort-act{display:flex;gap:8px;margin-top:8px}
.sc-neuort-act button{flex:1;min-height:42px;border-radius:999px;font-family:"Architects Daughter",cursive;font-size:1.05rem;border:2px solid var(--orange);cursor:pointer;padding:2px 8px}
.sc-neuort-act .main{background:var(--orange);color:#fff}
.sc-neuort-act .sec{background:#fff;color:var(--orange-dark)}
.sc-miss{background:#fffaf0;border:2px dashed rgba(245,166,35,.55);border-radius:14px;padding:8px 10px;margin-top:10px}
.sc-miss p{text-align:left!important;margin:0!important}
`;
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);

    /* Knöpfe auf der Vorrat-Seite */
    const ziel = document.querySelector('.welcome-card .card-main');
    if (!ziel) return;
    const reihe = document.createElement('div');
    reihe.className = 'sc-row';
    reihe.innerHTML = '<button type="button" class="sc-btn" data-sc="ein"><b>📷</b>Einräumen</button><button type="button" class="sc-btn alt" data-sc="weg"><b>📷</b>Verbraucht</button>';
    ziel.appendChild(reihe);
    reihe.querySelector('[data-sc="ein"]').addEventListener('click', () => einraeumen());
    reihe.querySelector('[data-sc="weg"]').addEventListener('click', () => verbraucht());

    try {
        const meldung = sessionStorage.getItem(FLASH_KEY);
        if (meldung) {
            sessionStorage.removeItem(FLASH_KEY);
            const p = document.createElement('p');
            p.className = 'sc-flash';
            p.textContent = meldung;
            ziel.appendChild(p);
        }
    } catch (e) { /* egal */ }

    let back = null, sheet = null, geaendert = false;
    function oeffnen() {
        if (!back) {
            back = document.createElement('div');
            back.className = 'sc-back';
            sheet = document.createElement('div');
            sheet.className = 'sc-sheet';
            sheet.setAttribute('role', 'dialog');
            sheet.setAttribute('aria-modal', 'true');
            back.appendChild(sheet);
            back.addEventListener('click', e => { if (e.target === back) schliessen(); });
        }
        document.body.appendChild(back);
        document.documentElement.style.overflow = 'hidden';
    }
    function schliessen(meldung) {
        kamera.stopp();
        if (back) back.remove();
        document.documentElement.style.overflow = '';
        if (meldung || geaendert) {
            try { if (meldung) sessionStorage.setItem(FLASH_KEY, meldung); } catch (e) { /* egal */ }
            location.reload();
        }
    }
    function zeigen(html) { sheet.innerHTML = html; sheet.scrollTop = 0; }
    const $ = sel => sheet.querySelector(sel);

    function kameraHtml(text) {
        return `<div class="sc-cam"><video muted playsinline></video><div class="sc-frame"></div><div class="sc-line"></div><div class="sc-camtxt">${esc(text)}</div><div class="sc-toast"></div></div>`;
    }
    function kameraFehler(e) {
        const cam = $('.sc-cam');
        if (!cam) return;
        const grund = e && e.name === 'NotAllowedError'
            ? 'Die Kamera ist für den Küchenpilot nicht erlaubt. Im Browser: oben auf das Schloss tippen und die Kamera erlauben. Als App auf dem Startbildschirm: in den Handy-Einstellungen unter Apps beim Browser (z. B. Samsung Internet) die Kamera erlauben. Oder tippe die Zahlen unter dem Strichcode ein.'
            : e && (e.name === 'Schwarz' || e.name === 'NotReadableError' || e.name === 'AbortError')
                ? 'Die Kamera bleibt schwarz. Meist benutzt gerade etwas anderes die Kamera, zum Beispiel der Küchenpilot in einem zweiten Tab oder die Kamera-App. Schließ das und versuch es nochmal.'
                : 'Die Kamera lässt sich hier nicht öffnen. Tippe die Zahlen unter dem Strichcode ein.';
        const video = cam.querySelector('video');
        const box = document.createElement('div');
        box.className = 'sc-miss';
        box.innerHTML = `<p>${esc(grund)}</p><div class="sc-act"><button type="button" class="sec" data-neu>Kamera neu starten</button></div>`;
        cam.style.display = 'none';
        cam.after(box);
        box.querySelector('[data-neu]').addEventListener('click', () => {
            box.remove();
            cam.style.display = '';
            kamera.stopp();
            kamera.start(video, kamera.onCode, kameraFehler);
        });
    }
    function toast(text) {
        const t = $('.sc-toast');
        if (!t) return;
        t.textContent = text;
        t.classList.add('on');
        clearTimeout(toast.t);
        toast.t = setTimeout(() => t.classList.remove('on'), 1600);
    }

    /* Zahlen selbst eintippen (wenn die Kamera nicht will) */
    /* Prüfziffer von EAN-8, EAN-13, UPC-A (12) und GTIN-14 */
    function pruefzifferOk(code) {
        if (![8, 12, 13, 14].includes(code.length)) return false;
        const z = code.split('').map(Number);
        const letzte = z.pop();
        let summe = 0;
        z.reverse().forEach((d, i) => { summe += d * (i % 2 === 0 ? 3 : 1); });
        return (10 - (summe % 10)) % 10 === letzte;
    }

    function eintippen(weiter, zurueck, vorher) {
        kamera.pause();
        zeigen(`<h3>Zahlen <span>eintippen</span></h3>
            <p>Die Zahlen stehen direkt unter den Strichen. Mit ⌫ auf der Tastatur kannst du jederzeit korrigieren.</p>
            <div class="sc-field"><input type="text" class="sc-code" inputmode="numeric" autocomplete="off" placeholder="z. B. 4006381333931" value="${esc(vorher || '')}" data-code>
            <p class="sc-fehler" data-fehler hidden></p></div>
            <div class="sc-act"><button type="button" class="sec" data-zurueck>Zurück</button><button type="button" class="main" data-ok>Weiter →</button></div>`);
        const input = $('[data-code]');
        const fehler = $('[data-fehler]');
        input.focus();
        let gewarnt = '';
        const melden = text => { fehler.textContent = text; fehler.hidden = !text; input.classList.toggle('falsch', !!text); };
        input.addEventListener('input', () => { if (!fehler.hidden) melden(''); });
        const ok = () => {
            const code = input.value.replace(/\D/g, '');
            if (code.length < 8) {
                melden(`Das sind erst ${code.length} Zahlen. Ein Strichcode hat meistens 13 (manchmal 8).`);
                input.focus(); return;
            }
            /* Prüfziffer falsch → einmal warnen; wer trotzdem nochmal tippt, kommt weiter */
            if (!pruefzifferOk(code) && gewarnt !== code) {
                gewarnt = code;
                melden('Da stimmt wohl eine Zahl nicht. Bitte vergleiche nochmal mit der Packung. Passt alles? Dann tippe nochmal auf „Weiter“.');
                input.focus(); return;
            }
            weiter(code, true);
        };
        $('[data-ok]').addEventListener('click', ok);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
        $('[data-zurueck]').addEventListener('click', zurueck);
    }

    /* Unbekannter Code: bei Open Food Facts nachsehen, dann Namen bestätigen lassen */
    async function codeLernen(code, titel, fertig, abbrechen, korrigieren, mitOrt) {
        zeigen(`<h3>Moment …</h3><p>Ich schaue nach, was das ist.</p>`);
        const off = await offHolen(code);
        let vorschlag = off ? namenVorschlag(off.name) : '';
        if (off && off.sorte && vorschlag === off.name) { const s = namenVorschlag(off.sorte); if (s !== off.sorte) vorschlag = s; }
        zeigen(`<h3>${off ? 'Gefunden! 🎉' : `Den kenne ich <span>noch nicht</span>`}</h3>
            <div class="sc-found"><div class="pic">${off ? '🛒' : '❓'}</div><div class="t">${off ? esc(off.titel) : `Strichcode <span class="sc-code">${esc(code)}</span>`}<small>${off ? 'aus der freien Datenbank Open Food Facts' : 'steht nicht in Open Food Facts (passiert bei kleinen Marken)'}</small></div></div>
            ${korrigieren ? `<p class="sc-note">${off ? 'Ist das nicht dein Produkt?' : 'Vertippt?'} <button type="button" class="sc-link" data-korr>✏️ Zahlen korrigieren</button></p>` : ''}
            <div class="sc-field"><label for="scName">${off ? 'Heißt bei dir' : 'Was ist das?'}</label>
            <input type="text" id="scName" list="scNamen" autocomplete="off" value="${esc(vorschlag)}" placeholder="z. B. Bergkäse"></div>
            <div class="sc-field"><label for="scGr">📦 Packungsgröße</label><span class="sc-gr sc-gr-gross">${groesseEingabe('id="scGr"', groesseVorschlag(vorschlag, off && off.menge), 'Packungsgröße')}</span></div>
            <div class="sc-field"><label for="scAbt">Abteilung</label>${abteilungsAuswahl('id="scAbt"', (off && off.cat) || kategorie(vorschlag || ''), 'Abteilung')}</div>
            ${mitOrt ? `<div class="sc-field"><label for="scOrt">📍 Wohin?</label>${ortAuswahl('id="scOrt"', wohinVorschlag(vorschlag || '', (off && off.cat) || kategorie(vorschlag || '')), 'Wohin räumst du das?')}</div>` : ''}
            <datalist id="scNamen">${alleNamen().map(n => `<option value="${esc(n)}">`).join('')}</datalist>
            <p class="sc-note">Ich merke mir den Code. Beim nächsten Mal weiß ich es sofort.</p>
            <div class="sc-act"><button type="button" class="sec" data-ab>${esc(titel)}</button><button type="button" class="main" data-ok>Weiter →</button></div>`);
        const input = $('#scName');
        const abt = $('#scAbt');
        const gr = $('#scGr'), grE = $('#scGrE');
        let grSelbst = !!(off && off.menge);
        gr.addEventListener('change', () => { grSelbst = true; });
        grE.addEventListener('change', () => { grSelbst = true; });
        const ortSel = $('#scOrt');
        let abtSelbst = false, ortSelbst = false;
        const ortVorschlagen = () => {
            if (ortSel && !ortSelbst) ortSel.value = wohinVorschlag(input.value.trim(), abt.value);
            if (ortSel) ortSel.dataset.vorher = ortSel.value;
        };
        abt.addEventListener('change', () => { abtSelbst = true; ortVorschlagen(); });
        if (ortSel) ortWahlBeleben(sheet, '#scOrt', () => { ortSelbst = true; });
        /* Name geändert → Abteilung und Ort neu vorschlagen, solange sie nicht selbst gewählt wurden */
        input.addEventListener('change', () => {
            if (!abtSelbst) {
                const c = P.classify(input.value.trim());
                if (off && off.cat) abt.value = off.cat;
                else {
                    const k = kategorie(input.value.trim());
                    if (k && [...abt.options].some(o => o.value === k)) abt.value = k;
                    else if (c && c.category && [...abt.options].some(o => o.value === c.category)) abt.value = c.category;
                }
            }
            ortVorschlagen();
            if (!grSelbst) {
                const g = groesseVorschlag(input.value.trim(), null);
                gr.value = g ? zahl(g.amount) : '';
                if (g) grE.value = g.unit;
            }
        });
        const ok = () => {
            const name = input.value.trim();
            if (!name) { input.focus(); return; }
            const eintrag = { name, cat: abt.value, menge: groesseLesen(gr.value, grE.value), off: off ? off.titel : '' };
            codeMerken(code, eintrag);
            fertig(eintrag, ortSel && ortSelbst ? ortSel.value : null);
        };
        $('[data-ok]').addEventListener('click', ok);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
        $('[data-ab]').addEventListener('click', abbrechen);
        if (korrigieren) $('[data-korr]').addEventListener('click', () => korrigieren(code));
    }

    /* ---------- Einkaufsliste ---------- */

    function einkaufOffen() {
        if (!P.buildShoppingList) return { woche: null, state: null, offen: [] };
        const woche = P.currentWeek();
        let items = [];
        try { items = P.buildShoppingList(woche).items || []; } catch (e) { items = []; }
        const state = P.getShopState(woche);
        const offen = items
            .filter(i => !(i.stock && !i.remaining && !state.dochKaufen.includes(i.key)) && !state.habeIch.includes(i.key))
            .map(i => ({ key: i.key, name: i.name }));
        state.eigene.forEach((e, i) => {
            const text = typeof e === 'string' ? e : e.text;
            offen.push({ key: `eigen:${i}:${P.normalize(text)}`, name: text });
        });
        return { woche, state, offen: offen.filter(i => !state.gekauft.includes(i.key)) };
    }

    function passtZu(name, eintragName) {
        const a = P.normalize(name), b = P.normalize(eintragName);
        if (a === b) return true;
        const ca = P.classify(name), cb = P.classify(eintragName);
        return !!(ca && cb && ca.name === cb.name);
    }

    /* ---------- Einräumen: Scan-Runde ---------- */

    function einraeumen() {
        oeffnen();
        scanRunde();
    }

    function anzahlFeld(x, i) {
        return `<span class="sc-anz"><button type="button" class="mini" data-minus="${i}" aria-label="${esc(x.name)} einmal weniger">−</button>
            <input type="number" inputmode="numeric" min="0" max="99" value="${x.anzahl}" data-anz="${i}" aria-label="Anzahl ${esc(x.name)}">
            <button type="button" class="mini" data-plus="${i}" aria-label="${esc(x.name)} einmal mehr">+</button></span>`;
    }

    /* Packungsgröße: vom Strichcode (Open Food Facts) oder Standard, gleich beim Scannen änderbar */
    function groesseVorschlag(name, menge) {
        if (menge && menge.amount > 0) return menge;
        const std = P.standardPackung ? P.standardPackung(name || '') : null;
        return std ? { amount: std.amount, unit: std.unit } : null;
    }

    function groesseEingabe(attrs, g, label) {
        const u = g ? g.unit : 'g';
        return `<input type="text" inputmode="decimal" autocomplete="off" ${attrs} value="${g ? zahl(g.amount) : ''}" placeholder="?" aria-label="${esc(label)}">
            <select ${attrs.replace('data-gr=', 'data-gre=').replace('id="scGr"', 'id="scGrE"')} aria-label="Einheit ${esc(label)}">${['g', 'ml', 'Stück'].map(e => `<option${e === u ? ' selected' : ''}>${e}</option>`).join('')}</select>`;
    }

    /* "1,5" + "kg" usw. → { amount, unit } in g/ml/Stück oder null */
    function groesseLesen(wert, einheit) {
        const n = P.parseNumber(String(wert || '').replace(/[^\d,.\/½¼¾]/g, ''));
        return n && n > 0 ? { amount: n, unit: einheit || 'g' } : null;
    }

    function groesseFeld(x, i) {
        return `<span class="sc-ortzeile sc-gr"><small>📦 Packung à</small>${groesseEingabe(`data-gr="${i}"`, groesseVorschlag(x.name, x.menge), `Packungsgröße ${x.name}`)}</span>`;
    }

    /* Geänderte Packungsgröße in der Runde und beim Strichcode merken */
    function groesseSteuern(box, lokal) {
        box.addEventListener('focusin', e => { if (e.target.matches('[data-gr]')) e.target.select(); });
        box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-gr]')) e.target.blur(); });
        box.addEventListener('change', e => {
            const f = e.target.closest('[data-gr], [data-gre]');
            if (!f) return;
            const i = Number(f.dataset.gr !== undefined ? f.dataset.gr : f.dataset.gre);
            const zahlFeld = box.querySelector(`[data-gr="${i}"]`);
            const einheit = box.querySelector(`[data-gre="${i}"]`);
            const menge = groesseLesen(zahlFeld && zahlFeld.value, einheit && einheit.value);
            const r = runde();
            if (!r[i]) return;
            r[i].menge = menge;
            rundeSpeichern(r);
            if (lokal && lokal[i]) lokal[i].menge = menge;
            if (r[i].code) {
                const c = codes();
                if (c[r[i].code]) { c[r[i].code].menge = menge; P.writeJson(CODES_KEY, c); }
            }
        });
    }

    /* −, + und selbst eingetippte Anzahl; 0 nimmt es aus der Liste */
    function anzahlSteuern(box, neuZeichnen) {
        const setzen = (i, n) => {
            const r = runde();
            if (!r[i]) return;
            n = Math.max(0, Math.min(99, Math.round(n) || 0));
            if (n === 0) r.splice(i, 1); else r[i].anzahl = n;
            rundeSpeichern(r);
            neuZeichnen();
        };
        box.addEventListener('click', e => {
            const m = e.target.closest('[data-minus]'), p = e.target.closest('[data-plus]');
            if (m) setzen(Number(m.dataset.minus), runde()[Number(m.dataset.minus)].anzahl - 1);
            if (p) setzen(Number(p.dataset.plus), runde()[Number(p.dataset.plus)].anzahl + 1);
        });
        box.addEventListener('focusin', e => { if (e.target.matches('[data-anz]')) e.target.select(); });
        box.addEventListener('change', e => {
            const f = e.target.closest('[data-anz]');
            if (f) setzen(Number(f.dataset.anz), Number(f.value));
        });
        box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-anz]')) e.target.blur(); });
    }

    function rundeListe() {
        const r = runde();
        const offen = einkaufOffen().offen;
        if (!r.length) return '<div class="sc-leer">Noch nichts gescannt.</div>';
        return '<ul class="sc-list">' + r.map((x, i) => {
            const liste = offen.some(o => passtZu(x.name, o.name));
            const ort = x.ort || wohinVorschlag(x.name, x.cat);
            return `<li><span class="nm">${esc(x.name)}${liste ? '<small>✓ stand auf der Einkaufsliste</small>' : ''}</span>
                ${anzahlFeld(x, i)}
                ${groesseFeld(x, i)}
                <span class="sc-ortzeile"><small>📍 Wohin?</small>${ortAuswahl(`data-rort="${i}"`, ort, `Wohin mit ${x.name}?`)}</span></li>`;
        }).join('') + '</ul>';
    }

    function scanRunde() {
        const summe = () => runde().reduce((s, x) => s + x.anzahl, 0);
        zeigen(`<h3>📷 <span>Einräumen</span></h3>
            ${kameraHtml('Scanne alles nacheinander')}
            <div class="sc-lt">Gerade gescannt (<span data-summe>${summe()}</span>)</div>
            <div data-liste>${rundeListe()}</div>
            <div class="sc-act"><button type="button" class="sec" data-tippen>Zahlen eintippen</button><button type="button" class="main" data-fertig>Fertig ✓</button></div>
            <div class="sc-act"><button type="button" class="sec" data-zu>Abbrechen</button></div>`);
        const ortGewaehlt = (s, ort) => {
            const r = runde();
            const x = r[Number(s.dataset.rort)];
            if (!x) return;
            x.ort = ort;
            rundeSpeichern(r);
        };
        const neuZeichnen = () => {
            /* ein offenes „Neuer Ort“-Feld beim Neuzeichnen nicht verlieren */
            const offen = $('[data-liste] .sc-neuort');
            let merk = null;
            if (offen) {
                const li = offen.closest('li');
                const s = li && li.querySelector('[data-rort]');
                const x = s && runde()[Number(s.dataset.rort)];
                merk = x ? { key: x.code || x.name, wert: offen.querySelector('input').value } : null;
            }
            $('[data-liste]').innerHTML = rundeListe();
            $('[data-summe]').textContent = summe();
            $('[data-liste]').querySelectorAll('[data-rort]').forEach(s => { s.dataset.vorher = s.value; });
            if (merk) {
                const i = runde().findIndex(x => (x.code || x.name) === merk.key);
                const s = i >= 0 && $(`[data-rort="${i}"]`);
                if (s) neuerOrtFeld(s, ortGewaehlt, merk.wert);
            }
        };
        anzahlSteuern($('[data-liste]'), neuZeichnen);
        groesseSteuern($('[data-liste]'));
        ortWahlBeleben($('[data-liste]'), '[data-rort]', ortGewaehlt);
        const hinzu = (code, eintrag, ort) => {
            const r = runde();
            const da = r.find(x => x.code === code) || r.find(x => P.normalize(x.name) === P.normalize(eintrag.name));
            if (da) { da.anzahl += 1; if (ort) da.ort = ort; }
            else {
                const neu = { code, name: eintrag.name, cat: abteilungFuer(eintrag), menge: eintrag.menge || null, anzahl: 1 };
                if (ort) neu.ort = ort;
                r.unshift(neu);
            }
            rundeSpeichern(r);
        };
        const gefunden = (code, getippt) => {
            const eintrag = codes()[code];
            if (eintrag) {
                hinzu(code, eintrag);
                if (getippt) { scanRunde(); toast(`✓ ${eintrag.name}`); return; }
                neuZeichnen();
                const n = runde().find(x => x.code === code || P.normalize(x.name) === P.normalize(eintrag.name));
                toast(`✓ ${eintrag.name}${n && n.anzahl > 1 ? ` (${n.anzahl}×)` : ''}`);
                return;
            }
            kamera.pause();
            codeLernen(code, 'Überspringen', (e, ort) => { hinzu(code, e, ort); scanRunde(); }, () => scanRunde(),
                getippt ? c => eintippen(gefunden, () => scanRunde(), c) : null, true);
        };
        $('[data-tippen]').addEventListener('click', () => eintippen(gefunden, () => scanRunde()));
        $('[data-fertig]').addEventListener('click', () => { kamera.pause(); uebersicht(); });
        $('[data-zu]').addEventListener('click', () => schliessen());
        kamera.start($('.sc-cam video'), gefunden, kameraFehler);
    }

    function uebersicht() {
        const r = runde();
        const ek = einkaufOffen();
        const rest = ek.offen.filter(o => !r.some(x => passtZu(x.name, o.name)));
        zeigen(`<h3>Alles <span>gescannt?</span></h3>
            ${r.length ? `<p>Hier ist dein Einkauf. Passt eine Abteilung oder ein Ort nicht, wähle einfach einen anderen.</p>
            <ul class="sc-list ueber">${r.map((x, i) => {
                const cat = x.cat || kategorie(x.name);
                const vor = x.ort || wohinVorschlag(x.name, cat);
                return `<li><span class="nm">${esc(x.name)}</span>${anzahlFeld(x, i)}
                    ${groesseFeld(x, i)}
                    <span class="sc-wahl"><small>Abteilung</small>${abteilungsAuswahl(`data-abt="${i}"`, cat, `Abteilung für ${x.name}`)}</span>
                    <span class="sc-wahl"><small>Wohin?</small>${ortAuswahl(`data-ort="${i}"`, vor, `Wohin mit ${x.name}?`)}</span></li>`;
            }).join('')}</ul>` : '<p>Du hast noch nichts gescannt.</p>'}
            ${rest.length && r.length ? `<div class="sc-miss"><p>Auf der Einkaufsliste steht noch: <b>${rest.map(o => esc(o.name)).join(', ')}</b>. Das bleibt dort stehen.</p></div>` : ''}
            <div class="sc-act"><button type="button" class="sec" data-weiter>Weiter scannen</button><button type="button" class="main" data-ein${r.length ? '' : ' disabled'}>Einräumen ✓</button></div>
            ${r.length ? '<div class="sc-act"><button type="button" class="sec" data-verwerfen>Alles verwerfen</button></div>' : ''}`);
        $('[data-weiter]').addEventListener('click', () => scanRunde());
        const liste = sheet.querySelector('.sc-list.ueber');
        if (liste) anzahlSteuern(liste, () => {
            const neu = runde();
            if (neu.length !== r.length) return uebersicht();
            neu.forEach((x, i) => {
                r[i].anzahl = x.anzahl;
                const f = sheet.querySelector(`[data-anz="${i}"]`);
                if (f) f.value = x.anzahl;
            });
        });
        if (liste) groesseSteuern(liste, r);
        if (liste) ortWahlBeleben(liste, '[data-ort]', (s, ort) => {
            const i = Number(s.dataset.ort);
            const neu = runde();
            if (neu[i]) { neu[i].ort = ort; rundeSpeichern(neu); }
            r[i].ort = ort;
        });
        sheet.querySelectorAll('[data-abt]').forEach(s => s.addEventListener('change', () => {
            const i = s.dataset.abt;
            const ort = sheet.querySelector(`[data-ort="${i}"]`);
            if (ort && !r[i].ort && !P.getOrtFuer(r[i].name)) { ort.value = P.vorschlagOrt(r[i].name, s.value); ort.dataset.vorher = ort.value; }
        }));
        const verwerfen = $('[data-verwerfen]');
        if (verwerfen) verwerfen.addEventListener('click', () => { rundeSpeichern([]); schliessen(); });
        const ein = $('[data-ein]');
        if (ein && r.length) ein.addEventListener('click', () => {
            const ziele = {};
            sheet.querySelectorAll('[data-ort]').forEach(s => { if (s.value !== NEU_ORT) ziele[s.dataset.ort] = s.value; });
            sheet.querySelectorAll('[data-abt]').forEach(s => { r[Number(s.dataset.abt)].cat = s.value; });
            /* gewählte Abteilung pro Strichcode merken */
            const c = codes();
            r.forEach(x => { if (x.code && c[x.code]) c[x.code].cat = x.cat; });
            P.writeJson(CODES_KEY, c);
            const n = inDenVorrat(r, ziele, ek);
            rundeSpeichern([]);
            schliessen(`${n} ${n === 1 ? 'Sache' : 'Sachen'} eingeräumt. 🎉`);
        });
    }

    function inDenVorrat(r, ziele, ek) {
        if (window.kpVorratSpeichern) window.kpVorratSpeichern(); // ungespeicherte Änderungen auf der Seite nicht verlieren
        const details = (P.getStockDetails() || []).map(d => Object.assign({}, d));
        const standard = new Set(standardNamen());
        let weg = P.readJson('kuechenpilotVorratEntfernt', []) || [];
        let anzahl = 0;
        r.forEach((x, i) => {
            anzahl += x.anzahl;
            const idx = findeIndex(details, x.name);
            if (idx >= 0) {
                const d = details[idx];
                const hat = P.parseNumber(d.amount);
                const proPack = inEinheit(x.menge, d.unit);
                let dazu = null;
                if (proPack !== null) dazu = proPack * x.anzahl;
                else if (ZAEHLBAR.includes(d.unit) || !d.unit) dazu = x.anzahl;
                if (dazu !== null) {
                    d.amount = zahl((hat || 0) + dazu);
                    if (!d.unit) d.unit = 'Packung';
                }
                if (d.custom && x.cat) d.cat = P.abteilungSetzen(d.name, x.cat);
                if (ziele[i]) P.setOrtFuer(d.name, ziele[i]);
            } else {
                const neu = { name: x.name, custom: !standard.has(x.name) };
                if (x.menge) {
                    let a = x.menge.amount * x.anzahl, u = x.menge.unit;
                    if (a >= 1000) { a /= 1000; u = u === 'g' ? 'kg' : 'l'; }
                    neu.amount = zahl(a); neu.unit = u;
                } else {
                    neu.amount = String(x.anzahl); neu.unit = 'Packung';
                }
                if (neu.custom) neu.cat = x.cat ? P.abteilungSetzen(x.name, x.cat) : kategorie(x.name);
                details.push(neu);
                weg = weg.filter(n => n !== x.name);
                if (ziele[i]) P.setOrtFuer(x.name, ziele[i]);
            }
        });
        P.saveStockDetails(details);
        P.writeJson('kuechenpilotVorratEntfernt', weg);

        /* Einkaufsliste: Gescanntes abhaken (und als eingeräumt merken) */
        if (ek && ek.state && ek.woche) {
            const state = ek.state;
            ek.offen.forEach(o => {
                if (!r.some(x => passtZu(x.name, o.name))) return;
                if (!state.gekauft.includes(o.key)) state.gekauft.push(o.key);
                if (!o.key.startsWith('eigen:') && !state.eingeraeumt.includes(o.key)) state.eingeraeumt.push(o.key);
                if (P.recordPurchase) try { P.recordPurchase(o.name, true); } catch (e) { /* egal */ }
            });
            P.saveShopState(ek.woche, state);
        }
        return anzahl;
    }

    /* ---------- Verbraucht ---------- */

    function verbraucht() {
        oeffnen();
        verbrauchtScannen();
    }

    function verbrauchtScannen() {
        zeigen(`<h3>📷 <span>Verbraucht</span></h3>
            ${kameraHtml('Halte den Strichcode in den Rahmen')}
            <div class="sc-act"><button type="button" class="sec" data-zu>Schließen</button><button type="button" class="sec" data-tippen>Zahlen eintippen</button></div>`);
        const gefunden = (code, getippt) => {
            kamera.pause();
            const eintrag = codes()[code];
            if (eintrag) return abbuchen(eintrag);
            codeLernen(code, 'Abbrechen', e => abbuchen(e), () => verbrauchtScannen(),
                getippt ? c => eintippen(gefunden, () => verbrauchtScannen(), c) : null);
        };
        $('[data-zu]').addEventListener('click', () => schliessen());
        $('[data-tippen]').addEventListener('click', () => eintippen(gefunden, () => verbrauchtScannen()));
        kamera.start($('.sc-cam video'), gefunden, kameraFehler);
    }

    function aufEinkaufsliste(name) {
        const woche = P.currentWeek();
        const state = P.getShopState(woche);
        const schon = state.eigene.some(e => P.normalize(typeof e === 'string' ? e : e.text) === P.normalize(name));
        if (!schon) state.eigene.push({ text: name, kat: kategorie(name) });
        P.saveShopState(woche, state);
    }

    function leerFrage(name, text) {
        zeigen(`<h3>📷 <span>Verbraucht</span></h3>
            <div class="sc-found"><div class="pic">🧺</div><div class="t">${esc(name)}<small>${esc(text)}</small></div></div>
            <p>Soll ${esc(name)} auf die Einkaufsliste?</p>
            <div class="sc-act"><button type="button" class="sec" data-nein>Nein danke</button><button type="button" class="main" data-ja>Ja, bitte</button></div>`);
        const fertig = msg => {
            sheet.insertAdjacentHTML('beforeend', `<p class="sc-ok">${esc(msg)}</p><div class="sc-act"><button type="button" class="sec" data-zu>Fertig</button><button type="button" class="main" data-noch>Noch eins</button></div>`);
            sheet.querySelectorAll('[data-ja],[data-nein]').forEach(b => { b.disabled = true; });
            $('[data-zu]').addEventListener('click', () => schliessen());
            $('[data-noch]').addEventListener('click', () => verbrauchtScannen());
        };
        $('[data-ja]').addEventListener('click', () => { aufEinkaufsliste(name); fertig('Steht jetzt auf der Einkaufsliste.'); });
        $('[data-nein]').addEventListener('click', () => fertig('Alles klar.'));
    }

    function abbuchen(eintrag) {
        const details = (P.getStockDetails() || []).map(d => Object.assign({}, d));
        const idx = findeIndex(details, eintrag.name);
        if (idx < 0) return leerFrage(eintrag.name, 'steht gerade nicht im Vorrat');
        const d = details[idx];
        const ort = wohinVorschlag(d.name);
        const hat = P.parseNumber(d.amount);
        let schritt = null;
        if (hat !== null) schritt = ZAEHLBAR.includes(d.unit) ? 1 : inEinheit(eintrag.menge, d.unit);
        const einheit = d.unit || '';
        const txt = n => `${zahl(n)} ${einheit}`.trim();

        if (hat === null || !schritt) {
            /* keine Menge bekannt: nur "aufgebraucht" oder "noch was da" */
            zeigen(`<h3>📷 <span>Verbraucht</span></h3>
                <div class="sc-found"><div class="pic">🧺</div><div class="t">${esc(d.name)}<small>steht im ${esc(ort)}${hat !== null ? ` · noch ${esc(txt(hat))} da` : ''}</small></div></div>
                <p>Ist ${esc(d.name)} jetzt ganz aufgebraucht?</p>
                <div class="sc-act"><button type="button" class="sec" data-rest>Nein, noch was da</button><button type="button" class="main" data-leer>Ja, aufgebraucht</button></div>`);
            $('[data-rest]').addEventListener('click', () => verbrauchtScannen());
            $('[data-leer]').addEventListener('click', () => {
                details.splice(idx, 1);
                P.saveStockDetails(details);
                geaendert = true;
                leerFrage(d.name, 'ist aufgebraucht');
            });
            return;
        }

        let weg = Math.min(schritt, hat);
        const packung = ZAEHLBAR.includes(einheit) ? null : schritt;
        const wegText = () => packung ? `${packText(Math.round(weg / packung * 100) / 100)} (${txt(weg)})` : txt(weg);
        zeigen(`<h3>📷 <span>Verbraucht</span></h3>
            <div class="sc-found"><div class="pic">🧺</div><div class="t">${esc(d.name)}<small>steht im ${esc(ort)} · noch ${esc(txt(hat))} da</small></div></div>
            <div class="sc-field"><label>Wie viel ist weg?</label><div class="sc-qty"><button type="button" data-m aria-label="weniger">−</button><span class="n" data-n></span><button type="button" data-p aria-label="mehr">+</button></div></div>
            <div class="sc-chips"><button type="button" data-alles>Ganz aufgebraucht</button></div>
            <p class="sc-ok" data-rest></p>
            <div class="sc-act"><button type="button" class="sec" data-ab>Abbrechen</button><button type="button" class="main" data-ok>Abbuchen ✓</button></div>`);
        const zeig = () => {
            $('[data-n]').textContent = wegText();
            const rest = Math.max(0, hat - weg);
            $('[data-rest]').textContent = rest > 0.0001 ? `Danach sind noch ${txt(rest)} da.` : 'Danach ist nichts mehr da.';
            $('[data-alles]').classList.toggle('on', rest <= 0.0001);
        };
        zeig();
        $('[data-m]').addEventListener('click', () => { weg = Math.max(schritt, weg - schritt); zeig(); });
        $('[data-p]').addEventListener('click', () => { weg = Math.min(hat, weg + schritt); zeig(); });
        $('[data-alles]').addEventListener('click', () => { weg = hat; zeig(); });
        $('[data-ab]').addEventListener('click', () => verbrauchtScannen());
        $('[data-ok]').addEventListener('click', () => {
            const rest = Math.max(0, hat - weg);
            geaendert = true;
            if (rest <= 0.0001) {
                details.splice(idx, 1);
                P.saveStockDetails(details);
                return leerFrage(d.name, 'war die letzte Packung');
            }
            d.amount = zahl(rest);
            P.saveStockDetails(details);
            zeigen(`<h3>Abgebucht ✓</h3>
                <p>${esc(d.name)}: noch ${esc(txt(rest))} da.</p>
                <div class="sc-act"><button type="button" class="sec" data-zu>Fertig</button><button type="button" class="main" data-noch>Noch eins</button></div>`);
            $('[data-zu]').addEventListener('click', () => schliessen());
            $('[data-noch]').addEventListener('click', () => verbrauchtScannen());
        });
    }
})();
