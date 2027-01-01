/*
 * Krötenwanderung: Artikel vom Kassenbon in den Vorrat einräumen („Ab in den Vorrat?“).
 *
 * - vorschlaege(einkaeufe): macht aus den Bon-Artikeln Zeilen { bon: [namen], name, menge, einheit, ort, cat, an, schon }.
 *   Bon-Namen sind abgekürzt („Avocado vorger.“), deshalb wird vorsichtig gekürzt und mit dem Vorrat verglichen.
 *   mitListe = nur bei frischen Bons: mit der Einkaufsliste dieser Woche vergleichen.
 * - einraeumen(zeilen): legt die angekreuzten Zeilen in den Vorrat und hakt sie auf der Einkaufsliste ab.
 *
 * Gemerkt wird pro Bon-Name: kuechenpilotBonNamen { "<KPBon.schluessel>": { name, einheit } | { weg: true } }.
 */
(function () {
    'use strict';
    const P = window.KPPlaner;
    const KEY = 'kuechenpilotBonNamen';
    const EINHEITEN = ['Stück', 'Packung', 'Becher', 'Beutel', 'Dose', 'Flasche', 'Glas', 'Netz', 'Päckchen', 'Tube', 'g', 'kg', 'ml', 'l'];
    const MASS = { g: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], l: ['ml', 1000] };
    const PFAND = /pfand|leergut/i;
    const norm = P.normalize;
    const zahl = n => String(Math.round(n * 100) / 100).replace('.', ',');

    /* Kommt normalerweise nicht in den Vorrat (Kästchen ist dann leer, lässt sich aber ankreuzen). */
    const KEIN_ESSEN = /tragetasc|tasche\b|tuete|muellbeutel|pfanne|tefal|crepe\b|^tcm|bustier|socken|shirt|hose\b|toilettenpa|klopapier|kuechenrolle|taschentue|servietten|zahnpast|zahncreme|zahnbuer|shampoo|duschgel|dusch|seife|deo\b|deodor|waschmittel|weichspuel|spuelmittel|spueltab|reiniger|putz|schwamm|windel|slipeinl|tampon|creme dose|batterie|kerze|blumen\b|tulpen|rosen\b|zeitschrift|zeitung|geschenk|gutschein|coupon|rabatt|lotion|mascara|nagel/;
    /* Diese Wörter machen aus einem bekannten Namen etwas anderes: „Paprika Chips“ ist keine Paprika. */
    const ANDERES = /chips|keks|cookie|gebaeck|waffel|riegel|eis$|schokolade|schoko|schnitte|drink|pudding|pizza|suppe|sosse|sauce|dressing|saft|schorle|limo|nektar|erdnuss|haselnuss|mandel|kokos|soja|hafer|vegan|kraeuter|knoblauch|brotaufstrich|aufstrich|salat$|kuchen|brot$|broetchen|wurst|snack|likoer|bonbon|gewuerz|pulver|oel$|essig|mark$|creme$|paste$|puffer|taschen|milch$|reis$|nudeln$/;
    const ALIAS = [
        [/^(h|voll|frisch|weide|heu|land|alpen|berg|bauern)-?milch$/, 'Milch'],
        [/^(rispen|cherry|strauch|cocktail|roma|datteln?|mini)-?tom(aten?|at)?$/, 'Tomaten'],
        [/^(freiland|boden|bio|huehner)-?eier$/, 'Eier'],
        [/^(salat|schlangen|mini|land)-?gurken?$/, 'Gurken'],
        [/^(speise|fruehlings?|pell)-?kartoffeln?$/, 'Kartoffeln'],
        [/^(speise|mager|sahne)-?quark$/, 'Quark'],
        [/^(natur|frisch)-?joghurt$/, 'Joghurt'],
        [/^moehren?$|^mohrrueben?$/, 'Karotten']
    ];
    const ABTEILUNG = [
        [/tiefkuehl|^tk\b|\btk$|pommes|eiscreme/, 'Tiefkühl'],
        [/garnele|shrimp|lachs|fisch|forelle|haehnchen|hahnchen|pute|steak|schnitzel|hack\b|gulasch/, 'Fleisch & Fisch'],
        [/beisser|salami|schinken|wurst|wuerst|aufschnitt|mortadella|landjaeger|cabanossi|wiener|speck/, 'Wurstwaren'],
        [/obstsalat|joghurt|skyr|quark|kaese|gouda|emmentaler|camembert|sahne|pudding|feinkost|hummus|tofu/, 'Kühlregal'],
        [/avocado|orange|mandarine|clementine|mango|ananas|pfirsich|nektarine|pflaume|kirsche|zucchini|aubergine|pilze|champignon|kohl|lauch|sellerie|radieschen|rucola|feige|granatapfel|limette/, 'Obst & Gemüse']
    ];
    const EINZELN = /avocado|gurke|salat$|salatkopf|^blumenkohl|^brokkoli|mango|ananas|melone|kohlrabi|aubergine|zucchini|sellerie|granatapfel|rotkohl|weisskohl|wirsing/;

    const FUELL = new Set('bio bioland demeter naturland ja gg gut guenstig edeka rewe lidl milbona ehrmann frisch frische frischer frisches lose kg stk st klasse hkl'.split(' '));
    const stamm = w => w.length > 4 ? w.replace(/(en|n|e|s)$/, '') : w;
    const woerter = t => norm(t).split(/[^a-z0-9-]+/).filter(Boolean);

    let standard = [];
    /* Die Namen aus dem Grundvorrat stehen nur auf der Vorrat-Seite, von dort holen wir sie (geht auch ohne Internet). */
    let laedt = null;
    function bereit() {
        return laedt = laedt || fetch('vorrat.html').then(r => r.ok ? r.text() : '').then(t => {
            standard = [...new DOMParser().parseFromString(t, 'text/html').querySelectorAll('input[name="stock"]')].map(i => i.value);
            if (!standard.length) laedt = null;
        }).catch(() => { laedt = null; });
    }
    function bekannte() {
        const s = new Set((P.getStockDetails() || []).map(d => d.name));
        standard.forEach(n => s.add(n));
        Object.values(P.readJson('kuechenpilotStrichcodes', {}) || {}).forEach(c => c && c.name && s.add(c.name));
        Object.values(merker()).forEach(m => m && m.name && s.add(m.name));
        return [...s].sort((a, b) => a.localeCompare(b, 'de'));
    }
    function merker() { const m = P.readJson(KEY, {}); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; }

    /* wie P.writeJson, meldet aber, wenn der Speicher voll ist */
    const schreibe = (k, v) => localStorage.setItem(k, JSON.stringify(v));

    /* „Herz.Orangen“ → „Orangen“, „Avocado vorger.“ → „Avocado“, „Bio Knoblauch“ → „Knoblauch“ */
    function saeubern(text) {
        const t = String(text).replace(/\d+([.,]\d+)?\s*(kg|g|ml|cl|l|er|st|stk|%)\b\.?/gi, ' ').replace(/\d+([.,]\d+)?\s*%/g, ' ').replace(/\.(?=\S)/g, '. ').replace(/\s+/g, ' ').trim().split(' ');
        const ganz = t.filter(w => !w.endsWith('.') && !FUELL.has(norm(w)) && /[a-zäöüß]/i.test(w));
        let n = (ganz.join('').length >= 3 ? ganz : t).join(' ').replace(/[.,\-–/ ]+$/, '').trim();
        if (n === n.toUpperCase()) n = n.toLowerCase().replace(/(^|[\s-])\S/g, c => c.toUpperCase());
        return n || String(text);
    }
    function nameFuer(text, namen) {
        const genau = namen.find(n => norm(n) === norm(text));
        if (genau) return { name: genau, sicher: true };
        const rein = saeubern(text);
        const w = woerter(rein.replace(/\./g, ' '));
        let treffer = null;
        namen.forEach(n => {
            const k = woerter(n);
            if (!k.length || k.join('').length < 3) return;
            /* Alle Wörter müssen vorkommen, egal in welcher Reihenfolge („Tomaten passiert“ = passierte Tomaten). */
            const wo = k.map(x => w.findIndex(y => stamm(y) === stamm(x)));
            if (wo.includes(-1) || w.some((x, j) => !wo.includes(j) && ANDERES.test(x))) return;
            /* Mehr Wörter gewinnen, sonst das letzte („Tomaten Ketchup“ ist Ketchup). */
            const wert = k.length * 100 + Math.max(...wo);
            if (!treffer || wert > treffer.wert) treffer = { name: n, wert };
        });
        if (treffer) return { name: treffer.name, sicher: true };
        for (const x of woerter(String(text).replace(/\./g, ' '))) {
            const a = ALIAS.find(([re]) => re.test(x));
            if (a) return { name: namen.find(n => norm(n) === norm(a[1])) || a[1], sicher: true };
        }
        return { name: rein, sicher: false };
    }

    function abteilung(name) {
        const c = P.classify(name);
        if (c && c.category && c.category !== 'Sonstiges') return c.category;
        const t = ABTEILUNG.find(([re]) => re.test(norm(name)));
        return t ? t[1] : 'Sonstiges';
    }
    const imVorrat = (details, name) => details.find(d => norm(d.name) === norm(name));
    function einheitFuer(name) {
        const d = imVorrat(P.getStockDetails() || [], name);
        const std = P.standardPackung(name);
        if (std) return std.art;
        if (d && d.unit && !MASS[d.unit] && String(d.amount || '').trim()) return d.unit;
        return EINZELN.test(norm(name)) && !/obstsalat|nudelsalat|kartoffelsalat|krautsalat|fleischsalat/.test(norm(name)) ? 'Stück' : 'Packung';
    }
    function ortFuer(name) {
        const d = imVorrat(P.getStockDetails() || [], name);
        return P.getOrtFuer(name) || P.vorschlagOrt(name, (d && d.cat) || abteilung(name));
    }

    /* ---------- Einkaufsliste ---------- */

    const passtZu = (a, b) => {
        if (norm(a) === norm(b)) return true;
        const ca = P.classify(a), cb = P.classify(b);
        /* „Nudeln“ auf der Liste passt zu Penne, aber Fusilli nicht zu Penne. */
        return !!(ca && cb && ca.name === cb.name && [norm(a), norm(b)].includes(norm(ca.name)));
    };
    function einkaufsliste(woche) {
        const state = P.getShopState(woche);
        let items = [];
        try { items = P.mitAenderungen(P.buildShoppingList(woche).items || [], state); } catch (e) { /* ohne Wochenkorb */ }
        const liste = items.filter(i => !(i.stock && !i.remaining && !state.dochKaufen.includes(i.key) && !state.gekauft.includes(i.key)) && !state.habeIch.includes(i.key))
            .map(i => ({ key: i.key, name: i.name }));
        state.eigene.forEach((e, i) => {
            const text = typeof e === 'string' ? e : e.text;
            liste.push({ key: `eigen:${i}:${norm(text)}`, name: text });
        });
        return { woche, state, liste };
    }

    /* ---------- Vorschläge ---------- */

    function vorschlaege(einkaeufe, mitListe) {
        const namen = bekannte(), gemerkt = merker(), je = new Map();
        const ek = mitListe ? einkaufsliste(P.currentWeek()) : null;
        einkaeufe.forEach(e => (e.artikel || []).forEach(a => {
            if (a[1] <= 0 || PFAND.test(a[0])) return;
            const k = KPBon.schluessel(a[0]);
            const kilo = a[4] > 0 ? (a[1] + (a[3] || 0)) / a[4] : 0;
            const id = k + (kilo ? '|kg' : '');
            const da = je.get(id);
            if (da) { da.menge += kilo || a[2] || 1; return; }
            const m = gemerkt[k] || {};
            const kein = KEIN_ESSEN.test(norm(a[0]));
            const v = m.name ? { name: m.name, sicher: true } : kein ? { name: a[0], sicher: false } : nameFuer(a[0], namen);
            je.set(id, {
                k, bon: a[0], name: v.name, sicher: v.sicher,
                menge: kilo || a[2] || 1, einheit: kilo ? 'kg' : m.einheit || einheitFuer(v.name),
                ort: ortFuer(v.name),
                an: !m.weg && (!!m.name || !kein)
            });
        }));
        const zeilen = [...je.values()];
        zeilen.forEach(z => {
            z.menge = Math.round(z.menge * 100) / 100;
            /* Über die Einkaufsliste schon eingeräumt? Dann nicht doppelt. */
            if (ek && z.an && ek.liste.some(o => ek.state.eingeraeumt.includes(o.key) && passtZu(z.name, o.name))) { z.an = false; z.schon = true; }
        });
        return zeilen.filter(z => z.an || z.schon).concat(zeilen.filter(z => !z.an && !z.schon));
    }

    /* ---------- Einräumen ---------- */

    /* Menge in die Einheit des Vorrat-Eintrags umrechnen, null = geht nicht */
    function umrechnen(menge, von, nach, groesse) {
        if (von === nach) return menge;
        const a = MASS[von], b = MASS[nach], g = groesse;
        if (a && b) return a[0] === b[0] ? menge * a[1] / b[1] : null;
        if (!a && g && von !== 'Stück') {
            if (g.unit === nach) return menge * g.amount;
            if (b && MASS[g.unit] && MASS[g.unit][0] === b[0]) return menge * g.amount * MASS[g.unit][1] / b[1];
        }
        if (a && g && MASS[g.unit] && MASS[g.unit][0] === a[0]) return menge * a[1] / (g.amount * MASS[g.unit][1]);
        if (!a && !b && !(g && g.unit === 'Stück')) return menge;
        return null;
    }

    function einraeumen(zeilen, mitListe) {
        const vorher = [P.KEYS.vorratDetails, P.KEYS.vorrat, 'kuechenpilotVorratEntfernt', KEY, 'kuechenpilotLagerorte', P.KEYS.einkauf, P.KEYS.kaeufe]
            .map(k => [k, localStorage.getItem(k)]);
        try {
            return ablegen(zeilen, mitListe);
        } catch (e) {
            /* ganz oder gar nicht */
            vorher.forEach(([k, v]) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (x) { /* egal */ } });
            throw e;
        }
    }
    function ablegen(zeilen, mitListe) {
        /* vor dem Einräumen nachsehen, danach gilt die Liste als „im Vorrat“ */
        const ek = mitListe ? einkaufsliste(P.currentWeek()) : null;
        const rein = zeilen.filter(z => z.an && z.name);
        const details = (P.getStockDetails() || []).map(d => Object.assign({}, d));
        let weg = P.readJson('kuechenpilotVorratEntfernt', []) || [];
        const gemerkt = merker(), ohneMenge = [];
        rein.forEach(z => {
            const d = imVorrat(details, z.name);
            if (d) {
                z.name = d.name;
                const g = P.packungsGroesse(d.name);
                const leer = !String(d.amount || '').trim();
                if (leer) {
                    /* Haken ohne Menge = 1 Packung, wie beim Einkaufszettel */
                    d.unit = z.einheit;
                    const eine = MASS[z.einheit] ? (g ? umrechnen(1, g.art, z.einheit, g) || 0 : 0) : 1;
                    d.amount = zahl(eine + z.menge);
                } else {
                    const hat = P.parseNumber(d.amount);
                    const dazu = hat === null ? null : umrechnen(z.menge, z.einheit, d.unit || z.einheit, g);
                    if (dazu === null) ohneMenge.push(d.name);
                    else { d.amount = zahl(hat + dazu); d.unit = d.unit || z.einheit; }
                }
            } else {
                const neu = { name: z.name, custom: !standard.includes(z.name), amount: zahl(z.menge), unit: z.einheit };
                if (neu.custom) neu.cat = abteilung(z.name);
                details.push(neu);
                weg = weg.filter(n => n !== z.name);
            }
            if (z.ort) P.setOrtFuer(z.name, z.ort);
        });
        P.saveStockDetails(details);
        if (JSON.stringify(P.getStockDetails()) !== JSON.stringify(details.map(d => { const c = Object.assign({}, d); delete c.checked; return c; }))) throw new Error('Speicher voll');
        schreibe('kuechenpilotVorratEntfernt', weg);

        zeilen.forEach(z => {
            if (z.an && z.name) gemerkt[z.k] = MASS[z.einheit] ? { name: z.name } : { name: z.name, einheit: z.einheit };
            /* Selbst abgewählt und kein bekanntes Lebensmittel: beim nächsten Mal gleich weglassen. */
            else if (z.abgewaehlt && !z.sicher) gemerkt[z.k] = { weg: true };
        });
        schreibe(KEY, gemerkt);

        /* Einkaufsliste: abhaken und als eingeräumt merken, damit dort nichts doppelt eingeräumt wird */
        if (!ek) return { anzahl: rein.length, ohneMenge };
        let geaendert = false;
        ek.liste.forEach(o => {
            if (ek.state.eingeraeumt.includes(o.key) || !rein.some(z => passtZu(z.name, o.name))) return;
            if (!ek.state.gekauft.includes(o.key)) { ek.state.gekauft.push(o.key); P.recordPurchase(o.name, true); }
            ek.state.eingeraeumt.push(o.key);
            geaendert = true;
        });
        if (geaendert) P.saveShopState(ek.woche, ek.state);
        return { anzahl: rein.length, ohneMenge };
    }

    window.KPBonVorrat = { bereit, bekannte, vorschlaege, einraeumen, einheitFuer, ortFuer, nameFuer, umrechnen, EINHEITEN, zahl };
})();
