/*
 * Kassenbon-Text → { laden, geraten, datum, cent, artikel }. Was nicht zu finden ist, bleibt null.
 * artikel = [[name, cent, anzahl, rabatt, kiloPreis], …], alle Beträge in Cent; cent ist das, was wirklich
 * bezahlt wurde (Rabatt schon abgezogen). Kurze Listen statt Objekte, damit der Speicher klein bleibt.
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

    /* ---------- Artikel ---------- */

    const ENDE = /\bzu\s*(?:be)?zah[l1i]en\b|^\W*(?:gesamt|summe|total|endbetrag)/i;
    const PREIS = /^(.*?)\s*(-\s?)?(?<![\d.,])(\d{1,4})\s?[,.‚]\s?(\d{2})\s?(-)?\s*(?:€|eur)?(?:\s*\*?[A-Z]{1,2}|\s+\S)?\s*\*?$/i;
    const MAL = /(?:^|\s)(\d{1,4})\s?[,.‚]\s?(\d{2})\s*(?:€|eur)?\s*[x×*]\s*(\d{1,3})$/i;              // „1,11 x 2“
    const MAL_VORNE = /^(\d{1,3})\s*(?:stk\.?|st\.?)?\s*[x×*]\s*(\d{1,4})\s?[,.‚]\s?(\d{2})\s*(?:€|eur)?(?:\s+|$)/i; // „2 x 1,59“
    const KILO = /\d\s?[,.‚]\s?\d{3}\s*kg\s*[x×*]\s*(\d{1,3})\s?[,.‚]\s?(\d{2})/i;                     // „0,512 kg x 3,99“
    const NACHLASS = /rabatt|vorteil|app[ -]?preis|aktion|nachlass|reduziert|ersparnis|spar/i;
    const schluessel = name => String(name).toLowerCase().replace(/[^a-z0-9äöüß]/g, '');
    const artikelSumme = liste => liste.reduce((s, a) => s + a[1], 0);

    function artikelAus(text) {
        const liste = [];
        let offen = null; // „2 x 1,59“ stand allein in der Zeile und gehört vielleicht zum nächsten Artikel
        for (const roh of text.split('\n')) {
            let zeile = roh.trim();
            if (/zwischensumme/i.test(zeile)) continue;
            if (ENDE.test(zeile)) break;
            const letzter = liste[liste.length - 1];

            const kilo = KILO.exec(zeile);
            if (kilo) {
                const preis = Number(kilo[1]) * 100 + Number(kilo[2]);
                const davor = zeile.slice(0, kilo.index).replace(/[\d\s]+$/, '');
                if (!/\p{L}{2}/u.test(davor)) { if (letzter) letzter[4] = preis; continue; }
            }
            let anzahl = 1;
            const vorne = MAL_VORNE.exec(zeile);
            if (vorne) {
                const n = Number(vorne[1]), einzel = Number(vorne[2]) * 100 + Number(vorne[3]);
                const rest = zeile.slice(vorne[0].length);
                if (!/\p{L}{2}/u.test(rest)) {
                    if (letzter && letzter[2] === 1 && letzter[1] === n * einzel) letzter[2] = n; else offen = { n, einzel };
                    continue;
                }
                zeile = rest;
                anzahl = n;
            }
            const m = PREIS.exec(zeile);
            if (!m) continue;
            let name = m[1].trim();
            const cent = Number(m[3]) * 100 + Number(m[4]);
            const minus = !!(m[2] || m[5]);
            const mal = MAL.exec(name);
            if (mal) { name = name.slice(0, mal.index).trim(); anzahl = Number(mal[3]) || 1; }
            name = name.replace(/\s-?\d{5,}$/, '').replace(/^[^\p{L}\d]+|[\s:;,*-]+$/gu, '').replace(/\s+/g, ' ');
            if (!/\p{L}{2}/u.test(name) || !cent) continue;
            if (minus) {
                if (NACHLASS.test(name) && letzter && letzter[1] >= cent) { letzter[1] -= cent; letzter[3] += cent; }
                else liste.push([name.slice(0, 40), -cent, 1, 0, 0]);
                continue;
            }
            if (offen && offen.n * offen.einzel === cent) anzahl = offen.n;
            offen = null;
            liste.push([name.slice(0, 40), cent, anzahl, 0, kilo ? Number(kilo[1]) * 100 + Number(kilo[2]) : 0]);
        }
        return liste;
    }

    /* Mehrere Durchgänge (mit \f getrennt): den vollständigsten nehmen. Passt die Summe noch nicht, fehlen oft nur
       die hellgrauen Rabatte; die kommen dann aus dem anderen Durchgang dazu. */
    function besteArtikel(durchgaenge, cent) {
        const listen = durchgaenge.map(artikelAus);
        const daneben = l => Math.abs(artikelSumme(l) - (cent || 0));
        const genau = cent && listen.find(l => l.length && !daneben(l));
        if (genau) return genau;
        const beste = listen.slice().sort((a, b) => b.length - a.length || daneben(a) - daneben(b))[0] || [];
        if (!cent) return beste;
        const ergaenzt = beste.map(a => a.slice());
        listen.filter(l => l !== beste).forEach(l => {
            const frei = ergaenzt.filter(a => !a[3]);
            l.filter(a => a[3]).forEach(a => {
                const i = frei.findIndex(x => schluessel(x[0]) === schluessel(a[0]) && x[1] === a[1] + a[3]);
                if (i >= 0) { frei[i][1] = a[1]; frei[i][3] = a[3]; frei.splice(i, 1); }
            });
        });
        return daneben(ergaenzt) < daneben(beste) ? ergaenzt : beste;
    }

    /* Zwei Bilder vom selben Bon überlappen sich meist: Was unten auf dem einen und oben auf dem anderen steht, zählt einmal. */
    function artikelVereinen(a, b, cent) {
        if (!a.length || !b.length) return a.length ? a : b;
        const gleich = (x, y) => schluessel(x[0]) === schluessel(y[0]) && x[1] + x[3] === y[1] + y[3];
        const enthalten = (gross, klein) => gross.some((_, i) => i + klein.length <= gross.length && klein.every((k, j) => gleich(gross[i + j], k)));
        const ueberlappung = (x, y) => {
            for (let n = Math.min(x.length, y.length); n > 0; n--) if (y.slice(0, n).every((k, j) => gleich(x[x.length - n + j], k))) return n;
            return 0;
        };
        const nAB = ueberlappung(a, b), nBA = ueberlappung(b, a);
        const moeglich = [];
        if (enthalten(a, b)) moeglich.push(a);
        if (enthalten(b, a)) moeglich.push(b);
        moeglich.push(...(nBA > nAB ? [b.concat(a.slice(nBA)), a.concat(b.slice(nAB))] : [a.concat(b.slice(nAB)), b.concat(a.slice(nBA))]), a.concat(b));
        return (cent && moeglich.find(l => artikelSumme(l) === cent)) || moeglich[0];
    }

    /* bekannte = Namen, die schon einmal benutzt wurden (z. B. „Bäcker Huber“) */
    function lies(text, bekannte, heute) {
        const durchgaenge = String(text || '').split('\f');
        const t = durchgaenge.join('\n');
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
        const cent = summe(zeilen);
        return { laden, geraten, datum: datum(t, heute || new Date()), cent, artikel: besteArtikel(durchgaenge, cent) };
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

    const preise = text => String(text || '').split('\f')[0].split('\n').filter(z => betraege(z).length).length;

    function zusammen(teile) {
        const sicher = teile.find(t => t.laden && !t.geraten);
        const ersatz = teile.find(t => t.laden);
        const erster = feld => (teile.find(t => t[feld]) || {})[feld] || null;
        const cent = erster('cent');
        return {
            laden: ((sicher || ersatz) || {}).laden || null, geraten: !sicher && !!ersatz, datum: erster('datum'), cent,
            artikel: teile.reduce((l, t) => artikelVereinen(l, t.artikel || [], cent), []).map(a => a.slice())
        };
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

    /* Alles gelesen? Dann braucht das Bild keinen zweiten Durchgang. */
    const komplett = r => !!(r.laden && !r.geraten && r.datum && r.cent && artikelSumme(r.artikel) === r.cent);

    root.KPBon = { lies, alsCent, preise, zusammen, gruppiere, komplett, artikelSumme, schluessel };
})(typeof window !== 'undefined' ? window : globalThis);
