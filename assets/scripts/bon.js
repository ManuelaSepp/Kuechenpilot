/*
 * Kassenbon-Text → { laden, geraten, datum, cent }. Was nicht zu finden ist, bleibt null.
 * Den Text liefert KPFotoText.lesenBon (foto-text.js). Geprüft mit echten Bons aus Lidl Plus und der Edeka-App.
 */
(function (root) {
    'use strict';

    /* „Netto“ steht auf jedem Bon in der Steuer-Tabelle, darum nur zusammen mit „Marken-Discount“. */
    const LAEDEN = [
        ['Lidl', /\blidl\b|\bl\S{0,2}dl\b|\bLDL-\d/i],
        ['Edeka', /\bedeka\b|\be[ -]?center\b|\bmarktkauf\b/i],
        ['Rossmann', /\bross?mann\b/i],
        ['dm', /\bdm[ -]?drogerie|\bdm\.de\b|^\W*dm\W*$/im],
        ['Rewe', /\brewe\b/i],
        ['Aldi', /\baldi\b/i],
        ['Kaufland', /\bkaufland\b/i],
        ['Penny', /\bpenny\b/i],
        ['Netto', /\bnetto[ -]+marken/i],
        ['Norma', /\bnorma\b/i],
        ['Müller', /\bm[üu]ller (?:drogerie|handels|gmbh|ltd)/i]
    ];

    const MONATE = ['jan', 'feb', 'mär', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'];
    /* Die Texterkennung macht aus dem Komma manchmal ein ‚ oder setzt ein Leerzeichen dazu. */
    const BETRAG = /(-\s?)?(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d{1,5})\s?[,.‚]\s?(\d{2})(?![\d.,]*\d)/g;

    function betraege(zeile) {
        return [...zeile.matchAll(BETRAG)]
            .filter(m => !m[1])
            .map(m => Number(m[2].replace(/\./g, '')) * 100 + Number(m[3]))
            .filter(c => c > 0);
    }

    function summe(zeilen) {
        const suchen = (muster, nicht) => {
            for (let i = 0; i < zeilen.length; i++) {
                if (!muster.test(zeilen[i]) || (nicht && nicht.test(zeilen[i]))) continue;
                let b = betraege(zeilen[i]);
                /* Betrag in die nächste Zeile gerutscht? Nur, wenn dort sonst nichts steht. */
                if (!b.length && /^[^a-zäöü]*(?:eur)?[^a-zäöü]*$/i.test(zeilen[i + 1] || '')) b = betraege(zeilen[i + 1] || '');
                if (b.length) return b[b.length - 1];
            }
            return null;
        };
        const nicht = /zwischen|vorteil|gespart|rabatt|steuer|mwst|netto|punkte/i;
        return suchen(/\bzu\s*(?:be)?zah[l1i]en\b/i)
            || suchen(/\bgesamt(?:betrag|summe)?\b|\bendbetrag\b/i, nicht)
            || suchen(/\bsumme\b|\btotal\b/i, nicht)
            || suchen(/\b(?:girocard|kartenzahlung|ec-karte|mastercard|visa|maestro)\b/i);
    }

    function datum(text, heute) {
        const treffer = [];
        const dazu = (j, m, t, stelle) => {
            j = Number(j); m = Number(m); t = Number(t);
            if (j < 100) j += 2000;
            const d = new Date(j, m - 1, t);
            if (d.getFullYear() !== j || d.getMonth() !== m - 1 || d.getDate() !== t) return;
            const alter = (heute - d) / 86400000;
            /* In der Zukunft liegen nur Gutscheine („gültig bis“), uralt ist verlesen. */
            if (alter < 0 || alter > 800) return;
            treffer.push({ stelle, iso: `${j}-${String(m).padStart(2, '0')}-${String(t).padStart(2, '0')}` });
        };
        for (const m of text.matchAll(/(?<![\d.,])(\d{1,2})\s?\.\s?(\d{1,2})\s?\.\s?(20\d{2}|\d{2})(?!\d)/g)) dazu(m[3], m[2], m[1], m.index);
        for (const m of text.matchAll(/(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)/g)) dazu(m[1], m[2], m[3], m.index);
        for (const m of text.matchAll(/(?<!\d)(\d{1,2})\s?\.\s?(jan|feb|mär|mar|apr|mai|jun|jul|aug|sep|okt|nov|dez)[a-zä]*\.?\s?(20\d{2})/gi)) {
            const k = m[2].toLowerCase();
            dazu(m[3], MONATE.indexOf(k === 'mar' ? 'mär' : k) + 1, m[1], m.index);
        }
        treffer.sort((a, b) => a.stelle - b.stelle);
        return treffer.length ? treffer[0].iso : null;
    }

    /* bekannte = Namen, die schon einmal benutzt wurden (z. B. „Bäcker Huber“) */
    function lies(text, bekannte, heute) {
        const t = String(text || '');
        const zeilen = t.split('\n').map(z => z.trim()).filter(Boolean);
        let laden = null, geraten = false;
        const fund = LAEDEN.find(l => l[1].test(t));
        if (fund) laden = fund[0];
        if (!laden) {
            const klein = t.toLowerCase();
            laden = (bekannte || []).find(b => b.length > 3 && klein.includes(b.toLowerCase())) || null;
        }
        /* Edeka-App, nur der untere Teil: „Zu bezahlen“ und hinter jedem Preis ein €. */
        if (!laden && /\bzu bezahlen\b/i.test(t) && zeilen.filter(z => /\d[,.]\d{2}\s?€$/.test(z)).length >= 3) { laden = 'Edeka'; geraten = true; }
        return { laden, geraten, datum: datum(t, heute || new Date()), cent: summe(zeilen) };
    }

    /* Eingetippt oder gesprochen: „47,83“, „47.83 €“, „1.234,50“, „47 Euro 83“, „12“ → Cent, sonst null */
    function alsCent(eingabe) {
        let s = String(eingabe || '').trim().toLowerCase().replace(/\s*(?:euro|eur|€)\s*(?:und\s*)?(?=\d)/, ',').replace(/euro|eur|€|cent|\s/g, '');
        if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(s)) s = s.replace(/\./g, '');
        const m = /^(\d{1,5})(?:[.,](\d{1,2}))?$/.exec(s);
        if (!m) return null;
        const cent = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
        return cent > 0 ? cent : null;
    }

    /* ---------- Mehrere Bilder: Was gehört zusammen? ----------
       teil = Ergebnis von lies() für ein Bild, dazu preise = Anzahl der Zeilen mit Preis. */

    const preise = text => String(text || '').split('\n').filter(z => betraege(z).length).length;

    function zusammen(teile) {
        const sicher = teile.find(t => t.laden && !t.geraten);
        const ersatz = teile.find(t => t.laden);
        const erster = feld => (teile.find(t => t[feld]) || {})[feld] || null;
        return { laden: ((sicher || ersatz) || {}).laden || null, geraten: !sicher && !!ersatz, datum: erster('datum'), cent: erster('cent') };
    }

    /* Zwei Bilder sind ein Bon, wenn sich nichts widerspricht und dem bisherigen noch etwas fehlt. Lieber einmal
       zu wenig zusammenfassen als zu viel: Ein doppelter Bon fällt in der Liste auf, ein verschluckter nicht. */
    function passt(gruppe, teil) {
        const g = zusammen(gruppe);
        if (g.cent && teil.cent) return g.cent === teil.cent && !(g.datum && teil.datum && g.datum !== teil.datum) && !(g.laden && teil.laden && g.laden !== teil.laden);
        if (g.laden && teil.laden && g.laden !== teil.laden) return false;
        if (g.datum && teil.datum && g.datum !== teil.datum) return false;
        if (!teil.laden && !teil.datum && !teil.cent) return !g.cent && teil.preise >= 3;
        return (!g.cent && !!teil.cent) || (!g.datum && !!teil.datum);
    }

    /* [teil, teil, …] → [[teil, teil], [teil], …] in der Reihenfolge der Bilder */
    function gruppiere(teile) {
        const gruppen = [];
        teile.forEach(t => {
            const g = gruppen.slice().reverse().find(x => passt(x, t));
            if (g) g.push(t); else gruppen.push([t]);
        });
        return gruppen;
    }

    root.KPBon = { lies, alsCent, preise, zusammen, gruppiere };
})(typeof window !== 'undefined' ? window : globalThis);
