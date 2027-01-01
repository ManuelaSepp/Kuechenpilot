/*
 * Gemeinsame Logik für Wochenkorb (Wochenplan) und Einkauf.
 * Alles bleibt im Browser (localStorage), es gibt keinen Server.
 *
 * Gespeicherte Daten:
 *   kuechenpilotWochenplan   { "2026-11-23": [ { id, menge } ] }   (Schlüssel = Datum des Tages)
 *   kuechenpilotPersonen      Zahl (Standard 2), auch von personen.html gesetzt
 *   kuechenpilotWoche         Montag der zuletzt angesehenen Woche ("2026-11-23")
 *   kuechenpilotEinkauf       { "<Montag>": { gekauft: [], habeIch: [], dochKaufen: [], eigene: [], eingeraeumt: [] } }
 *   Wochenplan-Einträge bekommen nach "Gekocht" { gekocht: "<Datum>" } und fallen aus der Einkaufsliste.
 *   kuechenpilotGrundvorratDetails  (kommt von vorrat.html)
 *   kuechenpilotKaeufe        { "<key>": { name, daten: ["2026-11-22", …], spaeter: "<Datum>" } }  (wann was gekauft wurde)
 *   kuechenpilotLaeden        { laeden: ["Lidl", …], zuordnung: { "<artikel>": "Lidl" | ["dm", "Rossmann"] }, reihenfolge: { "Lidl": ["Brot & Backwaren", …] }, weg: ["dm"] }  (wo was gekauft wird)
 */
(function () {
    const KEYS = {
        plan: 'kuechenpilotWochenplan',
        personen: 'kuechenpilotPersonen',
        woche: 'kuechenpilotWoche',
        einkauf: 'kuechenpilotEinkauf',
        vorrat: 'kuechenpilotGrundvorrat',
        vorratDetails: 'kuechenpilotGrundvorratDetails',
        kaeufe: 'kuechenpilotKaeufe',
        shake: 'kuechenpilotShakeTage'
    };

    const RECIPES = ((window.KP_REZEPTE || {}).rezepte || [])
        .filter(r => r.status !== 'unvollständig' && (r.zutaten || []).length);
    const BY_ID = new Map(RECIPES.map(r => [r.id, r]));

    /* ---------- Speicher ---------- */

    function readJson(key, fallback) {
        try {
            const value = JSON.parse(localStorage.getItem(key) || 'null');
            return value === null ? fallback : value;
        } catch (e) {
            return fallback;
        }
    }

    function writeJson(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ohne Speicher geht es trotzdem */ }
    }

    /* ---------- Lagerorte zu Hause (getrennt von den Supermarkt-Abteilungen) ----------
     * kuechenpilotLagerorte: { orte: ["Kühlschrank", …], zuordnung: { "<normalisiert>": "Ort" }, eigeneReihenfolge: true|false }
     * Orte stehen alphabetisch, bis jemand sie selbst verschiebt (dann gilt die gespeicherte Reihenfolge). 
     * Der Ort wird pro Artikel gemerkt, nicht pro Einkauf.
     * Unterorte stehen als ganzer Name in derselben Liste: "Großer Schrank › Schublade 1" (eine Ebene tief). */
    const LAGER_KEY = 'kuechenpilotLagerorte';
    const ORT_TRENNER = ' › ';
    const LAGER_STANDARD = ['Kühlschrank', 'Vorratsschrank', 'Tiefkühl', 'Keller'];

    function ortTeile(ort) {
        const i = String(ort).indexOf(ORT_TRENNER);
        return i < 0 ? { haupt: ort, unter: null } : { haupt: ort.slice(0, i), unter: ort.slice(i + ORT_TRENNER.length) };
    }
    /* Das Trennzeichen ist in eingetippten Namen nicht erlaubt. */
    function ortNameSauber(name) {
        return String(name || '').replace(/\s*›\s*/g, ' ').trim();
    }

    function leseLager() {
        const v = readJson(LAGER_KEY, null);
        const orte = v && Array.isArray(v.orte) && v.orte.length ? v.orte : LAGER_STANDARD.slice();
        /* Ein Unterort braucht immer seinen Hauptort (kann fehlen, wenn ein Gerät noch die alte App-Version hat). */
        orte.slice().forEach(o => {
            const { haupt, unter } = ortTeile(o);
            if (unter !== null && !orte.includes(haupt)) orte.splice(orte.indexOf(o), 0, haupt);
        });
        const zuordnung = v && v.zuordnung && typeof v.zuordnung === 'object' ? v.zuordnung : {};
        const eigeneReihenfolge = !!(v && v.eigeneReihenfolge);
        return { orte, zuordnung, eigeneReihenfolge };
    }

    /* Alle Orte in Anzeige-Reihenfolge: jeder Hauptort, direkt danach seine Unterorte. */
    function getLagerorte() {
        const lager = leseLager();
        const abc = (a, b) => a.localeCompare(b, 'de', { numeric: true });
        const orte = lager.eigeneReihenfolge ? lager.orte.slice() : lager.orte.slice().sort(abc);
        return orte.filter(o => ortTeile(o).unter === null)
            .flatMap(h => [h, ...orte.filter(o => { const t = ortTeile(o); return t.unter !== null && t.haupt === h; })]);
    }

    /* Orte auf derselben Ebene: alle Hauptorte bzw. alle Unterorte desselben Hauptorts. */
    function ortGeschwister(ort) {
        const { haupt, unter } = ortTeile(ort);
        return getLagerorte().filter(o => {
            const t = ortTeile(o);
            return unter === null ? t.unter === null : t.unter !== null && t.haupt === haupt;
        });
    }

    function hatEigeneOrtReihenfolge() {
        return leseLager().eigeneReihenfolge;
    }

    /* Ort vor einen anderen auf derselben Ebene stellen (vor = null: ans Ende). Ab dann gilt die eigene Reihenfolge. */
    function stelleLagerortVor(ort, vor) {
        const alle = getLagerorte();
        const ebene = ortGeschwister(ort).filter(o => o !== ort);
        if (!alle.includes(ort) || vor === ort) return false;
        const i = vor === null ? ebene.length : ebene.indexOf(vor);
        if (i < 0) return false;
        ebene.splice(i, 0, ort);
        const lager = leseLager();
        const { haupt, unter } = ortTeile(ort);
        const unterVon = h => alle.filter(o => ortTeile(o).unter !== null && ortTeile(o).haupt === h);
        const haupte = unter === null ? ebene : alle.filter(o => ortTeile(o).unter === null);
        lager.orte = haupte.flatMap(h => [h, ...(unter !== null && h === haupt ? ebene : unterVon(h))]);
        lager.eigeneReihenfolge = true;
        writeJson(LAGER_KEY, lager);
        return true;
    }

    /* Ort eine Stelle nach oben (-1) oder unten (+1) schieben. */
    function moveLagerort(ort, richtung) {
        const ebene = ortGeschwister(ort);
        const i = ebene.indexOf(ort);
        const j = i + richtung;
        if (i < 0 || j < 0 || j >= ebene.length) return false;
        return stelleLagerortVor(ort, richtung < 0 ? ebene[j] : (ebene[j + 1] || null));
    }

    /* Zurück zur alphabetischen Reihenfolge. */
    function sortLagerorteAlphabetisch() {
        const lager = leseLager();
        lager.eigeneReihenfolge = false;
        writeJson(LAGER_KEY, lager);
    }

    function addLagerort(name) {
        const ort = String(name || '').trim();
        const lager = leseLager();
        if (!ort) return lager.orte;
        if (!lager.orte.some(o => normalize(o) === normalize(ort))) lager.orte.push(ort);
        writeJson(LAGER_KEY, lager);
        return lager.orte;
    }

    /* Unterort anlegen; gibt den ganzen Namen zurück, oder null, wenn es ihn dort schon gibt. */
    function addUnterort(haupt, name) {
        const n = ortNameSauber(name);
        const lager = leseLager();
        if (!n || !lager.orte.includes(haupt) || ortTeile(haupt).unter !== null) return null;
        const ort = haupt + ORT_TRENNER + n;
        if (lager.orte.some(o => normalize(o) === normalize(ort))) return null;
        lager.orte.push(ort);
        writeJson(LAGER_KEY, lager);
        return ort;
    }

    /* Eigene Abteilungen im Vorrat: { eigene: ["Backzutaten", …], zuordnung: { "<artikel>": "Abteilung" }, namen: { "Kühlregal": "Kühltheke" } }
       namen = umbenannte Supermarkt-Abteilungen. Gespeichert und gerechnet wird überall mit dem ursprünglichen Namen,
       nur zum Anzeigen gilt abteilungsName(). */
    const ABT_KEY = 'kuechenpilotAbteilungen';
    function leseAbt() {
        const v = readJson(ABT_KEY, null);
        return {
            eigene: v && Array.isArray(v.eigene) ? v.eigene.filter(x => typeof x === 'string' && x.trim()) : [],
            zuordnung: v && v.zuordnung && typeof v.zuordnung === 'object' ? v.zuordnung : {},
            namen: v && v.namen && typeof v.namen === 'object' ? v.namen : {}
        };
    }
    function abteilungsName(abt) {
        const n = leseAbt().namen[abt];
        return typeof n === 'string' && n.trim() ? n : abt;
    }
    /* Abteilung zu einem eingetippten Namen, egal ob der angezeigte oder der ursprüngliche Name gemeint ist */
    function findeAbteilung(name) {
        const n = normalize(name), alle = vorratAbteilungen();
        return alle.find(a => normalize(abteilungsName(a)) === n) || alle.find(a => normalize(a) === n) || null;
    }
    /* Jede Abteilung umbenennen, eigene und die aus dem Supermarkt. Gibt '' zurück oder den Namen der Abteilung, die schon so heißt. */
    function abteilungUmbenennen(abt, neu) {
        const n = String(neu || '').replace(/\s+/g, ' ').trim();
        const a = leseAbt();
        if (a.eigene.includes(abt)) {
            const da = findeAbteilung(n);
            if (da && da !== abt) return abteilungsName(da);
            if (n && n !== abt) renameAbteilung(abt, n);
            return '';
        }
        const da = vorratAbteilungen().find(x => x !== abt && normalize(abteilungsName(x)) === normalize(n));
        if (da) return abteilungsName(da);
        if (!n || n === abt) delete a.namen[abt]; else a.namen[abt] = n;
        writeJson(ABT_KEY, a);
        return '';
    }
    function getEigeneAbteilungen() { return leseAbt().eigene; }
    function addAbteilung(name) {
        const n = String(name || '').trim();
        const a = leseAbt();
        if (!n) return null;
        const da = a.eigene.find(x => normalize(x) === normalize(n)) || findeAbteilung(n);
        if (da) return da;
        a.eigene.push(n);
        writeJson(ABT_KEY, a);
        return n;
    }
    function renameAbteilung(alt, neu) {
        const n = String(neu || '').trim();
        const a = leseAbt();
        const i = a.eigene.indexOf(alt);
        if (i < 0 || !n) return false;
        const da = findeAbteilung(n);
        if (da && da !== alt) return false;
        a.eigene[i] = n;
        Object.keys(a.zuordnung).forEach(k => { if (a.zuordnung[k] === alt) a.zuordnung[k] = n; });
        writeJson(ABT_KEY, a);
        /* auch in den Reihenfolgen der Läden, damit sie an ihrem Platz bleibt */
        const l = leseLaeden();
        const mit = Object.values(l.reihenfolge).filter(r => Array.isArray(r) && r.includes(alt));
        if (mit.length) {
            mit.forEach(r => { r[r.indexOf(alt)] = n; });
            writeJson(LADEN_KEY, l);
        }
        return true;
    }
    /* Löschen: die Sachen darin kommen wieder in ihre normale Abteilung */
    function removeAbteilung(name) {
        const a = leseAbt();
        a.eigene = a.eigene.filter(x => x !== name);
        Object.keys(a.zuordnung).forEach(k => { if (a.zuordnung[k] === name) delete a.zuordnung[k]; });
        writeJson(ABT_KEY, a);
    }
    function getAbteilungFuer(artikelName) { return leseAbt().zuordnung[normalize(artikelName)] || null; }
    function setAbteilungFuer(artikelName, abt) {
        const a = leseAbt();
        if (abt) a.zuordnung[normalize(artikelName)] = abt; else delete a.zuordnung[normalize(artikelName)];
        writeJson(ABT_KEY, a);
    }

    /* Läden: Wo wird was gekauft? Wird beim Artikel gemerkt, ohne Eintrag heißt „egal wo“. */
    const LADEN_KEY = 'kuechenpilotLaeden';
    /* Diese Läden stehen von selbst mit da, sobald jemand überhaupt nach Läden aufteilt. Sie werden beim Lesen ergänzt
       und nicht extra gespeichert, sonst könnte ein Gerät mit altem Stand die Wolke überschreiben.
       weg = davon gelöscht oder umbenannt, kommt nicht wieder. */
    const LADEN_STANDARD = ['dm', 'Rossmann'];
    const LADEN_VORSCHLAEGE = ['Lidl', 'Aldi', 'Edeka', 'Rewe', ...LADEN_STANDARD];
    function leseLaeden() {
        const v = readJson(LADEN_KEY, null);
        const laeden = v && Array.isArray(v.laeden) ? v.laeden.filter(x => typeof x === 'string' && x.trim()) : [];
        const weg = v && Array.isArray(v.weg) ? v.weg : [];
        if (laeden.length) LADEN_STANDARD.forEach(s => {
            if (!weg.includes(s) && !laeden.some(x => normalize(x) === normalize(s))) laeden.push(s);
        });
        return {
            laeden, weg,
            zuordnung: v && v.zuordnung && typeof v.zuordnung === 'object' ? v.zuordnung : {},
            reihenfolge: v && v.reihenfolge && typeof v.reihenfolge === 'object' ? v.reihenfolge : {}
        };
    }
    function ladenWeg(l, name) {
        const s = LADEN_STANDARD.find(x => normalize(x) === normalize(name));
        if (s && !l.weg.includes(s)) l.weg.push(s);
    }
    /* Bekannte Läden, die es noch nicht gibt (zum Antippen beim Anlegen) */
    function ladenVorschlaege() {
        const da = getLaeden().map(normalize);
        return LADEN_VORSCHLAEGE.filter(x => !da.includes(normalize(x)));
    }
    /* Abteilungen so, wie sie in diesem Laden kommen. Was in der gemerkten Reihenfolge fehlt
       (z. B. eine neue eigene Abteilung), steht hinter der Abteilung, nach der es sonst auch kommt. */
    function abteilungenImLaden(laden) {
        const normal = vorratAbteilungen();
        const eigene = laden ? leseLaeden().reihenfolge[laden] : null;
        if (!Array.isArray(eigene)) return normal;
        const liste = eigene.filter((a, i) => normal.includes(a) && eigene.indexOf(a) === i);
        normal.forEach((a, i) => {
            if (!liste.includes(a)) liste.splice(i ? liste.indexOf(normal[i - 1]) + 1 : 0, 0, a);
        });
        return liste;
    }
    function hatLadenReihenfolge(laden) { return Array.isArray(leseLaeden().reihenfolge[laden]); }
    /* liste = null: wieder die normale Reihenfolge */
    function setLadenReihenfolge(laden, liste) {
        const l = leseLaeden();
        if (!l.laeden.includes(laden)) return;
        if (liste) l.reihenfolge[laden] = liste.slice(); else delete l.reihenfolge[laden];
        writeJson(LADEN_KEY, l);
    }
    const ladenSauber = name => String(name || '').replace(/\s+/g, ' ').trim();
    function getLaeden() { return leseLaeden().laeden; }
    /* Laden anlegen; gibt den Namen zurück (auch, wenn es ihn schon gibt) */
    function addLaden(name) {
        const n = ladenSauber(name);
        if (!n) return null;
        const l = leseLaeden();
        const da = l.laeden.find(x => normalize(x) === normalize(n));
        if (da) return da;
        l.laeden.push(n);
        l.weg = l.weg.filter(x => normalize(x) !== normalize(n));
        writeJson(LADEN_KEY, l);
        return n;
    }
    function renameLaden(alt, neu) {
        const n = ladenSauber(neu);
        const l = leseLaeden();
        const i = l.laeden.indexOf(alt);
        if (i < 0 || !n || l.laeden.some((x, k) => k !== i && normalize(x) === normalize(n))) return false;
        l.laeden[i] = n;
        if (normalize(alt) !== normalize(n)) ladenWeg(l, alt);
        if (l.reihenfolge[alt]) { const r = l.reihenfolge[alt]; delete l.reihenfolge[alt]; l.reihenfolge[n] = r; }
        Object.keys(l.zuordnung).forEach(k => {
            const z = l.zuordnung[k];
            l.zuordnung[k] = Array.isArray(z) ? z.map(x => x === alt ? n : x) : z === alt ? n : z;
        });
        writeJson(LADEN_KEY, l);
        return true;
    }
    /* Löschen: die Sachen bleiben auf der Liste und sind wieder „egal wo“ */
    function removeLaden(name) {
        const l = leseLaeden();
        l.laeden = l.laeden.filter(x => x !== name);
        ladenWeg(l, name);
        delete l.reihenfolge[name];
        Object.keys(l.zuordnung).forEach(k => {
            const rest = [].concat(l.zuordnung[k]).filter(x => x !== name);
            if (!rest.length) delete l.zuordnung[k]; else l.zuordnung[k] = rest.length === 1 ? rest[0] : rest;
        });
        writeJson(LADEN_KEY, l);
    }
    /* Alle Läden, in denen es den Artikel gibt (leer = egal wo). Gespeichert wird ein Name oder, bei mehreren, eine Liste. */
    function getLaedenFuer(artikelName) {
        const l = leseLaeden();
        const da = [].concat(l.zuordnung[normalize(artikelName)] || []);
        return l.laeden.filter(x => da.includes(x));
    }
    function setLaedenFuer(artikelName, laeden) {
        const l = leseLaeden();
        const k = normalize(artikelName);
        if (!laeden.length) delete l.zuordnung[k]; else l.zuordnung[k] = laeden.length === 1 ? laeden[0] : laeden.slice();
        writeJson(LADEN_KEY, l);
    }
    function addLadenFuer(artikelName, laden) {
        const da = getLaedenFuer(artikelName);
        if (!da.includes(laden)) setLaedenFuer(artikelName, [...da, laden]);
    }

    /* Abteilungen im Vorrat: Supermarkt-Abteilungen, „Vorratsschrank“ aufgeteilt in diese Gruppen, dann eigene, Sonstiges zuletzt */
    const VORRAT_GRUPPEN = ['Mehl & Backen', 'Öl & Essig', 'Nudeln, Reis & Co.', 'Dosen & Gläser', 'Soßen & Würzen', 'Frühstück, Kaffee & Tee'];
    /* Gruppe im Vorratsschrank für einen Artikel raten (aus einkauf.html übernommen) */
    const VS_ZUORDNUNG = {"Weizenmehl Type 405": "Mehl & Backen", "Weizenmehl Type 550": "Mehl & Backen", "Dinkelmehl Type 630": "Mehl & Backen", "Vollkornmehl": "Mehl & Backen", "Speisestärke": "Mehl & Backen", "Zucker": "Mehl & Backen", "brauner Zucker": "Mehl & Backen", "Puderzucker": "Mehl & Backen", "Vanillezucker": "Mehl & Backen", "Backpulver": "Mehl & Backen", "Natron": "Mehl & Backen", "Trockenhefe": "Mehl & Backen", "Backkakao": "Mehl & Backen", "Sonnenblumenöl": "Öl & Essig", "Rapsöl": "Öl & Essig", "Olivenöl": "Öl & Essig", "Sesamöl": "Öl & Essig", "Zitronenöl": "Öl & Essig", "Balsamico": "Öl & Essig", "Weißweinessig": "Öl & Essig", "Apfelessig": "Öl & Essig", "Spaghetti": "Nudeln, Reis & Co.", "Penne": "Nudeln, Reis & Co.", "Lasagneplatten": "Nudeln, Reis & Co.", "Basmatireis": "Nudeln, Reis & Co.", "Risottoreis": "Nudeln, Reis & Co.", "Milchreis": "Nudeln, Reis & Co.", "Couscous": "Nudeln, Reis & Co.", "Bulgur": "Nudeln, Reis & Co.", "Paniermehl": "Nudeln, Reis & Co.", "gehackte Tomaten": "Dosen & Gläser", "passierte Tomaten": "Dosen & Gläser", "Tomatenmark": "Dosen & Gläser", "Kichererbsen": "Dosen & Gläser", "Kidneybohnen": "Dosen & Gläser", "weiße Bohnen": "Dosen & Gläser", "rote Linsen": "Dosen & Gläser", "Mais": "Dosen & Gläser", "Kokosmilch": "Dosen & Gläser", "Thunfisch": "Dosen & Gläser", "Gemüsebrühe": "Soßen & Würzen", "Sojasauce": "Soßen & Würzen", "Senf": "Soßen & Würzen", "Ketchup": "Soßen & Würzen", "Mayonnaise": "Soßen & Würzen", "Müsli": "Frühstück, Kaffee & Tee", "Granola": "Frühstück, Kaffee & Tee", "Cornflakes": "Frühstück, Kaffee & Tee", "Haferflocken": "Frühstück, Kaffee & Tee", "Zwieback": "Frühstück, Kaffee & Tee", "Honig": "Frühstück, Kaffee & Tee", "Marmelade": "Frühstück, Kaffee & Tee", "Nussaufstrich": "Frühstück, Kaffee & Tee", "Erdnussbutter": "Frühstück, Kaffee & Tee", "Ahornsirup": "Frühstück, Kaffee & Tee", "Rosinen": "Frühstück, Kaffee & Tee", "Trinkkakao": "Frühstück, Kaffee & Tee", "Kondensmilch": "Frühstück, Kaffee & Tee", "Mandeldrink": "Frühstück, Kaffee & Tee", "Kaffeebohnen": "Frühstück, Kaffee & Tee", "gemahlener Kaffee": "Frühstück, Kaffee & Tee", "schwarzer Tee": "Frühstück, Kaffee & Tee", "grüner Tee": "Frühstück, Kaffee & Tee", "Kräutertee": "Frühstück, Kaffee & Tee", "Früchtetee": "Frühstück, Kaffee & Tee"};
    const VS_WOERTER = [
        [/preiselbeeren|kapern/, 'Dosen & Gläser'],
        [/kaffee|\btee\b|tee$|teebeutel|kakao|cappuccino|espresso|muesli|granola|cornflakes|haferflocken|honig|marmelade|konfituere|aufstrich|nutella|zwieback|sirup|rosinen|kondensmilch/, 'Frühstück, Kaffee & Tee'],
        [/nudel|spaghetti|penne|fusilli|lasagne|reis|couscous|bulgur|quinoa|linsen|graupen|polenta|gnocchi/, 'Nudeln, Reis & Co.'],
        [/mehl|zucker|backpulver|hefe|natron|staerke|vanill|backkakao|puderzucker|kuvertuere|streusel|gelatine/, 'Mehl & Backen'],
        [/\boel\b|oel$|olivenoel|rapsoel|essig|balsamico/, 'Öl & Essig'],
        [/dose|konserve|tomaten|bohnen|kichererbsen|mais\b|kokosmilch|thunfisch|glas\b|oliven|gurken|sauerkraut/, 'Dosen & Gläser'],
        [/sauce|sosse|ketchup|senf|mayo|bruehe|bouillon|bruehwuerfel|pesto|dressing/, 'Soßen & Würzen']
    ];
    function vorratGruppe(name, eintrag) {
        if (eintrag && typeof eintrag === 'object' && eintrag.gruppe && VORRAT_GRUPPEN.includes(eintrag.gruppe)) return eintrag.gruppe;
        if (VS_ZUORDNUNG[name]) return VS_ZUORDNUNG[name];
        const c = classify(name);
        if (c && VS_ZUORDNUNG[c.name]) return VS_ZUORDNUNG[c.name];
        const n = normalize(name);
        const t = VS_WOERTER.find(([re]) => re.test(n));
        return t ? t[1] : '';
    }

    function vorratAbteilungen() {
        const liste = [];
        CATEGORY_ORDER.forEach(c => {
            if (c === CAT.trocken) liste.push(...VORRAT_GRUPPEN);
            else if (c !== CAT.sonst) liste.push(c);
        });
        getEigeneAbteilungen().forEach(e => { if (!liste.includes(e)) liste.push(e); });
        liste.push(CAT.sonst);
        return liste;
    }
    /* Gewählte Abteilung merken; gibt die Supermarkt-Abteilung zum Speichern zurück */
    function abteilungSetzen(artikelName, wahl) {
        if (!wahl) return '';
        if (CATEGORY_ORDER.includes(wahl)) { setAbteilungFuer(artikelName, null); return wahl; }
        setAbteilungFuer(artikelName, wahl);
        return VORRAT_GRUPPEN.includes(wahl) ? CAT.trocken : CAT.sonst;
    }

    function getOrtFuer(artikelName) {
        const ort = leseLager().zuordnung[normalize(artikelName)];
        return ort && leseLager().orte.includes(ort) ? ort : null;
    }

    function setOrtFuer(artikelName, ort) {
        const lager = leseLager();
        if (!lager.orte.includes(ort)) lager.orte.push(ort);
        lager.zuordnung[normalize(artikelName)] = ort;
        writeJson(LAGER_KEY, lager);
    }

    /* Umbenennen: „neu“ ist nur der eigene Name (bei Unterorten ohne den Hauptort). Unterorte ziehen mit um.
     * Gibt den neuen ganzen Namen zurück, oder false, wenn es ihn schon gibt. */
    function renameLagerort(alt, neu) {
        const n = ortNameSauber(neu);
        const lager = leseLager();
        const i = lager.orte.indexOf(alt);
        if (i < 0 || !n) return false;
        const { haupt, unter } = ortTeile(alt);
        const name = unter === null ? n : haupt + ORT_TRENNER + n;
        if (lager.orte.some((o, k) => k !== i && normalize(o) === normalize(name))) return false;
        const um = o => o === alt ? name : (unter === null && o.startsWith(alt + ORT_TRENNER) ? name + o.slice(alt.length) : o);
        lager.orte = lager.orte.map(um);
        Object.keys(lager.zuordnung).forEach(k => { lager.zuordnung[k] = um(lager.zuordnung[k]); });
        writeJson(LAGER_KEY, lager);
        return name;
    }

    /* Hauptort löschen: Unterorte gehen mit, die Sachen darin bekommen wieder ihren vorgeschlagenen Platz.
     * Unterort löschen: Die Sachen darin bleiben im Hauptort. Der letzte Hauptort bleibt. */
    function removeLagerort(ort) {
        const lager = leseLager();
        if (!lager.orte.includes(ort)) return false;
        const { haupt, unter } = ortTeile(ort);
        if (unter === null && lager.orte.filter(o => ortTeile(o).unter === null).length <= 1) return false;
        const weg = o => o === ort || (unter === null && String(o).startsWith(ort + ORT_TRENNER));
        lager.orte = lager.orte.filter(o => !weg(o));
        Object.keys(lager.zuordnung).forEach(k => {
            if (!weg(lager.zuordnung[k])) return;
            if (unter === null) delete lager.zuordnung[k]; else lager.zuordnung[k] = haupt;
        });
        writeJson(LAGER_KEY, lager);
        return true;
    }

    /* Vorschlag, solange noch kein Ort gemerkt ist: nach Abteilung. */
    const LAGER_VORSCHLAG = {
        'Fleisch & Fisch': 'Kühlschrank',
        'Wurstwaren': 'Kühlschrank',
        'Kühlregal': 'Kühlschrank',
        'Tiefkühl': 'Tiefkühl'
    };

    function vorschlagOrt(artikelName, category) {
        const gemerkt = getOrtFuer(artikelName);
        if (gemerkt) return gemerkt;
        const orte = getLagerorte();
        const wunsch = LAGER_VORSCHLAG[category] || 'Vorratsschrank';
        return orte.includes(wunsch) ? wunsch : orte[0];
    }

    function getPersonen() {
        const fallback = (window.KPPortionen && window.KPPortionen.STANDARD_PERSONEN) || 2;
        const n = Number(readJson(KEYS.personen, fallback));
        return Number.isFinite(n) && n >= 1 ? Math.round(n) : fallback;
    }

    function setPersonen(n) {
        writeJson(KEYS.personen, Math.max(1, Math.min(20, Math.round(n))));
    }

    /* ---------- Datum und Woche ---------- */

    const DAY_NAMES = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
    const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

    function isoDate(d) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function parseIso(text) {
        const [y, m, d] = String(text).split('-').map(Number);
        return new Date(y, (m || 1) - 1, d || 1);
    }

    function mondayOf(date) {
        const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        const shift = (d.getDay() + 6) % 7;
        d.setDate(d.getDate() - shift);
        return d;
    }

    function addDays(date, n) {
        const d = new Date(date);
        d.setDate(d.getDate() + n);
        return d;
    }

    function currentWeek() {
        const saved = readJson(KEYS.woche, null);
        const thisWeek = isoDate(mondayOf(new Date()));
        /* Eine vergangene Woche nicht wieder öffnen, dann lieber die aktuelle. */
        if (typeof saved === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(saved) && saved >= thisWeek) return saved;
        return thisWeek;
    }

    function setWeek(monday) {
        writeJson(KEYS.woche, monday);
    }

    function shiftWeek(monday, n) {
        return isoDate(addDays(parseIso(monday), 7 * n));
    }

    function weekDays(monday) {
        const start = parseIso(monday);
        return DAY_NAMES.map((name, i) => {
            const d = addDays(start, i);
            return { key: isoDate(d), name, short: name.slice(0, 2), date: d, label: `${d.getDate()}. ${MONTHS[d.getMonth()]}` };
        });
    }

    function weekLabel(monday) {
        const s = parseIso(monday);
        const e = addDays(s, 6);
        const thisWeek = isoDate(mondayOf(new Date()));
        let prefix = '';
        if (monday === thisWeek) prefix = 'Diese Woche · ';
        else if (monday === shiftWeek(thisWeek, 1)) prefix = 'Nächste Woche · ';
        const left = s.getMonth() === e.getMonth() ? `${s.getDate()}.` : `${s.getDate()}. ${MONTHS[s.getMonth()]}`;
        return `${prefix}${left} – ${e.getDate()}. ${MONTHS[e.getMonth()]}`;
    }

    /* ---------- Wochenplan ---------- */

    function getPlan() {
        const plan = readJson(KEYS.plan, {});
        return plan && typeof plan === 'object' && !Array.isArray(plan) ? plan : {};
    }

    function savePlan(plan) {
        /* leere Tage nicht speichern */
        Object.keys(plan).forEach(k => { if (!Array.isArray(plan[k]) || !plan[k].length) delete plan[k]; });
        writeJson(KEYS.plan, plan);
    }

    /*
     * Umrechnung wie auf der Rezeptseite: Personen-Rezepte nach Personenzahl,
     * Rezepte mit Laib/Blech/Stück nach dieser Anzahl.
     * Ist assets/scripts/portionen.js (KPPortionen) geladen, wird dessen Rechnung benutzt.
     */
    function portionen() {
        return window.KPPortionen || null;
    }

    function planArt(recipe) {
        return recipe && recipe.portionsEinheit ? 'stueck' : 'personen';
    }

    function defaultMenge(recipe) {
        if (planArt(recipe) === 'stueck') {
            const kp = portionen();
            return kp ? kp.standard(recipe) || 1 : Number(recipe.portionen) || 1;
        }
        return getPersonen();
    }

    /* ---------- Shake-Tage ----------
     * kuechenpilotShakeTage = { "2026-12-16": [0] }  (Nummern der Personen, die an dem Tag Shakes trinken)
     * Wer Shakes trinkt, isst beim Gericht nur eine halbe Portion. Pro Person und Tag 2 Shakes
     * mit je 500 ml Mandeldrink und 300 kcal.
     */
    const SHAKE = { anteil: 0.5, proTag: 2, mlProShake: 500, kcal: 300 };

    function getShakeTage() {
        const v = readJson(KEYS.shake, {});
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    }

    function shakePersonen(dayKey) {
        const ids = getShakeTage()[dayKey];
        return Array.isArray(ids) ? ids.filter(i => Number.isInteger(i) && i >= 0 && i < getPersonen()) : [];
    }

    function setShakePersonen(dayKey, ids) {
        const all = getShakeTage();
        const clean = [...new Set((ids || []).filter(i => Number.isInteger(i) && i >= 0))].sort((a, b) => a - b);
        if (clean.length) all[dayKey] = clean; else delete all[dayKey];
        writeJson(KEYS.shake, all);
    }

    function nextDayKey(dayKey) {
        return isoDate(addDays(parseIso(dayKey), 1));
    }

    function prevDayKey(dayKey) {
        return isoDate(addDays(parseIso(dayKey), -1));
    }

    /* Gerichte vom Vortag, die für zwei Tage gekocht werden: am Tag danach gibt es Reste. */
    function resteFuer(dayKey, plan) {
        plan = plan || getPlan();
        const vortag = prevDayKey(dayKey);
        return (plan[vortag] || [])
            .map((entry, index) => ({ entry, index, vonTag: vortag, recipe: BY_ID.get(entry.id) }))
            .filter(x => x.recipe && Number(x.entry.tage) === 2);
    }

    /* Wirksame Personenzahl an einem Tag: Portionsgrößen + halbe Portion für Shake-Trinker. */
    function wirksamAmTag(entry, recipe, dayKey) {
        const menge = Number(entry.menge) || defaultMenge(recipe);
        const kp = portionen();
        if (!kp || !kp.wirksam) return menge;
        const ids = Array.isArray(entry.personen) ? entry.personen : null;
        let wert = kp.wirksam(menge, ids);
        if (dayKey) {
            const liste = kp.gespeichertePersonen ? kp.gespeichertePersonen() : [];
            const dabei = ids || Array.from({ length: getPersonen() }, (_, i) => i);
            shakePersonen(dayKey).filter(i => dabei.includes(i)).forEach(i => {
                const anteil = kp.portionProzent ? kp.portionProzent(liste[i]) / 100 : 1;
                wert -= anteil * (1 - SHAKE.anteil);
            });
        }
        return Math.max(0.5, Math.round(wert * 100) / 100);
    }

    function factorFor(entry, recipe, dayKey) {
        const menge = Number(entry.menge) || defaultMenge(recipe);
        const kp = portionen();
        const zweiTage = Number(entry.tage) === 2;
        /* Personen-Rezepte: Portionsgrößen der Personen einrechnen (z. B. Kind 60 %), Shake-Tage halbe Portion. */
        if (kp && kp.wirksam && planArt(recipe) === 'personen') {
            let wert = wirksamAmTag(entry, recipe, dayKey);
            if (zweiTage) wert += dayKey ? wirksamAmTag(entry, recipe, nextDayKey(dayKey)) : wert;
            return kp.faktor(recipe, wert);
        }
        const ziel = zweiTage ? menge * 2 : menge;
        if (kp) return kp.faktor(recipe, ziel);
        return ziel / (Number(recipe.portionen) || 1);
    }

    function mengeLabel(recipe, menge) {
        const kp = portionen();
        if (kp) return kp.beschriftung(recipe, menge);
        if (planArt(recipe) === 'stueck') return `${menge} ${recipe.portionsEinheit}`;
        return `${menge} ${menge === 1 ? 'Person' : 'Personen'}`;
    }

    function weekEntries(monday, plan) {
        plan = plan || getPlan();
        const out = [];
        weekDays(monday).forEach(day => {
            (plan[day.key] || []).forEach((entry, index) => {
                const recipe = BY_ID.get(entry.id);
                if (recipe) out.push({ day, entry, index, recipe });
            });
        });
        return out;
    }

    /* ---------- Zutaten verstehen ---------- */

    function normalize(text) {
        return String(text || '')
            .toLowerCase()
            .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
            .normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };

    function parseNumber(text) {
        let t = String(text || '').replace(/ca\.?/gi, '').trim();
        if (!t) return null;
        /* Spannen wie "1–2" oder "150-200": den größeren Wert nehmen, damit genug da ist. */
        const parts = t.split(/\s*[–-]\s*/);
        if (parts.length > 1) t = parts[parts.length - 1];
        let value = 0;
        let found = false;
        const frac = t.match(/[½¼¾⅓⅔⅛]/);
        if (frac) { value += FRACTIONS[frac[0]]; found = true; t = t.replace(frac[0], ''); }
        const slash = t.match(/(\d+)\s*\/\s*(\d+)/);
        if (slash) { value += Number(slash[1]) / Number(slash[2]); found = true; t = t.replace(slash[0], ''); }
        const num = t.match(/\d+(?:[.,]\d+)?/);
        if (num) { value += Number(num[0].replace(',', '.')); found = true; }
        return found ? value : null;
    }

    const UNIT_ALIASES = {
        '': 'Stück', 'stk': 'Stück', 'stück': 'Stück',
        'pck.': 'Päckchen', 'pck': 'Päckchen', 'packung': 'Päckchen', 'päckchen': 'Päckchen',
        'kleines stück': 'Stück'
    };

    function normUnit(unit) {
        const u = String(unit || '').trim();
        const key = u.toLowerCase();
        return Object.prototype.hasOwnProperty.call(UNIT_ALIASES, key) ? UNIT_ALIASES[key] : u;
    }

    /* Grundeinheit, damit sich g/kg und ml/l zusammenrechnen lassen. */
    function toBase(amount, unit) {
        const u = String(unit || '').toLowerCase();
        if (u === 'kg') return { amount: amount * 1000, unit: 'g' };
        if (u === 'l') return { amount: amount * 1000, unit: 'ml' };
        return { amount, unit: normUnit(unit) };
    }

    const CAT = {
        gemuese: 'Obst & Gemüse',
        fleisch: 'Fleisch & Fisch',
        wurst: 'Wurstwaren',
        kuehl: 'Kühlregal',
        brot: 'Brot & Backwaren',
        trocken: 'Vorratsschrank',
        gewuerz: 'Gewürze & Kräuter',
        tk: 'Tiefkühl',
        sonst: 'Sonstiges'
    };
    /* Anzeige-Name einer Abteilung: „Vorratsschrank“ gibt es nur als Ort, die Abteilung heißt „Trockenes & Haltbares“ */
    function katName(c) { return c === CAT.trocken ? 'Trockenes & Haltbares' : c; }
    const CATEGORY_ORDER = [CAT.gemuese, CAT.fleisch, CAT.wurst, CAT.kuehl, CAT.brot, CAT.trocken, CAT.gewuerz, CAT.tk, CAT.sonst];

    const EIGENER_NAME = ''; // Abteilung ist klar, der Name bleibt aber wie eingetragen

    /*
     * Regeln: Suchmuster (auf normalisiertem Namen) → einheitlicher Name + Abteilung im Laden.
     * Die Reihenfolge ist wichtig: spezielle Begriffe zuerst (Paprikapulver vor Paprika).
     */
    const RULES = [
        [/^(lauwarmes |warmes |kaltes |etwas )?wasser\b|gurkenwasser|dosieren|geschmack|belieben/, null],
        /* Genauere Grundvorrat-Namen (vor den allgemeinen Regeln, damit z. B. Apfelessig kein Apfel wird). */
        [/milchreis/, 'Milchreis', CAT.trocken],
        [/paniermehl|panko/, 'Paniermehl', CAT.trocken],
        [/kraeutertee|fruechtetee|gruener tee|schwarzer tee|\btee\b/, 'Tee', CAT.trocken],
        [/kaffee/, 'Kaffee', CAT.trocken],
        [/kokosmilch/, 'Kokosmilch', CAT.trocken],
        [/kondensmilch/, 'Kondensmilch', CAT.trocken],
        [/mandeldrink|mandelmilch/, 'Mandeldrink', CAT.trocken],
        [/erdnussbutter/, 'Erdnussbutter', CAT.trocken],
        [/kichererbsen/, 'Kichererbsen', CAT.trocken],
        [/zitronenoel/, 'Zitronenöl', CAT.trocken],
        [/essig|balsamico/, 'Essig', CAT.trocken],
        [/gehackte tomaten|stueckige tomaten/, 'Dosentomaten', CAT.trocken],
        [/penne|fusilli|rigatoni|farfalle|makkaroni|maccheroni/, 'Nudeln', CAT.trocken],
        [/karotte/, 'Möhren', CAT.gemuese],
        [/schalotte/, 'Schalotten', CAT.gemuese],
        [/bierschinken/, 'Bierschinken', CAT.wurst],
        [/tk-lachs|lachs/, 'Lachs', CAT.fleisch],
        [/seelachs/, 'Seelachsfilet', CAT.fleisch],
        [/kabeljau/, 'Kabeljaufilet', CAT.fleisch],
        [/haehnchen/, 'Hähnchenbrust', CAT.fleisch],
        [/pute/, 'Putenbrust', CAT.fleisch],
        [/rinderhack/, 'Rinderhackfleisch', CAT.fleisch],
        [/hackfleisch/, 'Hackfleisch', CAT.fleisch],
        [/schweinefilet/, 'Schweinefilet', CAT.fleisch],
        [/bacon/, 'Bacon', CAT.fleisch],
        [/speck/, 'Speck', CAT.fleisch],
        [/salami/, 'Salami', CAT.fleisch],
        [/kochschinken|schinken/, 'Kochschinken', CAT.fleisch],
        [/kasseler/, 'Kasseler', CAT.fleisch],
        [/pesto/, 'Pesto', CAT.trocken],
        [/kaesekrainer/, 'Käsekrainer', CAT.fleisch],

        [/paprikapulver|paprika,? edelsuess/, 'Paprikapulver', CAT.gewuerz, 'gewuerz'],
        [/knoblauchpulver/, 'Knoblauchpulver', CAT.gewuerz, 'gewuerz'],
        [/currypulver|^curry/, 'Currypulver', CAT.gewuerz, 'gewuerz'],
        [/cayenne/, 'Cayennepfeffer', CAT.gewuerz, 'gewuerz'],
        [/pfefferbeisser/, 'Pfefferbeißer', CAT.wurst],
        [/pfeffer/, 'Pfeffer', CAT.gewuerz],
        [/meersalz|^salz|\b(g|tl|el|prisen?) salz\b/, 'Salz', CAT.gewuerz],
        [/muskat/, 'Muskat', CAT.gewuerz, 'gewuerz'],
        [/majoran/, 'Majoran', CAT.gewuerz, 'gewuerz'],
        [/zimt/, 'Zimt', CAT.gewuerz, 'gewuerz'],
        [/kuemmel/, 'Kümmel', CAT.gewuerz, 'gewuerz'],
        [/garam masala/, 'Garam Masala', CAT.gewuerz, 'gewuerz'],
        [/oregano/, 'Oregano', CAT.gewuerz, 'gewuerz'],
        [/thymian/, 'Thymian', CAT.gewuerz, 'gewuerz'],
        [/lorbeer/, 'Lorbeerblätter', CAT.gewuerz, 'gewuerz'],
        [/rosmarin/, 'Rosmarin', CAT.gewuerz, 'gewuerz'],
        [/italienische kraeuter/, 'Italienische Kräuter', CAT.gewuerz, 'gewuerz'],
        [/graf koks|rauchige drecksau/, 'Grillgewürz', CAT.gewuerz, 'gewuerz'],
        [/gemahlener ingwer/, 'Ingwer', CAT.gewuerz, 'gewuerz'],
        [/^(etwas )?chili$/, 'Chili', CAT.gewuerz, 'gewuerz'],
        [/petersilie/, 'Petersilie', CAT.gewuerz, 'kraeuter'],
        [/schnittlauch/, 'Schnittlauch', CAT.gewuerz, 'kraeuter'],
        [/^(?!.*(pesto|sosse|sauce|tomate|\bmit\b)).*\bbasilikum\b/, 'Basilikum', CAT.gewuerz, 'kraeuter'],
        [/^(?!.*(gurke|sosse|sauce|lachs|\bmit\b)).*\bdill\b/, 'Dill', CAT.gewuerz, 'kraeuter'],
        [/salbei/, 'Salbei', CAT.gewuerz, 'kraeuter'],
        [/gehackte kraeuter|^kraeuter/, 'Kräuter', CAT.gewuerz, 'kraeuter'],

        [/fruehlingszwiebel/, 'Frühlingszwiebeln', CAT.gemuese],
        [/roestzwiebel/, 'Röstzwiebeln', CAT.trocken],
        [/zwiebel/, 'Zwiebeln', CAT.gemuese],
        [/knoblauch/, 'Knoblauch', CAT.gemuese],
        [/kartoffel/, 'Kartoffeln', CAT.gemuese],
        [/moehre/, 'Möhren', CAT.gemuese],
        [/zucchini/, 'Zucchini', CAT.gemuese],
        [/getrocknete tomaten/, 'Getrocknete Tomaten', CAT.trocken],
        [/passierte tomaten|geschaelte tomaten|dosentomaten/, 'Dosentomaten', CAT.trocken],
        [/tomatenmark/, 'Tomatenmark', CAT.trocken],
        [/tomate/, 'Tomaten', CAT.gemuese],
        [/paprika/, 'Paprika', CAT.gemuese],
        [/chilischote/, 'Chilischote', CAT.gemuese],
        [/blumenkohl/, 'Blumenkohl', CAT.gemuese],
        [/brokkoli/, 'Brokkoli', CAT.gemuese],
        [/kohlrabi/, 'Kohlrabi', CAT.gemuese],
        [/spitzkohl/, 'Spitzkohl', CAT.gemuese],
        [/weisskohl/, 'Weißkohl', CAT.gemuese],
        [/rotkohl/, 'Rotkohl', CAT.gemuese],
        [/lauch/, 'Lauch', CAT.gemuese],
        [/kuerbis/, 'Hokkaido-Kürbis', CAT.gemuese],
        [/champignon/, 'Champignons', CAT.gemuese],
        [/salatgurke/, 'Salatgurke', CAT.gemuese],
        [/gewuerzgurke/, 'Gewürzgurken', CAT.trocken],
        [/avocado/, 'Avocado', CAT.gemuese],
        [/ingwer/, 'Ingwer', CAT.gemuese],
        [/aepfel|apfel/, 'Äpfel', CAT.gemuese],
        [/birne/, 'Birnen', CAT.gemuese],
        [/aprikose/, 'Aprikosen', CAT.gemuese],
        [/ananas/, 'Ananas', CAT.gemuese],
        [/limettensaft/, 'Limettensaft', CAT.trocken],
        [/zitronensaft/, 'Zitronensaft', CAT.kuehl],
        [/zitrone/, 'Zitrone', CAT.gemuese],
        [/spinat/, 'Spinat', CAT.tk],
        [/erbsen/, 'Erbsen', CAT.tk],
        [/edamame/, 'Edamame', CAT.tk],

        [/eigelb|\bei(er)?\b/, 'Eier', CAT.kuehl],
        [/buttermilch/, 'Buttermilch', CAT.kuehl],
        [/milch/, 'Milch', CAT.kuehl],
        [/butterschmalz/, 'Butterschmalz', CAT.kuehl],
        [/kraeuterbutter/, 'Kräuterbutter', CAT.kuehl],
        [/butter(?!milch|kaese)/, 'Butter', CAT.kuehl],
        [/kraeuterfrischkaese/, 'Kräuterfrischkäse', CAT.kuehl],
        [/koerniger frischkaese/, 'Körniger Frischkäse', CAT.kuehl],
        [/frischkaese/, 'Frischkäse', CAT.kuehl],
        [/quark/, 'Quark', CAT.kuehl],
        [/skyr/, 'Skyr', CAT.kuehl],
        [/joghurt/, 'Joghurt', CAT.kuehl],
        [/creme fraiche/, 'Crème fraîche', CAT.kuehl],
        [/sahne|kochcreme/, 'Sahne', CAT.kuehl],
        [/ricotta/, 'Ricotta', CAT.kuehl],
        [/mozzarella/, 'Mozzarella', CAT.kuehl],
        [/parmesan/, 'Parmesan', CAT.kuehl],
        [/cheddar/, 'Cheddar', CAT.kuehl],
        [/\bbrie/, 'Briekäse', CAT.kuehl],
        [/camembert/, 'Camembert', CAT.kuehl],
        [/\bfeta|hirtenkaese|schafskaese/, 'Feta', CAT.kuehl],
        [/leberkaese|fleischkaese/, 'Leberkäse', CAT.wurst],
        /* „Käse“ sind nur Sorten zum Reiben oder in Scheiben. Alle anderen (Ziegenkäse, Harzer Käse …)
           behalten ihren eigenen Namen, damit sie nicht für geriebenen Käse gehalten werden. */
        [/^((etwas|frisch|fein|grob|geriebene[rsn]?|fettreduzierte[rsn]?|milde[rsn]?|junge[rsn]?|wuerzige[rsn]?) )*kaese\b|(reibe?|streu|gratin|pizza|schnitt|scheiben|butter|berg)kaese\b|gouda|emmentaler|edamer/, 'Käse', CAT.kuehl],
        [/kaese\b/, EIGENER_NAME, CAT.kuehl],
        [/tortellini/, 'Tortellini', CAT.kuehl],
        [/filoteig|fruehlingsrollen/, 'Teigblätter', CAT.kuehl],

        [/toast/, 'Toastbrot', CAT.brot],
        [/broetchen/, 'Brötchen', CAT.brot],

        [/dinkelmehl/, 'Dinkelmehl', CAT.trocken],
        [/roggenmehl/, 'Roggenmehl', CAT.trocken],
        [/mehl/, 'Mehl', CAT.trocken],
        [/speisestaerke/, 'Speisestärke', CAT.trocken],
        [/vanillezucker/, 'Vanillezucker', CAT.trocken],
        [/puderzucker/, 'Puderzucker', CAT.trocken],
        [/zucker/, 'Zucker', CAT.trocken],
        [/agavendicksaft/, 'Agavendicksaft', CAT.trocken],
        [/backpulver/, 'Backpulver', CAT.trocken],
        [/hefe/, 'Trockenhefe', CAT.trocken],
        [/haferflocken/, 'Haferflocken', CAT.trocken],
        [/paniermehl|panko/, 'Paniermehl', CAT.trocken],
        [/lasagneplatten/, 'Lasagneplatten', CAT.trocken],
        [/nudeln|spaghetti|tagliatelle/, 'Nudeln', CAT.trocken],
        [/risottoreis/, 'Risottoreis', CAT.trocken],
        [/reis/, 'Reis', CAT.trocken],
        [/gemuesebruehe|bruehe/, 'Gemüsebrühe', CAT.trocken],
        [/sesamoel/, 'Sesamöl', CAT.trocken],
        [/olivenoel/, 'Olivenöl', CAT.trocken],
        [/oel\b|oelspray|pflanzenoel/, 'Speiseöl', CAT.trocken],
        [/essig/, 'Essig', CAT.trocken],
        [/hoisin/, 'Hoisin-Sauce', CAT.trocken],
        [/soja/, 'Sojasauce', CAT.trocken],
        [/senf/, 'Senf', CAT.trocken],
        [/ketchup/, 'Ketchup', CAT.trocken],
        [/worcester/, 'Worcestersoße', CAT.trocken],
        [/sweet.?chili.*(sosse|sauce)/, 'Sweet-Chili-Soße', CAT.trocken],
        [/\bkapern\b/, 'Kapern', CAT.trocken],
        [/\bmayo(nnaise)?\b/, 'Mayonnaise', CAT.trocken],
        [/\b(bbq|barbecue)\b.*(sosse|sauce)/, 'BBQ-Soße', CAT.trocken],
        [/honig/, 'Honig', CAT.trocken],
        [/erdnussbutter/, 'Erdnussbutter', CAT.trocken],
        [/erdnuesse/, 'Erdnüsse', CAT.trocken],
        [/haselnuess/, 'Gemahlene Haselnüsse', CAT.trocken],
        [/walnuess/, 'Walnüsse', CAT.trocken],
        [/sonnenblumenkerne/, 'Sonnenblumenkerne', CAT.trocken],
        [/sesam/, 'Sesam', CAT.trocken],
        [/rosinen/, 'Rosinen', CAT.trocken],
        [/weisswein/, 'Weißwein', CAT.sonst],
        [/mineralwasser/, 'Mineralwasser', CAT.sonst],
        [/obstsaft/, 'Obstsaft', CAT.sonst]
    ];

    /* Beschreibende Wörter, die für den Einkauf egal sind. */
    function cleanName(name) {
        return String(name || '')
            .replace(/\([^)]*\)/g, '')
            .replace(/[„“"]/g, '')
            .replace(/^optional:\s*/i, '')
            .replace(/^(etwas|ca\.)\s+/i, '')
            .replace(/\s+(nach (geschmack|belieben)|zum (bestäuben|bestreichen|abschmecken|einweichen|vorkochen.*)|für die form|zimmerwarm|vorsichtig dosieren|ohne haut)\b.*$/i, '')
            .replace(/,.*$/, '')
            .trim();
    }

    function stripParens(text) {
        return String(text || '').replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    }

    /* "Salz, Pfeffer und Muskat" ohne Menge → drei einzelne Zutaten. */
    function splitList(zutat) {
        const whole = stripParens(zutat.name || zutat.text).replace(/^(etwas|optional:)\s+/i, '');
        const hasAmount = parseNumber(zutat.menge) !== null;
        if (!hasAmount && /,|\s(und|&)\s/.test(whole)) {
            const pieces = whole
                .split(/\s*,\s*|\s+und\/oder\s+|\s+und\s+|\s*&\s*/)
                .map(p => p.trim())
                .filter(Boolean);
            if (pieces.length > 1 && pieces.every(p => p.split(' ').length <= 3)) return pieces;
        }
        return [whole];
    }

    function classify(name) {
        const key = normalize(stripParens(name));
        let abteilung = CAT.sonst;
        for (const [re, canonical, category, group] of RULES) {
            if (re.test(key)) {
                if (canonical === null) return null;
                if (canonical === EIGENER_NAME) { abteilung = category; break; }
                return { name: canonical, category, group: group || '' };
            }
        }
        const short = cleanName(name).replace(/^(frische[rsn]?|kleine[rsn]?|große[rsn]?|mittelgroße[rsn]?|gehackte[rsn]?|geriebene[rsn]?|zarte[rsn]?)\s+/i, '') || name;
        const pretty = short.charAt(0).toUpperCase() + short.slice(1);
        return { name: pretty, category: abteilung, group: '' };
    }

    /*
     * Löffel und Prisen sind für den Einkauf nur ungefähr wichtig:
     * - gibt es auch g oder ml, werden sie grob dazugerechnet (TL ≈ 5, EL ≈ 15),
     * - sonst als Löffel zusammengefasst.
     * g und ml werden zusammengelegt (bei Sahne, Joghurt usw. fast gleich).
     */
    const SPOON_TL = { 'TL': 1, 'EL': 3, 'Prise': 0.1, 'Msp.': 0.1 };

    function mergeUnits(sums, keepSpoons) {
        const map = new Map(sums);
        let tl = 0;
        Object.keys(SPOON_TL).forEach(u => {
            if (map.has(u)) { tl += map.get(u) * SPOON_TL[u]; map.delete(u); }
        });
        const g = map.get('g') || 0;
        const ml = map.get('ml') || 0;
        if (g && ml) {
            map.delete('g'); map.delete('ml');
            map.set(g >= ml ? 'g' : 'ml', g + ml);
        }
        const weightUnit = map.has('g') ? 'g' : map.has('ml') ? 'ml' : null;
        if (tl) {
            if (weightUnit && !keepSpoons) map.set(weightUnit, map.get(weightUnit) + tl * 5);
            else if (tl >= 3) map.set('EL', tl / 3);
            else map.set('TL', tl);
        }
        return [...map.entries()].map(([unit, amount]) => ({ unit, amount }));
    }

    /* ---------- Vorrat ---------- */

    /* Welche Zutaten deckt ein Eintrag im Grundvorrat ab? */
    const STOCK_COVERS = {
        /* Einzelne Begriffe decken genau den gleichnamigen Artikel ab. */
        'Oregano': item => item.name === 'Oregano',
        'Thymian': item => item.name === 'Thymian',
        'Paprikapulver': item => item.name === 'Paprikapulver',
        'Curry': item => item.name === 'Curry',
        'Kreuzkümmel': item => item.name === 'Kreuzkümmel',
        'Kaffee': item => item.name === 'Kaffee',
        'Tee': item => item.name === 'Tee',
        'Milch': item => item.name === 'Milch',
        'Pflanzendrink': item => item.name === 'Pflanzendrink',
        'Butter': item => item.name === 'Butter',
        'Margarine': item => item.name === 'Margarine',
        'Sahne': item => item.name === 'Sahne',
        'Kochcreme': item => item.name === 'Kochcreme',
        'Brot': item => item.name === 'Brot',
        'Brötchen': item => item.name === 'Brötchen',
        'Fleisch': item => item.name === 'Fleisch',
        'Geflügel': item => item.name === 'Geflügel',
                'Tiefgekühlte Kräuter': item => item.group === 'kraeuter',
                                'Speiseöl': item => item.name === 'Speiseöl',
                'Hülsenfrüchte': () => false,
                'Fisch': () => false,
        'Gemüsemischung': () => false,
        'Beeren': () => false,
        'Vorgekochte Reste': () => false,
        'Tiefkühl-Beeren': () => false
    };

    /* Gespeicherte Vorrats-Einträge wie auf vorrat.html: [{ name, amount, unit, custom }] oder null. */
    function getStockDetails() {
        let details = readJson(KEYS.vorratDetails, null);
        if (!Array.isArray(details)) {
            const names = readJson(KEYS.vorrat, null);
            details = Array.isArray(names) ? names.map(name => ({ name })) : null;
        }
        if (!details) return null;
        /* checked: false = eigener Eintrag, gerade nicht da (bleibt in der Liste stehen) */
        return details.filter(d => d && typeof d.name === 'string' && d.name.trim() && d.checked !== false);
    }

    /* Eigene Einträge, die hier nicht mehr vorkommen (aufgebraucht, abgehakt), bleiben als „nicht da“ erhalten,
       damit sie im Vorrat nicht verschwinden. */
    function saveStockDetails(details) {
        const neu = new Set(details.map(d => d.name));
        const alt = readJson(KEYS.vorratDetails, null);
        const behalten = (Array.isArray(alt) ? alt : [])
            .filter(d => d && d.custom && typeof d.name === 'string' && !neu.has(d.name))
            .map(d => Object.assign({}, d, { checked: false }));
        writeJson(KEYS.vorratDetails, details.map(d => { const c = Object.assign({}, d); delete c.checked; return c; }).concat(behalten));
        writeJson(KEYS.vorrat, details.map(d => d.name));
    }

    function getStock(details) {
        details = details || getStockDetails();
        if (!details) return null;
        return details.map((d, index) => {
            const cls = classify(cleanName(d.name)) || { name: d.name };
            return {
                index,
                name: d.name,
                canonical: cls.name,
                amount: parseNumber(d.amount),
                unit: d.unit || '',
                custom: !!d.custom
            };
        });
    }

    /* Hier führt der lockere Vergleich in die Irre: Briekäse ist kein Reibekäse, Kokosmilch keine Milch,
       Erdnussbutter keine Butter. */
    const NUR_GENAU = /kaese|milch|butter/;
    const GERIEBEN = /gerieben|reibe?kaese|streukaese|gratinkaese|pizzakaese/;

    /* item.text (freiwillig): Zutat wie im Rezept, um bei mehreren passenden Einträgen den besten zu nehmen */
    function findStock(item, stock) {
        if (!stock) return null;
        const passend = stock.filter(s => {
            const rule = STOCK_COVERS[s.name];
            return rule ? rule(item) : s.canonical === item.name;
        });
        if (passend.length > 1 && item.text) {
            const text = normalize(item.text);
            return passend.find(s => text.includes(normalize(s.name)) && normalize(s.name) !== normalize(item.name))
                || (GERIEBEN.test(text) && passend.find(s => GERIEBEN.test(normalize(s.name))))
                || passend[0];
        }
        if (passend.length) return passend[0];
        /* eigene Einträge: lockerer Vergleich ("Couscous" ↔ "Couscous, fein") */
        const key = normalize(item.name);
        return stock.find(s => {
            const sk = normalize(s.name);
            if (NUR_GENAU.test(key) && NUR_GENAU.test(sk)) return false;
            return s.custom && sk.length > 3 && (key.includes(sk) || sk.includes(key));
        }) || null;
    }


    /* ---------- Packungsgrößen und Löffel ---------- */

    /*
     * Standard-Packungsgrößen (mit Manuela abgestimmt, 20.12.2026). Ein Haken im Vorrat ohne Menge zählt als
     * 1 Packung dieser Größe. Eigene Größen (kuechenpilotPackungen) und Größen vom Strichcode gehen vor.
     * Fleisch und Fisch haben bewusst keine Standardgröße (Theke/Metzger, jedes Mal anders).
     * [Suchmuster auf normalisiertem Namen, Menge, Einheit (g/ml/Stück), Art der Packung]
     */
    const PACKUNGEN = [
        [/margarine/, 500, 'g', 'Becher'],
        [/erdnussbutter|erdnusscreme/, 350, 'g', 'Glas'],
        [/nussaufstrich|nusscreme|nutella/, 400, 'g', 'Glas'],
        [/buttermilch/, 500, 'ml', 'Becher'],
        [/kraeuterbutter|butterschmalz/, 0],
        [/butter/, 250, 'g', 'Packung'],
        [/(mandel|hafer|soja|reis|pflanzen)(drink|milch)/, 1000, 'ml', 'Packung'],
        [/kokosmilch/, 400, 'ml', 'Dose'],
        [/kondensmilch/, 340, 'g', 'Dose'],
        [/milchreis/, 500, 'g', 'Packung'],
        [/milch/, 1000, 'ml', 'Flasche'],
        [/saure sahne/, 200, 'g', 'Becher'],
        [/kochcreme|kochsahne|cremefine/, 200, 'ml', 'Becher'],
        [/sahne/, 200, 'ml', 'Becher'],
        [/schmand/, 200, 'g', 'Becher'],
        [/creme fraiche/, 200, 'g', 'Becher'],
        [/frischkaese/, 200, 'g', 'Packung'],
        [/skyr|joghurt|quark/, 500, 'g', 'Becher'],
        [/reibekaese|geriebene[rn]? kaese|kaese gerieben/, 200, 'g', 'Beutel'],
        [/parmesan|grana padano|pecorino/, 100, 'g', 'Packung'],
        [/feta|hirtenkaese/, 200, 'g', 'Packung'],
        [/mozzarella/, 125, 'g', 'Packung'],
        [/^eier$|^ei$|\beier\b/, 10, 'Stück', 'Packung'],
        [/toast/, 500, 'g', 'Packung'],
        [/knaeckebrot/, 250, 'g', 'Packung'],
        [/wraps|tortilla/, 6, 'Stück', 'Packung'],
        [/paniermehl|panko|semmelbroesel/, 400, 'g', 'Packung'],
        [/mehl/, 1000, 'g', 'Packung'],
        [/vanillezucker/, 8, 'g', 'Päckchen'],
        [/puderzucker/, 250, 'g', 'Packung'],
        [/brauner zucker|rohrzucker/, 500, 'g', 'Packung'],
        [/zucker/, 1000, 'g', 'Packung'],
        [/staerke/, 400, 'g', 'Packung'],
        [/backkakao|kakaopulver/, 250, 'g', 'Packung'],
        [/kakao/, 500, 'g', 'Packung'],
        [/backpulver/, 15, 'g', 'Päckchen'],
        [/hefe/, 7, 'g', 'Päckchen'],
        [/natron/, 5, 'g', 'Päckchen'],
        [/mandeln|haselnuesse|haselnusskerne|walnuesse|walnusskerne|cashew/, 200, 'g', 'Packung'],
        [/olivenoel/, 750, 'ml', 'Flasche'],
        [/sesamoel/, 250, 'ml', 'Flasche'],
        [/zitronenoel/, 0],
        [/oel\b/, 1000, 'ml', 'Flasche'],
        [/balsamico/, 500, 'ml', 'Flasche'],
        [/essig/, 750, 'ml', 'Flasche'],
        [/spaghetti|penne|nudeln|fusilli|rigatoni|farfalle|makkaroni|maccheroni|tagliatelle|lasagne/, 500, 'g', 'Packung'],
        [/reis\b|reis$|basmati|jasmin/, 1000, 'g', 'Packung'],
        [/couscous|bulgur|quinoa|linsen/, 500, 'g', 'Packung'],
        [/passierte tomaten/, 500, 'g', 'Packung'],
        [/gehackte tomaten|stueckige tomaten|dosentomaten/, 400, 'g', 'Dose'],
        [/tomatenmark/, 200, 'g', 'Tube'],
        [/kichererbsen|kidneybohnen|weisse bohnen/, 400, 'g', 'Dose'],
        [/^mais$/, 340, 'g', 'Dose'],
        [/thunfisch/, 185, 'g', 'Dose'],
        [/bruehe|bouillon/, 250, 'g', 'Glas'],
        [/soja ?sauce|soja ?sosse/, 250, 'ml', 'Flasche'],
        [/senf\b|senf$/, 200, 'ml', 'Tube'],
        [/ketchup|mayonnaise|mayo\b/, 500, 'ml', 'Flasche'],
        [/muesli|granola/, 500, 'g', 'Packung'],
        [/cornflakes/, 375, 'g', 'Packung'],
        [/haferflocken/, 500, 'g', 'Packung'],
        [/zwieback/, 225, 'g', 'Packung'],
        [/honig/, 500, 'g', 'Glas'],
        [/marmelade|konfituere/, 450, 'g', 'Glas'],
        [/ahornsirup/, 250, 'ml', 'Flasche'],
        [/rosinen/, 200, 'g', 'Packung'],
        [/kaffeebohnen/, 1000, 'g', 'Packung'],
        [/kaffee/, 500, 'g', 'Packung'],
        [/\btee\b|tee$/, 20, 'Stück', 'Packung'],
        [/salz/, 500, 'g', 'Packung'],
        [/paprikapulver/, 100, 'g', 'Packung'],
        [/pfeffer|curry|zimt|kurkuma|kuemmel|muskat|chili|cayenne|ingwerpulver|garam masala|piment|nelken|kardamom|koriander/, 50, 'g', 'Packung'],
        [/tiefgekuehlt|^kraeuter$/, 50, 'g', 'Packung'],
        [/oregano|thymian|basilikum|rosmarin|majoran|kraeuter der provence|italienische kraeuter/, 20, 'g', 'Packung'],
        [/erbsen|spinat|brokkoli/, 450, 'g', 'Beutel'],
        [/gemuesemischung/, 750, 'g', 'Beutel'],
        [/beeren/, 500, 'g', 'Beutel'],
        [/pommes/, 1000, 'g', 'Beutel'],
        [/fischfilet/, 400, 'g', 'Packung'],
        [/kartoffeln/, 2000, 'g', 'Netz'],
        [/karotten|moehren/, 1000, 'g', 'Beutel']
    ];

    const PACK_KEY = 'kuechenpilotPackungen';
    /* Einheiten, die eine Packung zählen (und keine Menge in g/ml sind) */
    const BEHAELTER = ['Packung', 'Packungen', 'Päckchen', 'Pck.', 'Pck', 'Becher', 'Dose', 'Dosen', 'Glas', 'Gläser',
        'Flasche', 'Flaschen', 'Tube', 'Tuben', 'Beutel', 'Netz'];
    function istBehaelter(unit) { return BEHAELTER.includes(String(unit || '').trim()); }

    function standardPackung(name) {
        const keys = [normalize(name)];
        const cls = classify(cleanName(name));
        if (cls && normalize(cls.name) !== keys[0]) keys.push(normalize(cls.name));
        for (const key of keys) {
            for (const [re, amount, unit, art] of PACKUNGEN) {
                if (re.test(key)) return amount ? { amount, unit, art } : null;
            }
        }
        return null;
    }

    /* Wie groß ist eine Packung davon? Eigene Angabe → Strichcode → Standard. { amount, unit, art, quelle } oder null */
    function packungsGroesse(name) {
        if (!name) return null;
        const std = standardPackung(name);
        const art = std ? std.art : 'Packung';
        const eigen = (readJson(PACK_KEY, {}) || {})[name];
        if (eigen && Number(eigen.amount) > 0) return { amount: Number(eigen.amount), unit: eigen.unit || 'g', art, quelle: 'eigen' };
        const codes = readJson('kuechenpilotStrichcodes', {}) || {};
        const gescannt = Object.values(codes).find(e => e && e.name === name && e.menge && e.menge.amount > 0);
        if (gescannt) return { amount: gescannt.menge.amount, unit: gescannt.menge.unit, art, quelle: 'strichcode' };
        return std ? Object.assign({ quelle: 'standard' }, std) : null;
    }

    function setPackungsGroesse(name, groesse) {
        const all = readJson(PACK_KEY, {}) || {};
        if (groesse && Number(groesse.amount) > 0) all[name] = { amount: Number(groesse.amount), unit: groesse.unit || 'g' };
        else delete all[name];
        writeJson(PACK_KEY, all);
    }

    /*
     * Durchschnittliche Löffel-Mengen (gelten für alle Rezepte, auch eigene). Prisen werden nicht abgezogen.
     * [Suchmuster, Gramm/ml pro TL, pro EL, Einheit] – null = gar nicht abziehen. Reihenfolge ist wichtig.
     */
    const LOEFFEL = [
        [/abrieb|schale/, null],
        [/frischkaese|joghurt|skyr|quark|schmand|creme fraiche|saure sahne|mascarpone|ricotta/, 5, 15, 'g'],
        [/paste|pesto|honig|sirup|dicksaft|marmelade|konfituere|senf(?!koern|saat)|tomatenmark|ketchup|mayo|nussmus|mandelmus|erdnussbutter|erdnusscreme|meerrettich|tahin|hoisin|sambal|harissa/, 7, 20, 'g'],
        [/backpulver|natron/, 4, 12, 'g'],
        [/hefe/, 3, 9, 'g'],
        [/kakao|instant|kaffeepulver|espressopulver/, 3, 8, 'g'],
        [/bruehe|bouillon|sossenbinder|sossenpulver|bratensauce|bratensosse/, 3, 9, 'g'],
        [/paniermehl|panko|semmelbroesel|haferflocken|kokosraspel|kokosflocken/, 2, 6, 'g'],
        [/zucker/, 4, 12, 'g'],
        [/mehl|staerke|griess/, 3, 10, 'g'],
        [/pfeffer|paprika|curry|zimt|kurkuma|kuemmel|muskat|chili|cayenne|ingwerpulver|garam|masala|koriander|piment|nelke|kardamom|fenchel|senfkoern|senfsaat|anis|sumach|gewuerz/, 2, 6, 'g'],
        [/oregano|majoran|thymian|basilikum|rosmarin|dill|petersilie|schnittlauch|kraeuter|minze|salbei|estragon|bohnenkraut|liebstoeckel/, 1, 3, 'g'],
        [/sesam|leinsamen|chia|kerne|nuesse|nuss|mandel|pinien/, 3, 9, 'g'],
        [/rosinen|cranberries|getrocknete|datteln/, 4, 12, 'g'],
        [/reis|linsen|couscous|quinoa|bulgur/, 5, 15, 'g'],
        [/parmesan|pecorino|kaese/, 2, 6, 'g'],
        [/butter|margarine|schmalz|ghee/, 5, 15, 'g'],
        [/salz/, 5, 15, 'g'],
        [/oel\b|oel$|essig|sauce|sosse|saft|wein|wasser|milch|drink|sahne|rum\b|likoer|worcester|limette|zitrone/, 5, 15, 'ml'],
        [/kapern|oliven|gurke/, 4, 12, 'g'],
        [/./, 5, 15, 'g']
    ];

    /* 1 TL / 1 EL von dieser Zutat in g oder ml, sonst null (Prise, Messerspitze, Abrieb) */
    function loeffelMenge(name, einheit) {
        const u = String(einheit || '').trim().toUpperCase();
        if (u !== 'TL' && u !== 'EL') return null;
        const key = normalize(stripParens(name));
        for (const [re, tl, el, unit] of LOEFFEL) {
            if (re.test(key)) return tl === null ? null : { amount: u === 'EL' ? el : tl, unit };
        }
        return null;
    }

    /* ---------- Vorrat ändern: Einkauf einräumen, Gekochtes abziehen ---------- */

    /* Menge aus Grundeinheit (g/ml/Stück …) in die Einheit des Vorrats-Eintrags umrechnen. */
    function fromBase(amount, baseUnit, stockUnit) {
        const target = toBase(1, stockUnit);
        /* g und ml gelten als gleich (Sahne, Milch, Joghurt …) */
        const gml = u => u === 'g' || u === 'ml';
        if (target.unit !== baseUnit && !(gml(target.unit) && gml(baseUnit))) return null;
        return amount / target.amount;
    }

    function stockNumber(n) {
        const r = n >= 10 ? Math.round(n) : Math.round(n * 100) / 100;
        return String(r).replace('.', ',');
    }

    /* Gekaufte Menge so runden wie auf der Einkaufsliste angezeigt.
       Löffelmengen (TL, EL, Prise) kauft man nicht – dann ohne Menge (= "ist da"). */
    const SPOON_UNITS = ['TL', 'EL', 'Prise', 'Prisen', 'Msp.'];

    function roundBought(a) {
        if (!a || SPOON_UNITS.includes(a.unit)) return null;
        let amount = a.amount;
        if (a.unit === 'g' || a.unit === 'ml') amount = amount >= 20 ? Math.ceil(amount / 5) * 5 : Math.ceil(amount);
        else amount = Math.ceil(amount - 0.01);
        return { amount, unit: a.unit };
    }

    /* Neue Einträge: große Mengen als kg / l, sonst wie gekauft. */
    function storeAmount(a) {
        if (a.unit === 'g' && a.amount >= 1000) return { amount: stockNumber(a.amount / 1000), unit: 'kg' };
        if (a.unit === 'ml' && a.amount >= 1000) return { amount: stockNumber(a.amount / 1000), unit: 'l' };
        if (a.unit === 'g' || a.unit === 'ml') return { amount: String(Math.ceil(a.amount)), unit: a.unit };
        return { amount: stockNumber(a.amount), unit: a.unit };
    }

    function snapshot() {
        return {
            vorrat: localStorage.getItem(KEYS.vorrat),
            vorratDetails: localStorage.getItem(KEYS.vorratDetails),
            plan: localStorage.getItem(KEYS.plan),
            einkauf: localStorage.getItem(KEYS.einkauf)
        };
    }

    function restore(snap) {
        if (!snap) return;
        try {
            Object.entries(snap).forEach(([k, v]) => {
                if (v === null) localStorage.removeItem(KEYS[k]); else localStorage.setItem(KEYS[k], v);
            });
        } catch (e) { /* nichts zu tun */ }
    }

    /*
     * Gekaufte Dinge in den Vorrat legen.
     * items: [{ name, amounts: [{ amount, unit }] }] (Mengen in Grundeinheit, wie auf der Einkaufsliste)
     * Rückgabe: [{ name, text }] – was passiert ist.
     */
    function addToStock(items) {
        const details = (getStockDetails() || []).map(d => Object.assign({}, d));
        const changes = [];
        items.forEach(item => {
            const stock = getStock(details);
            const a = roundBought(item.amounts && item.amounts.length === 1 ? item.amounts[0] : null);
            const found = findStock(item, stock);
            if (found) {
                const d = details[found.index];
                let add = a ? fromBase(a.amount, a.unit, d.unit) : null;
                const size = packungsGroesse(d.name);
                if (add === null && a && size) {
                    const leer = !String(d.amount || '').trim();
                    if (leer || istBehaelter(d.unit) || (d.unit === 'Stück' && size.unit !== 'Stück')) {
                        const t = fromBase(a.amount, a.unit, size.unit);
                        if (t !== null) {
                            /* Haken ohne Menge = 1 Packung, dazu kommt das Gekaufte in Packungen */
                            if (leer) { d.amount = '1'; d.unit = size.art; found.amount = 1; }
                            add = t / size.amount;
                        }
                    }
                }
                if (add !== null && found.amount !== null) {
                    d.amount = stockNumber(found.amount + add);
                    changes.push({ name: d.name, text: `jetzt ${d.amount} ${d.unit}` });
                } else if (add !== null && !String(d.amount || '').trim()) {
                    d.amount = stockNumber(add);
                    changes.push({ name: d.name, text: `jetzt ${d.amount} ${d.unit}` });
                } else {
                    changes.push({ name: d.name, text: 'war schon im Vorrat' });
                }
                return;
            }
            const neu = a ? storeAmount(a) : { amount: '', unit: 'Stück' };
            details.push({ name: item.name, amount: neu.amount, unit: neu.unit, custom: true });
            changes.push({ name: item.name, text: neu.amount ? `neu: ${neu.amount} ${neu.unit}` : 'neu im Vorrat' });
        });
        saveStockDetails(details);
        return changes;
    }

    /*
     * Ein Rezept wurde gekocht: Mengen aus dem Vorrat abziehen.
     * - TL/EL werden mit Durchschnittswerten in g/ml umgerechnet (Prisen nicht).
     * - Ein Haken ohne Menge zählt als 1 Packung in Standardgröße (Butter = 250 g usw.).
     * - Steht der Vorrat in Packungen, Bechern, Dosen …, wird über die Packungsgröße gerechnet.
     * Rückgabe: [{ name, text }] und Einträge { name, ohne: true } für Sachen, die ohne Menge im Vorrat stehen.
     */
    function removeFromStock(recipe, factor) {
        const details = getStockDetails();
        if (!details) return [];
        const copy = details.map(d => Object.assign({}, d));
        const changes = [];
        const used = new Map();
        const ohne = new Set();
        (recipe.zutaten || []).forEach(zutat => {
            const amount = parseNumber(zutat.menge);
            const pieces = splitList(zutat);
            if (amount === null || pieces.length !== 1) return;
            const cls = classify(pieces[0]);
            if (!cls) return;
            const found = findStock({ name: cls.name, group: cls.group, category: cls.category, text: pieces[0] }, getStock(copy));
            if (!found) return;
            const d = copy[found.index];
            /* „2 Knoblauchzehen“ sind nicht 2 Knollen */
            if (/zehe/i.test(zutat.name || '') && !/zehe/i.test(d.unit || '')) return;

            const menge = amount * (factor || 1);
            const loeffel = /^(TL|EL)$/i.test(String(zutat.einheit || '').trim()) ? loeffelMenge(zutat.name || pieces[0], zutat.einheit) : null;
            if (/^(TL|EL)$/i.test(String(zutat.einheit || '').trim()) && !loeffel) return;
            const need = loeffel ? { amount: menge * loeffel.amount, unit: loeffel.unit } : toBase(menge, zutat.einheit);
            if (['Prise', 'Prisen', 'Msp.'].includes(need.unit)) return;

            const size = packungsGroesse(d.name);
            if (parseNumber(d.amount) === null) {
                if (!size) { ohne.add(d.name); return; }
                /* nur Haken: 1 Packung in Standardgröße */
                d.amount = '1';
                d.unit = size.art;
            }
            let take = fromBase(need.amount, need.unit, d.unit);
            if (take === null && size) {
                const zaehlt = istBehaelter(d.unit) || (d.unit === 'Stück' && size.unit !== 'Stück');
                if (zaehlt) {
                    const t = fromBase(need.amount, need.unit, size.unit);
                    if (t !== null) take = t / size.amount;
                } else if (istBehaelter(need.unit)) {
                    /* Rezept sagt „1 Becher“, Vorrat steht in ml */
                    take = fromBase(need.amount * size.amount, size.unit, d.unit);
                }
            }
            if (take === null) return;
            used.set(found.index, (used.get(found.index) || 0) + take);
        });
        const remove = [];
        used.forEach((take, index) => {
            const d = copy[index];
            const left = Math.max(0, parseNumber(d.amount) - take);
            if (left <= 0.0001 && d.custom) {
                remove.push(index);
                changes.push({ name: d.name, text: 'aufgebraucht' });
                return;
            }
            const size = packungsGroesse(d.name);
            const zaehlt = size && (istBehaelter(d.unit) || (d.unit === 'Stück' && size.unit !== 'Stück'));
            if (zaehlt && left > 0.0001 && Math.abs(left - Math.round(left)) > 0.01) {
                /* angebrochene Packung: Rest in g/ml (oder Stück) weiterführen */
                const rest = size.unit === 'Stück' ? { amount: stockNumber(Math.round(left * size.amount * 100) / 100), unit: 'Stück' } : storeAmount({ amount: Math.round(left * size.amount * 100) / 100, unit: size.unit });
                d.amount = rest.amount;
                d.unit = rest.unit;
            } else {
                d.amount = stockNumber(left);
            }
            changes.push({ name: d.name, text: `noch ${d.amount} ${d.unit}` });
        });
        ohne.forEach(name => changes.push({ name, ohne: true, text: 'ohne Menge im Vorrat' }));
        const kept = copy.filter((d, i) => !remove.includes(i));
        saveStockDetails(kept);
        return changes;
    }

    /*
     * Wie viel von einem Rezept ist schon im Vorrat? Gewürze zählen nicht mit,
     * die hat man meistens. Rückgabe: { have, total, missing: [Namen] }
     */
    function stockCoverage(recipe, stock) {
        stock = stock === undefined ? getStock() : stock;
        const seen = new Set();
        const out = { have: 0, total: 0, missing: [], haveNames: [] };
        (recipe.zutaten || []).forEach(zutat => {
            splitList(zutat).forEach(piece => {
                const cls = classify(piece);
                if (!cls || cls.category === CAT.gewuerz || seen.has(cls.name)) return;
                seen.add(cls.name);
                out.total++;
                if (stock && findStock({ name: cls.name, group: cls.group, category: cls.category }, stock)) { out.have++; out.haveNames.push(cls.name); }
                else out.missing.push(cls.name);
            });
        });
        return out;
    }

    /* Im Wochenplan als gekocht markieren (heute zuerst, sonst ein anderer Tag dieser Woche). */
    function markCooked(recipeId, menge) {
        const plan = getPlan();
        const today = isoDate(new Date());
        const days = [today, ...weekDays(currentWeekOf(today)).map(d => d.key).filter(k => k !== today)];
        for (const key of days) {
            const entry = (plan[key] || []).find(e => e.id === recipeId && !e.gekocht);
            if (entry) {
                entry.gekocht = today;
                savePlan(plan);
                return key;
            }
        }
        return null;
    }

    function currentWeekOf(iso) {
        return isoDate(mondayOf(parseIso(iso)));
    }

    /* ---------- Regelmäßige Einkäufe erkennen ---------- */

    function daysBetween(a, b) {
        return Math.round((parseIso(b) - parseIso(a)) / 86400000);
    }

    function formatDay(iso) {
        const d = parseIso(iso);
        return `${d.getDate()}. ${MONTHS[d.getMonth()]}`;
    }

    /* Kauf merken (ein Eintrag pro Tag) oder beim Abwählen wieder entfernen. */
    function recordPurchase(name, bought, day) {
        const key = normalize(name);
        if (!key) return;
        day = day || isoDate(new Date());
        const all = readJson(KEYS.kaeufe, {}) || {};
        const entry = all[key] || { name, daten: [] };
        entry.name = name;
        if (bought) {
            if (!entry.daten.includes(day)) entry.daten.push(day);
            entry.daten.sort();
            delete entry.spaeter;
        } else {
            entry.daten = entry.daten.filter(d => d !== day);
        }
        entry.daten = entry.daten.slice(-12);
        if (entry.daten.length) all[key] = entry; else delete all[key];
        writeJson(KEYS.kaeufe, all);
    }

    /* Rhythmus: Abstand zwischen den Käufen (Käufe in derselben Woche zählen als einer). */
    function rhythmOf(entry) {
        const dates = [];
        (entry.daten || []).forEach(d => {
            if (!dates.length || daysBetween(dates[dates.length - 1], d) >= 4) dates.push(d);
        });
        if (dates.length < 2) return null;
        const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i], d));
        const every = Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length);
        if (every < 5) return null;
        const last = dates[dates.length - 1];
        return { every, last, due: isoDate(addDays(parseIso(last), every)), count: dates.length };
    }

    function rhythmLabel(days) {
        if (days % 7 === 0 || days >= 12) {
            const weeks = Math.round(days / 7);
            return weeks === 1 ? 'jede Woche' : `alle ${weeks} Wochen`;
        }
        return `alle ${days} Tage`;
    }

    /*
     * Was ist bald wieder fällig? (3 Tage vorher erinnern)
     * Rückgabe: [{ key, name, every, label, last, lastLabel, due }]
     */
    function dueReminders(today) {
        today = today || isoDate(new Date());
        const all = readJson(KEYS.kaeufe, {}) || {};
        const out = [];
        Object.entries(all).forEach(([key, entry]) => {
            const r = rhythmOf(entry);
            if (!r) return;
            if (entry.spaeter && entry.spaeter > today) return;
            if (daysBetween(today, r.due) > 3) return;
            out.push({ key, name: entry.name, every: r.every, label: rhythmLabel(r.every), last: r.last, lastLabel: formatDay(r.last), due: r.due });
        });
        return out.sort((a, b) => a.due.localeCompare(b.due));
    }

    /* "Hab noch genug": eine Woche lang (oder ein Drittel des Rhythmus) nicht mehr fragen. */
    function snoozeReminder(key, today) {
        today = today || isoDate(new Date());
        const all = readJson(KEYS.kaeufe, {}) || {};
        const entry = all[key];
        if (!entry) return;
        const r = rhythmOf(entry);
        const days = r ? Math.max(4, Math.min(7, Math.round(r.every / 3))) : 7;
        entry.spaeter = isoDate(addDays(parseIso(today), days));
        writeJson(KEYS.kaeufe, all);
    }

    /* ---------- Einkaufsliste ---------- */

    function itemKey(name) {
        return normalize(name);
    }

    /*
     * Baut aus dem Wochenplan die Einkaufsliste.
     * Ergebnis: { items: [...], recipesCount, stockKnown }
     * Jedes item: { key, name, category, amounts: [{amount, unit}], unknownAmount, recipes: [Titel], stock, remaining }
     */
    function buildShoppingList(monday, options) {
        options = options || {};
        const plan = options.plan || getPlan();
        const stock = options.stock !== undefined ? options.stock : getStock();
        /* schon gekochte Gerichte brauchen nichts mehr vom Einkauf */
        const entries = weekEntries(monday, plan).filter(e => !e.entry.gekocht);
        const map = new Map();

        entries.forEach(({ entry, recipe, day }) => {
            const factor = factorFor(entry, recipe, day.key);
            (recipe.zutaten || []).forEach(zutat => {
                const baseAmount = parseNumber(zutat.menge);
                splitList(zutat).forEach((piece, i, all) => {
                    const cls = classify(piece);
                    if (!cls) return;
                    const key = itemKey(cls.name);
                    if (!map.has(key)) {
                        map.set(key, { key, name: cls.name, category: cls.category, group: cls.group, sums: new Map(), unknownAmount: false, recipes: [] });
                    }
                    const item = map.get(key);
                    if (!item.recipes.includes(recipe.titel)) item.recipes.push(recipe.titel);
                    if (baseAmount === null || all.length > 1) {
                        item.unknownAmount = true;
                        return;
                    }
                    const base = toBase(baseAmount * factor, zutat.einheit);
                    item.sums.set(base.unit, (item.sums.get(base.unit) || 0) + base.amount);
                });
            });
        });

        /* Shake-Tage: pro Person 2 Shakes mit je 500 ml Mandeldrink */
        const shakes = weekDays(monday).reduce((n, day) => n + shakePersonen(day.key).length * SHAKE.proTag, 0);
        if (shakes) {
            const cls = classify('Mandeldrink');
            const key = itemKey(cls.name);
            if (!map.has(key)) map.set(key, { key, name: cls.name, category: cls.category, group: cls.group, sums: new Map(), unknownAmount: false, recipes: [] });
            const item = map.get(key);
            item.recipes.push(`🥤 ${shakes} ${shakes === 1 ? 'Shake' : 'Shakes'}`);
            item.sums.set('ml', (item.sums.get('ml') || 0) + shakes * SHAKE.mlProShake);
        }

        const items = [...map.values()].map(item => {
            const amounts = mergeUnits(item.sums, item.category === CAT.gewuerz);
            const out = { key: item.key, name: item.name, category: item.category, group: item.group, amounts, unknownAmount: item.unknownAmount && !amounts.length, recipes: item.recipes, stock: null, remaining: null };
            const s = findStock(out, stock);
            if (s) {
                out.stock = s;
                /* Menge im Vorrat bekannt? Dann prüfen, ob sie reicht. */
                if (s.amount !== null && s.amount !== undefined && amounts.length === 1) {
                    const have = toBase(s.amount, s.unit);
                    const need = amounts[0];
                    if (have.unit === need.unit && need.amount > have.amount) {
                        out.remaining = { unit: need.unit, amount: need.amount - have.amount };
                    }
                }
            }
            return out;
        });

        items.sort((a, b) => {
            const c = CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
            return c || a.name.localeCompare(b.name, 'de');
        });

        return { items, recipesCount: entries.length, stockKnown: !!stock };
    }

    /* ---------- Mengen schön anzeigen ---------- */

    const COUNT_UNITS = ['Stück', 'Päckchen', 'Kugel', 'Bund', 'Scheiben', 'Dose', 'Glas', 'Flasche'];

    function niceNumber(n) {
        const whole = Math.floor(n);
        const rest = n - whole;
        const fracs = [[0.25, '¼'], [0.5, '½'], [0.75, '¾']];
        for (const [v, s] of fracs) {
            if (Math.abs(rest - v) < 0.04) return whole ? `${whole}${s}` : s;
        }
        if (rest < 0.04) return String(whole);
        return String(Math.round(n * 10) / 10).replace('.', ',');
    }

    function formatAmount(a) {
        let { amount, unit } = a;
        if (unit === 'g' && amount >= 1000) { amount /= 1000; unit = 'kg'; }
        else if (unit === 'ml' && amount >= 1000) { amount /= 1000; unit = 'l'; }
        else if (unit === 'g' || unit === 'ml') { amount = amount >= 20 ? Math.ceil(amount / 5) * 5 : Math.ceil(amount); }
        else if (COUNT_UNITS.includes(unit)) { amount = Math.ceil(amount - 0.01); }
        else if (unit === 'TL' || unit === 'EL') { amount = Math.max(0.5, Math.round(amount * 2) / 2); }
        /* 1050 g sind „1,05 kg“, nicht „1,1 kg“ */
        const genau = (unit === 'kg' || unit === 'l') && !/[¼½¾]/.test(niceNumber(amount));
        const text = genau ? String(Math.round(amount * 100) / 100).replace('.', ',') : niceNumber(amount);
        if (unit === 'Stück') return text;
        const MEHRZAHL = { Packung: 'Packungen', Dose: 'Dosen', Flasche: 'Flaschen', Glas: 'Gläser', Rolle: 'Rollen', Kiste: 'Kisten', Netz: 'Netze' };
        if (amount !== 1 && MEHRZAHL[unit]) return `${text} ${MEHRZAHL[unit]}`;
        return `${text} ${unit}`;
    }

    function formatAmounts(item) {
        if (item.remaining) return formatAmount(item.remaining);
        if (!item.amounts.length) return '';
        /* „1 Netz + 1 Stück“: neben einer anderen Einheit braucht auch die Stückzahl ihr Wort */
        if (item.amounts.length > 1) return item.amounts.map(a => formatAmount(a) + (a.unit === 'Stück' ? ' Stück' : '')).join(' + ');
        return formatAmount(item.amounts[0]);
    }

    /* ---------- Einkauf-Status (abgehakt usw.) ---------- */

    /* Eigener Eintrag schon gekauft? (auch wenn er mit einer Rezept-Zutat zusammengelegt war) */
    function eigenerErledigt(eintrag, i, s) {
        const text = typeof eintrag === 'string' ? eintrag : (eintrag && eintrag.text) || '';
        const n = normalize(text);
        if (!n) return true;
        const gekauft = Array.isArray(s.gekauft) ? s.gekauft : [];
        const eingeraeumt = Array.isArray(s.eingeraeumt) ? s.eingeraeumt : [];
        return gekauft.concat(eingeraeumt).some(k => {
            if (k === `eigen:${i}:${n}`) return true;
            if (k.startsWith('eigen:') || (eintrag && eintrag.neu)) return false;
            const anders = s.angepasst && s.angepasst[k] && s.angepasst[k].name;
            if (anders) k = normalize(anders);
            return k === n || (n.length > 3 && k.endsWith(n)) || (k.length > 3 && n.endsWith(k));
        });
    }

    /* Neue Woche: Was in der letzten Liste selbst notiert und noch nicht gekauft war, kommt einmal mit (beim ersten Öffnen). */
    /* Zutat, die über „Zutaten auf die Einkaufsliste“ von einer Rezeptseite kam (keine eigene Notiz) */
    function istRezeptEintrag(e) {
        if (e && typeof e === 'object') return !!e.rezept;
        return typeof e === 'string' && /^\s*[\d½¼¾]/.test(e);
    }

    function offeneEigeneUebernehmen(all, monday) {
        /* Diese Woche – oder schon die nächste, wenn am Wochenende vorausgeplant und eingekauft wird. */
        const diese = isoDate(mondayOf(new Date()));
        if (monday !== diese && monday !== shiftWeek(diese, 1)) return null;
        const jetzt = all[monday] || {};
        if (jetzt.uebernommenAus) return null;
        const frueher = Object.keys(all).filter(k => k < monday && /^\d{4}-\d{2}-\d{2}$/.test(k)).sort();
        if (!frueher.length) return null;
        const von = frueher[frueher.length - 1];
        const alt = all[von] || {};
        const altEigene = Array.isArray(alt.eigene) ? alt.eigene : [];
        const neuEigene = Array.isArray(jetzt.eigene) ? jetzt.eigene.slice() : [];
        const schonDa = new Set(neuEigene.map(e => normalize(typeof e === 'string' ? e : (e && e.text) || '')));
        const namen = [];
        altEigene.forEach((e, i) => {
            if (istRezeptEintrag(e) || eigenerErledigt(e, i, alt)) return;
            const n = normalize(typeof e === 'string' ? e : e.text);
            if (schonDa.has(n)) return;
            schonDa.add(n);
            const kopie = typeof e === 'string' ? e : Object.assign({}, e);
            if (kopie.neu) delete kopie.neu; /* gilt nur für die Woche, in der schon einmal gekauft wurde */
            neuEigene.push(kopie);
            namen.push(typeof e === 'string' ? e : e.text);
        });
        if (!namen.length) return null;
        all[monday] = Object.assign({ gekauft: [], habeIch: [], dochKaufen: [], eingeraeumt: [] }, jetzt,
            { eigene: neuEigene, uebernommenAus: von, uebernommenNamen: namen });
        writeJson(KEYS.einkauf, all);
        return all[monday];
    }

    function getShopState(monday) {
        const all = readJson(KEYS.einkauf, {}) || {};
        const s = offeneEigeneUebernehmen(all, monday) || all[monday] || {};
        return {
            gekauft: Array.isArray(s.gekauft) ? s.gekauft : [],
            habeIch: Array.isArray(s.habeIch) ? s.habeIch : [],
            dochKaufen: Array.isArray(s.dochKaufen) ? s.dochKaufen : [],
            eigene: Array.isArray(s.eigene) ? s.eigene : [],
            eingeraeumt: Array.isArray(s.eingeraeumt) ? s.eingeraeumt : [],
            angepasst: s.angepasst && typeof s.angepasst === 'object' && !Array.isArray(s.angepasst) ? s.angepasst : {},
            uebernommenAus: typeof s.uebernommenAus === 'string' ? s.uebernommenAus : '',
            uebernommenNamen: Array.isArray(s.uebernommenNamen) ? s.uebernommenNamen : []
        };
    }

    /*
     * Zutaten aus dem Wochenkorb, die auf der Einkaufsliste von Hand geändert wurden (gilt für diese Woche).
     * state.angepasst: { key: { name, menge, einheit, ohneMenge, kat } } – es steht nur drin, was wirklich geändert ist.
     * Der key bleibt der alte, damit Haken erhalten bleiben. item.original ist die Zutat, wie sie im Wochenkorb steht.
     */
    function mitAenderungen(items, state) {
        const angepasst = (state && state.angepasst) || {};
        return items.map(item => {
            const a = angepasst[item.key];
            if (!a) return item;
            const neu = Object.assign({}, item, { original: item });
            if (a.kat) neu.category = a.kat;
            if (a.name && a.name !== item.name) {
                const c = classify(a.name);
                neu.name = a.name;
                neu.group = c ? c.group : undefined;
                /* etwas anderes als im Rezept: dessen Vorrat zählt dafür nicht, gekauft wird die ganze Menge */
                if (normalize(a.name) !== normalize(item.name)) { neu.stock = null; neu.remaining = null; }
            }
            const gedeckt = neu.stock && !neu.remaining;
            if (!gedeckt || (state.dochKaufen || []).includes(item.key)) {
                if (a.menge) { neu.amounts = [{ amount: Number(a.menge), unit: a.einheit || 'Stück' }]; neu.remaining = null; neu.stock = null; }
                else if (a.ohneMenge) { neu.amounts = []; neu.remaining = null; neu.stock = null; }
            }
            return neu;
        });
    }

    /* Gleiche Sache auf der Einkaufsliste? („Rinderhackfleisch“ ↔ „Hackfleisch“: gleiche Sache, genauer benannt) */
    function gleicherArtikel(a, b) {
        const na = normalize(a), nb = normalize(b);
        if (na === nb) return true;
        if (nb.length > 3 && na.endsWith(nb) || na.length > 3 && nb.endsWith(na)) return true;
        const ca = classify(a), cb = classify(b);
        return !!(ca && cb && ca.name === cb.name);
    }

    /* ---------- Eigene Notizen mit den Mengen aus dem Wochenkorb zusammenrechnen ---------- */

    const REZEPT_EINHEITEN = new Set(['g', 'kg', 'ml', 'l', 'TL', 'EL', 'Prise', 'Prisen', 'Msp.', 'Bund', 'Dose', 'Dosen', 'Glas', 'Flasche', 'Becher', 'Päckchen', 'Pck.', 'Packung', 'Scheiben', 'Zehe', 'Zehen']
        .concat(RECIPES.flatMap(r => (r.zutaten || []).map(z => z.einheit)).filter(Boolean)));

    /* { name, menge } eines eigenen Eintrags. Zutaten von einer Rezeptseite haben die Menge vorne im Text („500 g Joghurt“). */
    function notizLesen(e) {
        const text = typeof e === 'string' ? e : (e && e.text) || '';
        if (e && typeof e === 'object' && e.menge) return { name: text, menge: { amount: Number(e.menge), unit: e.einheit || 'Stück' } };
        const m = istRezeptEintrag(e) && text.match(/^\s*((?:ca\.?\s*)?[\d½¼¾⅓⅔⅛][\d.,\/\s½¼¾⅓⅔⅛–-]*)(.*)$/);
        const zahl = m && parseNumber(m[1]);
        if (!zahl) return { name: text, menge: null };
        const einheit = [...REZEPT_EINHEITEN].sort((a, b) => b.length - a.length).find(u => m[2].startsWith(u + ' ')) || '';
        return { name: m[2].slice(einheit.length).trim(), menge: { amount: zahl, unit: einheit || 'Stück' } };
    }

    /*
     * Zutaten, die über „Auf die Einkaufsliste“ von einer Rezeptseite kamen: Wie oft kommt die Menge zum Wochenkorb dazu?
     * Steht dasselbe Rezept auch im Wochenkorb, ist sie dort schon mitgezählt (0). Neuere Einträge kennen ihr Rezept
     * (e.von = [id, …]), bei älteren wird es an Zutat und Menge erkannt.
     */
    function rezeptNotizZaehlt(e, geplant) {
        if (Array.isArray(e.von) && e.von.length) return e.von.filter(id => !geplant.some(g => g.recipe.id === id)).length;
        const { name, menge } = notizLesen(e);
        const da = geplant.some(({ entry, recipe, day }) => (recipe.zutaten || []).some(z => {
            if (normalize(z.name || z.text) !== normalize(name)) return false;
            const original = parseNumber(z.menge);
            if (!menge || original === null) return !menge && original === null;
            const f = factorFor(entry, recipe, day.key);
            return [1, f, Number(entry.tage) === 2 ? f / 2 : f, factorFor({ id: recipe.id }, recipe)].some(x => Math.abs(original * x - menge.amount) <= menge.amount * 0.1);
        }));
        return da ? 0 : 1;
    }

    /* Mengen addieren. g/kg und ml/l passen zusammen; Packungen, Becher usw. werden über die Packungsgröße umgerechnet,
       wenn die andere Menge in g/ml dasteht. Was nicht zusammenpasst, bleibt nebeneinander stehen („1 Netz + 1 Stück“). */
    function mengenZusammen(mengen, name, category) {
        const gml = u => u === 'g' || u === 'ml';
        const roh = mengen.map(m => Object.assign(toBase(m.amount, m.unit), { packung: istBehaelter(m.unit) }));
        const groesse = packungsGroesse(name);
        const g = groesse && toBase(groesse.amount, groesse.unit);
        const umrechnen = g && roh.some(r => !r.packung && (gml(g.unit) ? gml(r.unit) : r.unit === g.unit));
        const sums = new Map();
        roh.forEach(r => {
            /* „3 Milch“ sind 3 Packungen, „3 Kartoffeln“ aber keine 3 Netze */
            const alsPackung = r.packung || (r.unit === 'Stück' && gml(g && g.unit) && category !== CAT.gemuese);
            const x = umrechnen && alsPackung ? { amount: r.amount * g.amount, unit: g.unit } : r;
            sums.set(x.unit, (sums.get(x.unit) || 0) + x.amount);
        });
        const packung = mengen.some(m => m.unit === 'Packung');
        return mergeUnits(sums, category === CAT.gewuerz).map(a => (packung && a.unit === 'Päckchen' ? { amount: a.amount, unit: 'Packung' } : a));
    }

    /*
     * Eigene Notizen zu einer Zutat aus dem Wochenkorb dazurechnen. notizen: [{ eintrag, own }]
     * Setzt item.vonDir = [{ name, menge, own, art, titel }] mit art
     *   dazu    = wird dazugerechnet            ohne = ohne Menge notiert
     *   doppelt = dasselbe Rezept steht schon im Wochenkorb
     *   drin    = in der von Hand geänderten Gesamtmenge schon enthalten
     * Kommt etwas dazu, ist item.amounts die Gesamtmenge und item.basis die Menge ohne die Notizen.
     */
    function mitNotizen(monday, item, notizen, state) {
        const geplant = weekEntries(monday).filter(x => !x.entry.gekocht);
        const a = (state.angepasst || {})[item.key] || {};
        const festeMenge = !!(a.menge || a.ohneMenge);
        item.vonDir = notizen.map(({ eintrag, own }) => {
            const { menge } = notizLesen(eintrag);
            const v = { name: typeof eintrag === 'string' ? eintrag : eintrag.text, menge, own, art: menge ? 'dazu' : 'ohne' };
            if (istRezeptEintrag(eintrag)) {
                const mal = rezeptNotizZaehlt(eintrag, geplant);
                v.rezept = true;
                const fremd = (eintrag.von || []).filter(id => !geplant.some(x => x.recipe.id === id)).map(id => BY_ID.get(id)).filter(Boolean);
                v.titel = fremd.map(r => r.titel).join(', ');
                if (!mal) v.art = 'doppelt';
                else if (menge) v.menge = { amount: menge.amount * mal, unit: menge.unit };
            }
            /* Änderungen ohne „summe“ stammen von früher, da galt die geänderte Menge für alles zusammen */
            if (v.art !== 'doppelt' && festeMenge && (eintrag.drin || !a.summe)) v.art = 'drin';
            return v;
        });
        const dazu = item.vonDir.filter(v => v.art === 'dazu');
        if (!dazu.length) return item;
        item.basis = { amounts: item.amounts, remaining: item.remaining, vonHand: festeMenge };
        const vorher = item.remaining ? [item.remaining] : item.amounts;
        item.amounts = mengenZusammen(vorher.concat(dazu.map(v => v.menge)), item.name, item.category);
        item.remaining = null;
        /* „2 Packungen (800 g)“, wenn dafür die Packungsgröße gebraucht wurde */
        dazu.forEach(v => {
            const einheit = toBase(1, v.menge.unit).unit;
            const g = packungsGroesse(item.name);
            if (g && item.amounts.length === 1 && item.amounts[0].unit !== einheit && toBase(1, g.unit).unit === item.amounts[0].unit && (istBehaelter(v.menge.unit) || einheit === 'Stück')) v.inhalt = { amount: v.menge.amount * g.amount, unit: g.unit };
        });
        return item;
    }

    /* Gesamtmenge von Hand geändert: Alles, was bis dahin notiert war, steckt darin. Späteres wird dazugerechnet. */
    function notizenSindDrin(state, item, name) {
        state.angepasst[item.key].summe = true;
        state.eigene = state.eigene.map(e => {
            const text = typeof e === 'string' ? e : e.text;
            if (!gleicherArtikel(name || item.name, text)) return e;
            return Object.assign({}, typeof e === 'string' ? { text: e } : e, { drin: true }, istRezeptEintrag(e) ? { rezept: true } : {});
        });
    }

    function wochenZutaten(monday, state) {
        try { return mitAenderungen(buildShoppingList(monday).items || [], state); } catch (e) { return []; }
    }

    /*
     * Eigenen Eintrag dazuschreiben. Wurde dieselbe Zutat diese Woche schon für ein Rezept gekauft, bekommt der
     * Eintrag neu: true – sonst würde er mit dem abgehakten Kauf zusammengelegt und wäre nicht zu sehen.
     */
    function notizHinzu(monday, state, eintrag) {
        const e = typeof eintrag === 'string' ? { text: eintrag } : Object.assign({}, eintrag);
        delete e.drin;
        const zutaten = wochenZutaten(monday, state);
        zutaten.filter(i => gleicherArtikel(i.name, e.text)).forEach(i => {
            const a = state.angepasst && state.angepasst[i.key];
            if (a && (a.menge || a.ohneMenge) && !a.summe) notizenSindDrin(state, i);
        });
        if (zutaten.some(i => state.gekauft.includes(i.key) && gleicherArtikel(i.name, e.text))) e.neu = true;
        state.eigene.push(e);
    }

    /* Steht es noch offen (nicht gekauft) auf der Einkaufsliste – als eigener Eintrag oder für ein Rezept? */
    function stehtAufListe(monday, name) {
        const state = getShopState(monday);
        const items = wochenZutaten(monday, state);
        const c = classify(name);
        const gleich = x => {
            const cx = classify(x);
            return normalize(x) === normalize(name) || !!(c && cx && c.name === cx.name);
        };
        const eigenOffen = state.eigene.some((e, i) => {
            const text = typeof e === 'string' ? e : (e && e.text) || '';
            if (!gleich(text) || state.gekauft.includes(`eigen:${i}:${normalize(text)}`)) return false;
            /* mit einem schon gekauften Rezept-Eintrag zusammengelegt → nicht mehr offen */
            return !!(e && e.neu) || !items.some(it => state.gekauft.includes(it.key) && gleicherArtikel(it.name, text));
        });
        return eigenOffen || items.some(i => gleich(i.name) && !state.gekauft.includes(i.key) && !state.habeIch.includes(i.key)
            && (!(i.stock && !i.remaining) || state.dochKaufen.includes(i.key)));
    }

    function saveShopState(monday, state) {
        const all = readJson(KEYS.einkauf, {}) || {};
        all[monday] = state;
        /* alte Wochen (älter als 8 Wochen) aufräumen */
        const limit = shiftWeek(isoDate(mondayOf(new Date())), -8);
        Object.keys(all).forEach(k => { if (k < limit) delete all[k]; });
        writeJson(KEYS.einkauf, all);
    }

    function esc(value) {
        return String(value ?? '')
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;')
            .replaceAll("'", '&#039;');
    }

    window.KPPlaner = {
        KEYS, RECIPES, BY_ID, CATEGORY_ORDER, katName,
        readJson, writeJson, esc, normalize, istRezeptEintrag,
        getPersonen, setPersonen,
        getEigeneAbteilungen, addAbteilung, getAbteilungFuer, setAbteilungFuer, renameAbteilung, removeAbteilung, abteilungsName, findeAbteilung, abteilungUmbenennen, VORRAT_GRUPPEN, vorratAbteilungen, abteilungSetzen, vorratGruppe,
        getLaeden, addLaden, renameLaden, removeLaden, getLaedenFuer, setLaedenFuer, addLadenFuer, ladenVorschlaege, abteilungenImLaden, hatLadenReihenfolge, setLadenReihenfolge,
        getLagerorte, addLagerort, addUnterort, ortTeile, stelleLagerortVor, moveLagerort, hatEigeneOrtReihenfolge, sortLagerorteAlphabetisch, getOrtFuer, setOrtFuer, renameLagerort, removeLagerort, vorschlagOrt,
        isoDate, parseIso, mondayOf, currentWeek, setWeek, shiftWeek, weekDays, weekLabel,
        getPlan, savePlan, planArt, defaultMenge, factorFor, mengeLabel, weekEntries,
        SHAKE, getShakeTage, shakePersonen, setShakePersonen, nextDayKey, prevDayKey, resteFuer, wirksamAmTag,
        parseNumber, classify, splitList, getStock, findStock,
        getStockDetails, saveStockDetails, addToStock, removeFromStock, packungsGroesse, setPackungsGroesse, standardPackung, loeffelMenge, istBehaelter, markCooked, snapshot, restore, stockCoverage,
        recordPurchase, rhythmOf, dueReminders, snoozeReminder,
        buildShoppingList, mitAenderungen, formatAmount, formatAmounts,
        getShopState, saveShopState, gleicherArtikel, notizLesen, mengenZusammen, mitNotizen, notizenSindDrin, notizHinzu, stehtAufListe
    };
})();
