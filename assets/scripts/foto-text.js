/*
 * Foto → Text: liest ein Rezept-Foto (Kochbuch, Zettel, Bildschirmfoto) und gibt den Text zurück.
 * Läuft komplett im Browser mit Tesseract.js (assets/scripts/vendor/tesseract), es wird nichts hochgeladen.
 * Die Dateien (~5 MB) werden erst beim ersten Foto geladen, danach merkt sich der Browser die Sprache.
 *
 *   KPFotoText.lesen(datei, prozent => …) → Promise<string>
 *   KPFotoText.lesenBon(datei, prozent => …, text => genug?) → Promise<string>   (Kassenbon, für bon.js)
 */
(function (root) {
    'use strict';

    const BASIS = new URL('vendor/tesseract/', document.currentScript ? document.currentScript.src : location.href).href;
    const MAX_KANTE = 2200;
    let skriptLaden = null;
    let worker = null;
    let melde = () => {};

    function ladeSkript() {
        if (root.Tesseract) return Promise.resolve();
        if (!skriptLaden) {
            skriptLaden = new Promise((ok, fehler) => {
                const s = document.createElement('script');
                s.src = BASIS + 'tesseract.min.js';
                s.onload = ok;
                s.onerror = () => { skriptLaden = null; fehler(new Error('Texterkennung konnte nicht geladen werden.')); };
                document.head.appendChild(s);
            });
        }
        return skriptLaden;
    }

    async function holeWorker() {
        if (worker) return worker;
        await ladeSkript();
        worker = await root.Tesseract.createWorker('deu', 1, {
            workerPath: BASIS + 'worker.min.js',
            corePath: BASIS,
            langPath: BASIS,
            gzip: true,
            logger: m => {
                if (m && m.status === 'recognizing text') melde(Math.round(30 + m.progress * 70));
                else if (m && typeof m.progress === 'number') melde(Math.round(m.progress * 30));
            }
        });
        return worker;
    }

    /* Große Handyfotos verkleinern, das macht die Erkennung deutlich schneller. */
    async function oeffnen(datei) {
        let bild;
        try {
            bild = await createImageBitmap(datei, { imageOrientation: 'from-image' });
        } catch (e) {
            bild = await new Promise((ok, fehler) => {
                const img = new Image();
                img.onload = () => ok(img);
                img.onerror = () => fehler(new Error('Das Bild konnte ich nicht öffnen.'));
                img.src = URL.createObjectURL(datei);
            });
        }
        return bild;
    }

    function verkleinern(bild, faktor) {
        const b = bild.width, h = bild.height;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(b * faktor);
        canvas.height = Math.round(h * faktor);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bild, 0, 0, canvas.width, canvas.height);
        return canvas;
    }

    async function vorbereiten(datei) {
        const bild = await oeffnen(datei);
        const canvas = verkleinern(bild, Math.min(1, MAX_KANTE / Math.max(bild.width, bild.height)));
        licht(canvas.getContext('2d'), canvas.width, canvas.height);
        return canvas;
    }

    /* Handyfotos sind ungleich hell (Schatten von Hand und Handy, Lampe von der Seite). Tesseract trennt
       Schrift und Papier mit EINER Helligkeitsgrenze fürs ganze Bild, dann wird der Schatten zu Zeichensalat.
       Darum teilen wir jeden Punkt durch die Helligkeit seiner Umgebung: Papier wird überall hell,
       Schrift bleibt dunkel. Ergebnis ist ein Graustufenbild. */
    function licht(ctx, b, h) {
        const bild = ctx.getImageData(0, 0, b, h);
        const px = bild.data;
        const n = b * h;
        const grau = new Uint8ClampedArray(n);
        for (let i = 0, j = 0; i < n; i++, j += 4) grau[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
        const summe = new Uint32Array((b + 1) * (h + 1));
        for (let y = 1; y <= h; y++) {
            let zeile = 0;
            for (let x = 1; x <= b; x++) {
                zeile += grau[(y - 1) * b + x - 1];
                summe[y * (b + 1) + x] = summe[(y - 1) * (b + 1) + x] + zeile;
            }
        }
        const r = Math.max(15, Math.round(Math.max(b, h) / 40));
        for (let y = 0; y < h; y++) {
            const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
            for (let x = 0; x < b; x++) {
                const x0 = Math.max(0, x - r), x1 = Math.min(b, x + r + 1);
                const flaeche = (y1 - y0) * (x1 - x0);
                const s = summe[y1 * (b + 1) + x1] - summe[y0 * (b + 1) + x1] - summe[y1 * (b + 1) + x0] + summe[y0 * (b + 1) + x0];
                const mittel = s / flaeche;
                const i = y * b + x;
                const v = mittel > 0 ? Math.min(255, (grau[i] / mittel) * 235) : 255;
                const j = i * 4;
                px[j] = px[j + 1] = px[j + 2] = v;
            }
        }
        ctx.putImageData(bild, 0, 0);
    }

    /* Wörter, bei denen sich die Texterkennung sehr unsicher ist (Bilder, Muster, Knicke), fliegen raus.
       Eine Zeile bleibt nur, wenn sie überwiegend aus sicher erkannten, echten Wörtern besteht. */
    const ECHT = /^[\p{L}\d½¼¾⅓⅔.,:;!?()%°'"„“–\/+×&-]+$/u;
    function guteZeile(alle) {
        /* Aufzählungszeichen (•, *, -) zählen nicht mit. */
        const woerter = alle.filter(w => /[\p{L}\d]/u.test(w.text));
        const gut = woerter.filter(w => (w.confidence ?? 100) >= 30 && ECHT.test(w.text));
        const zeichen = woerter.reduce((n, w) => n + w.text.length, 0);
        const gutZeichen = gut.reduce((n, w) => n + w.text.length, 0);
        const buchstaben = woerter.reduce((n, w) => n + (w.text.match(/\p{L}/gu) || []).length, 0);
        /* Ein echtes Wort (3 Buchstaben) oder eine kurze Zutat wie „1 Ei“ (Menge + Wort). */
        const echtesWort = gut.some(w => /\p{L}{3}/u.test(w.text))
            || (gut.length >= 2 && /^[\d½¼¾⅓⅔]/.test(gut[0].text) && gut.slice(1).some(w => /\p{L}{2}/u.test(w.text)));
        return zeichen > 0 && echtesWort && gutZeichen / zeichen >= 0.6 && buchstaben / zeichen >= 0.45;
    }

    function alleZeilen(data) {
        const zeilen = [];
        if (!data || !Array.isArray(data.blocks)) return zeilen;
        data.blocks.forEach(bl => (bl.paragraphs || []).forEach(pa => (pa.lines || []).forEach(li => {
            const woerter = (li.words || []).filter(w => w.text && w.text.trim() && w.bbox).sort((a, b) => a.bbox.x0 - b.bbox.x0);
            if (woerter.length && guteZeile(woerter)) zeilen.push({ woerter, y: li.bbox ? li.bbox.y0 : woerter[0].bbox.y0, h: Math.max(8, li.bbox ? li.bbox.y1 - li.bbox.y0 : 20) });
        })));
        return zeilen.sort((a, b) => a.y - b.y);
    }

    /* Kochbücher haben oft zwei Spalten: links Zutaten, rechts Schritte. Tesseract liest dann quer
       über beide Spalten und verrutscht in den Zeilen. Anhand der Wortpositionen aus dem ersten
       Durchgang finden wir die Spaltengrenze; danach wird jede Spalte einzeln noch einmal gelesen. */
    function spaltenFinden(zeilen) {
        if (zeilen.length < 3) return null;
        const hoehen = zeilen.map(z => z.h).sort((a, b) => a - b);
        const zh = hoehen[Math.floor(hoehen.length / 2)];
        const starts = [], geteilt = [];
        zeilen.forEach(z => {
            for (let i = 1; i < z.woerter.length; i++) {
                if (z.woerter[i].bbox.x0 - z.woerter[i - 1].bbox.x1 > zh * 1.6) { starts.push(z.woerter[i].bbox.x0); geteilt.push(z.y); break; }
            }
        });
        if (starts.length < 2) return null;
        starts.sort((a, b) => a - b);
        const grenze = starts[Math.floor(starts.length / 2)] - zh;
        /* Der Spaltenbereich reicht von der ersten bis zur letzten Zeile mit großer Lücke (plus etwas Luft). */
        const vonY = Math.min(...geteilt) - zh * 0.8, bisY = Math.max(...geteilt) + zh * 6;
        const oben = [], links = [], rechts = [], unten = [];
        zeilen.forEach(z => {
            const text = z.woerter.map(w => w.text).join(' ');
            if (z.y < vonY) { oben.push(text); return; }
            const l = z.woerter.filter(w => w.bbox.x1 <= grenze + zh * 0.5);
            const r = z.woerter.filter(w => w.bbox.x0 >= grenze);
            const quer = z.woerter.length - l.length - r.length > 0;
            if (z.y > bisY || quer) { unten.push(text); return; }
            if (l.length) links.push(l.map(w => w.text).join(' '));
            if (r.length) rechts.push(r.map(w => w.text).join(' '));
        });
        if (!links.length || !rechts.length) return null;
        return { zh, grenze, vonY, bisY, oben, links, rechts, unten };
    }

    /* Am Rand ragt oft ein Stück der Nachbarseite ins Foto („ach“, „sten.“). Wörter, die deutlich
       links vom üblichen Zeilenanfang der Spalte enden, gehören nicht dazu. */
    function randWeg(zeilen) {
        if (zeilen.length < 4) return zeilen;
        const anfaenge = zeilen.map(z => z.woerter[0].bbox.x0).sort((a, b) => a - b);
        const rand = anfaenge[Math.floor(anfaenge.length / 2)];
        const hoehen = zeilen.map(z => z.h).sort((a, b) => a - b);
        const zh = hoehen[Math.floor(hoehen.length / 2)];
        return zeilen
            .map(z => Object.assign({}, z, { woerter: z.woerter.filter(w => w.bbox.x1 >= rand - zh * 1.5) }))
            .filter(z => z.woerter.length);
    }

    const buchstaben = zeilen => zeilen.reduce((n, z) => n + z.woerter.reduce((m, w) => m + (w.text.match(/\p{L}/gu) || []).length, 0), 0);

    function drehen(quelle, grad) {
        const c = document.createElement('canvas');
        c.width = quelle.height;
        c.height = quelle.width;
        const ctx = c.getContext('2d');
        ctx.translate(c.width / 2, c.height / 2);
        ctx.rotate(grad * Math.PI / 180);
        ctx.drawImage(quelle, -quelle.width / 2, -quelle.height / 2);
        return c;
    }

    const zeilenText = zeilen => zeilen.map(z => z.woerter.map(w => w.text).join(' ')).join('\n');

    /* Typische Lesefehler glätten: getrennte Wörter am Zeilenende, Aufzählungszeichen, doppelte Leerzeilen. */
    function aufraeumen(text) {
        return String(text || '')
            .replace(/\r/g, '')
            .replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2')
            .split('\n')
            .map(z => z
                .replace(/^[\s•·*▢☐□○●❍◦»«©®°~>|_—–-]+(?=\S)/, '')
                .replace(/^[eoaO]\s+(?=[\d½¼¾⅓A-ZÄÖÜ])/, '')
                .replace(/\s+/g, ' ')
                .trim()
                /* „2, Teig …“ → „2. Teig …“ */
                .replace(/^(\d{1,2}),\s/, '$1. ')
                /* „1 l Milch“ wird oft als „11 Milch“ gelesen. */
                .replace(/^(\d)1 (?=\p{L}*(brühe|milch|wasser|sahne|fond|saft|wein|drink|bier)\b)/iu, '$1 l '))
            /* Zeilen mit weniger als zwei Buchstaben oder Ziffern sind meist Flecken oder Knicke im Foto. */
            .map(z => ((z.match(/[\p{L}\d]/gu) || []).length < 2 ? '' : z))
            .join('\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    }

    async function lesen(datei, fortschritt) {
        const gesamt = typeof fortschritt === 'function' ? fortschritt : () => {};
        const abschnitt = (von, bis) => { melde = p => gesamt(Math.round(von + (bis - von) * p / 100)); };
        abschnitt(0, 60);
        melde(0);
        let bild = await vorbereiten(datei);
        const w = await holeWorker();
        let { data } = await w.recognize(bild, {}, { text: true, blocks: true });
        let zeilen = alleZeilen(data);
        /* Kaum Text gefunden? Vielleicht liegt das Foto quer (manche Browser drehen Handyfotos nicht). */
        if (buchstaben(zeilen) < 60) {
            for (const grad of [90, 270]) {
                abschnitt(30, 60);
                const gedreht = drehen(bild, grad);
                const versuch = await w.recognize(gedreht, {}, { text: true, blocks: true });
                const z = alleZeilen(versuch.data);
                if (buchstaben(z) > Math.max(60, buchstaben(zeilen) * 2)) { bild = gedreht; data = versuch.data; zeilen = z; break; }
            }
        }
        if (!zeilen.length) { gesamt(100); return aufraeumen(Array.isArray(data && data.blocks) ? '' : (data && data.text)); }
        const sp = spaltenFinden(zeilen);
        if (!sp) { gesamt(100); return aufraeumen(zeilenText(zeilen)); }

        /* Zweiter Durchgang: Überschrift-Bereich, linke und rechte Spalte einzeln lesen. */
        const B = bild.width, H = bild.height;
        const rechteck = (l, t, r, b) => {
            const left = Math.max(0, Math.round(l)), top = Math.max(0, Math.round(t));
            return { left, top, width: Math.max(1, Math.min(B, Math.round(r)) - left), height: Math.max(1, Math.min(H, Math.round(b)) - top) };
        };
        const teil = async (r, von, bis) => {
            abschnitt(von, bis);
            const stueck = document.createElement('canvas');
            stueck.width = r.width;
            stueck.height = r.height;
            stueck.getContext('2d').drawImage(bild, r.left, r.top, r.width, r.height, 0, 0, r.width, r.height);
            const { data: d } = await w.recognize(stueck, {}, { blocks: true });
            return randWeg(alleZeilen(d));
        };
        const titel = await teil(rechteck(0, sp.vonY - sp.zh * 9, B, sp.vonY), 60, 68);
        const links = await teil(rechteck(0, sp.vonY, sp.grenze, sp.bisY), 68, 84);
        const rechts = await teil(rechteck(sp.grenze, sp.vonY, B, sp.bisY), 84, 100);
        gesamt(100);
        /* Was im ersten Durchgang über dem Titelbereich stand (z. B. Einleitung), bleibt vorne. */
        const titelText = zeilenText(titel);
        const obenText = titelText
            ? sp.oben.filter(t => !titelText.includes(t)).concat(titelText.split('\n'))
            : sp.oben;
        return aufraeumen([
            ...obenText, '',
            ...(links.length ? zeilenText(links).split('\n') : sp.links), '',
            ...(rechts.length ? zeilenText(rechts).split('\n') : sp.rechts), '',
            ...sp.unten
        ].join('\n'));
    }

    /* Kassenbon: Hier zählen gerade die Zahlen am rechten Rand, die lesen() als unsicher wegwirft.
       Darum wird das Bild Zeile für Zeile gelesen (Modus 6) und der Text roh zurückgegeben.
       1. Durchgang: das Bild, wie es ist (reicht meist für Bildschirmfotos).
       2. Durchgang, nur wenn genug(text) noch nicht zufrieden ist: Schatten ausgleichen und hellgraue
          Schrift kräftig machen (z. B. das Datum in der Edeka-App). Steht hinter einem \f. */
    async function lesenBon(datei, fortschritt, genug) {
        const gesamt = typeof fortschritt === 'function' ? fortschritt : () => {};
        melde = p => gesamt(Math.round(p / 2));
        melde(0);
        const original = await oeffnen(datei);
        /* Lange Bildschirmfotos nicht nach der Höhe verkleinern, sonst wird die Schrift zu klein. */
        const kante = original.height > original.width * 1.9 ? original.width / 1200 : Math.max(original.width, original.height) / MAX_KANTE;
        const bild = verkleinern(original, Math.min(1, 1 / kante, 9000 / original.height));
        const w = await holeWorker();
        await w.setParameters({ tessedit_pageseg_mode: '6' });
        try {
            let text = (await w.recognize(bild)).data.text || '';
            if (!genug || !genug(text)) {
                melde = p => gesamt(Math.round(50 + p / 2));
                const ctx = bild.getContext('2d');
                licht(ctx, bild.width, bild.height);
                const daten = ctx.getImageData(0, 0, bild.width, bild.height);
                for (let i = 0; i < daten.data.length; i += 4) {
                    const v = Math.max(0, Math.min(255, (daten.data[i] - 150) * 4));
                    daten.data[i] = daten.data[i + 1] = daten.data[i + 2] = v;
                }
                ctx.putImageData(daten, 0, 0);
                text += '\f' + ((await w.recognize(bild)).data.text || '');
            }
            gesamt(100);
            return text;
        } finally {
            await w.setParameters({ tessedit_pageseg_mode: '3' });
        }
    }

    root.KPFotoText = { lesen, lesenBon, aufraeumen };
})(window);
