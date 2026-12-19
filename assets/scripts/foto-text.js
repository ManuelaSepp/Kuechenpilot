/*
 * Foto → Text: liest ein Rezept-Foto (Kochbuch, Zettel, Bildschirmfoto) und gibt den Text zurück.
 * Läuft komplett im Browser mit Tesseract.js (assets/scripts/vendor/tesseract), es wird nichts hochgeladen.
 * Die Dateien (~5 MB) werden erst beim ersten Foto geladen, danach merkt sich der Browser die Sprache.
 *
 *   KPFotoText.lesen(datei, prozent => …) → Promise<string>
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
                if (m && m.status === 'recognizing text') melde(Math.round(40 + m.progress * 60));
                else if (m && typeof m.progress === 'number') melde(Math.round(m.progress * 40));
            }
        });
        return worker;
    }

    /* Große Handyfotos verkleinern, das macht die Erkennung deutlich schneller. */
    async function vorbereiten(datei) {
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
        const b = bild.width, h = bild.height;
        const faktor = Math.min(1, MAX_KANTE / Math.max(b, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(b * faktor);
        canvas.height = Math.round(h * faktor);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bild, 0, 0, canvas.width, canvas.height);
        return canvas;
    }

    /* Kochbücher haben oft zwei Spalten: links Zutaten, rechts Schritte. Tesseract liest dann quer
       über beide Spalten. Anhand der Wortpositionen trennen wir die Spalten wieder:
       erst was über die ganze Breite geht (Überschrift), dann linke Spalte, dann rechte. */
    function spaltenText(data) {
        if (!data || !Array.isArray(data.blocks)) return '';
        const zeilen = [];
        data.blocks.forEach(bl => (bl.paragraphs || []).forEach(pa => (pa.lines || []).forEach(li => {
            const woerter = (li.words || []).filter(w => w.text && w.text.trim() && w.bbox).sort((a, b) => a.bbox.x0 - b.bbox.x0);
            if (woerter.length) zeilen.push({ woerter, y: li.bbox ? li.bbox.y0 : woerter[0].bbox.y0, h: Math.max(8, li.bbox ? li.bbox.y1 - li.bbox.y0 : 20) });
        })));
        if (zeilen.length < 3) return '';
        const hoehen = zeilen.map(z => z.h).sort((a, b) => a - b);
        const zh = hoehen[Math.floor(hoehen.length / 2)];
        const starts = [], geteilt = [];
        zeilen.forEach(z => {
            for (let i = 1; i < z.woerter.length; i++) {
                if (z.woerter[i].bbox.x0 - z.woerter[i - 1].bbox.x1 > zh * 1.6) { starts.push(z.woerter[i].bbox.x0); geteilt.push(z.y); break; }
            }
        });
        if (starts.length < 2) return '';
        starts.sort((a, b) => a - b);
        const grenze = starts[Math.floor(starts.length / 2)] - zh;
        /* Der Spaltenbereich reicht von der ersten bis zur letzten Zeile mit großer Lücke (plus etwas Luft). */
        const vonY = Math.min(...geteilt) - zh * 0.5, bisY = Math.max(...geteilt) + zh * 6;
        const oben = [], links = [], rechts = [], unten = [];
        zeilen.sort((a, b) => a.y - b.y).forEach(z => {
            const text = z.woerter.map(w => w.text).join(' ');
            if (z.y < vonY) { oben.push(text); return; }
            const l = z.woerter.filter(w => w.bbox.x1 <= grenze + zh * 0.5);
            const r = z.woerter.filter(w => w.bbox.x0 >= grenze);
            const quer = z.woerter.length - l.length - r.length > 0;
            if (z.y > bisY || quer) { unten.push(text); return; }
            if (l.length) links.push(l.map(w => w.text).join(' '));
            if (r.length) rechts.push(r.map(w => w.text).join(' '));
        });
        if (!links.length || !rechts.length) return '';
        return [...oben, '', ...links, '', ...rechts, '', ...unten].join('\n');
    }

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
                /* „1 l Milch“ wird oft als „11 Milch“ gelesen. */
                .replace(/^(\d)1 (?=\p{L}*(brühe|milch|wasser|sahne|fond|saft|wein|drink|bier)\b)/iu, '$1 l '))
            /* Zeilen mit weniger als zwei Buchstaben oder Ziffern sind meist Flecken oder Knicke im Foto. */
            .map(z => ((z.match(/[\p{L}\d]/gu) || []).length < 2 ? '' : z))
            .join('\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    }

    async function lesen(datei, fortschritt) {
        melde = typeof fortschritt === 'function' ? fortschritt : () => {};
        melde(0);
        const bild = await vorbereiten(datei);
        const w = await holeWorker();
        const { data } = await w.recognize(bild, {}, { text: true, blocks: true });
        melde(100);
        return aufraeumen(spaltenText(data) || (data && data.text));
    }

    root.KPFotoText = { lesen, aufraeumen };
})(window);
