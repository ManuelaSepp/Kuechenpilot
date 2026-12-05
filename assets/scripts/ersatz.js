/*
 * Ersatz-Vorschläge für Unverträglichkeiten, Allergien und „Mag ich nicht“.
 * Grundlage ist die allgemeine Alternativliste (mit Manuela abgestimmt, 05.12.2026).
 *
 * Liest die Personen (kuechenpilotPersonenDetails) und die Auswahl „Wer isst mit?“ pro Rezept
 * (kuechenpilotWerIsstMit). Ausgewertet werden:
 *   - die angekreuzten Allergien/Unverträglichkeiten,
 *   - das Feld „Weitere Unverträglichkeiten“,
 *   - das Feld „Mag ich nicht“.
 *
 * Regeln:
 *   - Kein Rezept wird ausgeblendet, es gibt nur Vorschläge.
 *   - Pro Zutat zwei Vorschläge. Welche, hängt davon ab, wofür die Zutat im Gericht da ist
 *     (roh im Salat, im Ofen, in Soße, zum Backen …).
 *   - Die 1. Alternative ist immer auch bei Allergie sicher. Verwandte Zutaten stehen an
 *     2. Stelle und bekommen den Zusatz „nicht bei Allergie“.
 *   - Ein Vorschlag, den die Person selbst nicht verträgt oder nicht mag, wird übersprungen.
 *   - Kürbis und Kürbiskerne werden nie vorgeschlagen.
 *   - Eigene Ersätze einer Person haben Vorrang.
 * Hinweis: Die Erkennung läuft über Stichwörter. Bei echten Allergien immer selbst prüfen.
 */
(function () {
    'use strict';

    const DETAILS_KEY = 'kuechenpilotPersonenDetails';
    const WER_KEY = 'kuechenpilotWerIsstMit';
    const ANZAHL_KEY = 'kuechenpilotPersonen';

    /* 2. Alternative, die mit der Zutat verwandt ist: bei Allergie nicht geeignet. */
    const U = t => ({ t, unv: true });
    /* Laktosefreies Produkt: hilft nur bei Laktose-Unverträglichkeit, nicht bei Milch-Allergie. */
    const L = t => ({ t, laktose: true });

    /* Wofür die Zutat im Gericht da ist (geprüft an Rezepttitel, Stichwörtern und Schritten). */
    const W = {
        roh: /salat|rohkost|\broh\b|dip\b|bowl/i,
        ofen: /ofen|airfryer|röst|spieß|grill|blech|backofen/i,
        pfanne: /wok|pfanne|asia|teriyaki|gebraten|anbraten|brat/i,
        sosse: /soße|sauce|gulasch|schmor|eintopf|chili con carne|letscho|ragout|bolognese|curry|köcheln|einkochen/i,
        gefuellt: /gefüllt|füllen|füllung/i,
        suppe: /suppe/i,
        backen: /kuchen|muffin|kekse|plätzchen|\btorte\b|waffel|pfannkuchen|schmarrn|crêpe|brownie|rührteig|\bteig\b/i,
        brot: /pizza|hefeteig|\bbrot\b|brötchen|hefe/i,
        asia: /asia|wok|teriyaki|soja|ramen|pho|pad thai|curry/i
    };

    /*
     * Die Alternativliste. Jede Zutat:
     *   name     – wie sie heißt (für die Anzeige)
     *   kat      – passende Checkbox auf der Personen-Seite (falls es eine gibt)
     *   muster   – erkennt die Zutat im Rezept und im Text „Mag ich nicht“
     *   varianten – [Verwendung (oder null = sonst), 1. Alternative, 2. Alternative, Reserve …]
     * Die erste passende Verwendung gewinnt, die Zeile mit null ist der Standard.
     */
    const LISTE = [
        /* ---------- Gemüse und Pilze ---------- */
        { name: 'Paprika', kat: 'Paprika',
          muster: /\bpaprika(?!pulver|gewürz|\s*,?\s*(edelsüß|rosenscharf|geräuchert|scharf))/i,
          varianten: [
              [W.gefuellt, 'gefüllte Zucchini', 'gefüllte Fleischtomaten'],
              [W.roh, 'Salatgurke', 'Kohlrabi in Stiften'],
              [W.sosse, 'Möhre, fein gewürfelt, + etwas mehr Tomate', U('mehr Zwiebel + 1 TL Paprikapulver extra')],
              [W.pfanne, 'Zuckerschoten', 'Möhre in dünnen Streifen'],
              [null, 'Zucchini', 'braune Champignons']
          ] },
        { name: 'Kürbiskerne', muster: /kürbiskern/i, stichwort: /kürbis/i,
          varianten: [[null, 'Sonnenblumenkerne, ohne Fett geröstet', U('Pinienkerne, geröstet')]] },
        { name: 'Kürbis', muster: /kürbis(?!kern)/i,
          varianten: [
              [W.suppe, 'Süßkartoffel', 'Möhren mit Ingwer'],
              [/risotto/i, 'Süßkartoffel', 'braune Champignons'],
              [/pasta|nudel|spaghetti|curry/i, 'Süßkartoffel', 'Ofen-Blumenkohl'],
              [null, 'Süßkartoffel', 'Möhren']
          ] },
        { name: 'Rote Bete', muster: /rote\s*be(e)?te/i,
          varianten: [
              [W.roh, 'Möhre, fein geraspelt', 'Rotkohl, fein gehobelt'],
              [null, 'Möhren', 'Süßkartoffel']
          ] },
        { name: 'Zwiebel', muster: /zwiebel/i,
          varianten: [
              [W.roh, 'Radieschen, fein gewürfelt', U('Schnittlauch')],
              [null, 'Fenchel, fein gewürfelt', U('Lauchgrün')]
          ] },
        { name: 'Knoblauch', muster: /knoblauch/i,
          varianten: [[null, 'Asant (Hing), 1 Prise, glutenfreie Sorte', U('Bärlauch')]] },
        { name: 'Tomate', muster: /tomate/i,
          varianten: [
              [/tomatenmark|passata|stückig|gehackt|dose|soße|sauce|getrocknet/i, 'Möhren-Soße (Möhren weich kochen und pürieren)', 'Sahnesoße mit Brühe'],
              [null, 'Salatgurke', 'Radieschen']
          ] },
        { name: 'Pilze', muster: /pilz|champignon|pfifferling|shiitake|kräuterseitling/i,
          varianten: [[null, 'Zucchini', 'Aubergine']] },
        { name: 'Aubergine', muster: /aubergine/i,
          varianten: [[null, 'Zucchini', 'Champignons']] },
        { name: 'Zucchini', muster: /zucchini/i,
          varianten: [[null, 'Aubergine', 'Brokkoli']] },
        { name: 'Brokkoli/Blumenkohl', muster: /brokkoli|blumenkohl/i,
          varianten: [[null, 'grüne Bohnen', 'Zucchini']] },
        { name: 'Spinat', muster: /spinat/i,
          varianten: [[null, 'Grünkohl (fein gehackt)', U('Mangold')]] },
        { name: 'Sellerie', kat: 'Sellerie', muster: /sellerie/i,
          varianten: [[null, 'Lauch', 'Zwiebel']] },
        { name: 'Fenchel', muster: /fenchel/i,
          varianten: [[null, 'Zucchini', U('Staudensellerie')]] },
        { name: 'Erbsen', muster: /(?<!kicher)erbse/i,
          varianten: [[null, 'Mais', 'grüne Bohnen']] },
        { name: 'Mais', muster: /\bmais\b|maiskörner|zuckermais/i,
          varianten: [[null, 'Erbsen', 'Kidneybohnen']] },
        { name: 'Oliven', muster: /olive(?!nöl)/i,
          varianten: [[null, 'Kapern', 'getrocknete Tomaten']] },
        { name: 'Hülsenfrüchte', muster: /kichererbse|\blinsen?\b|(kidney|weiße|schwarze|rote)\s*bohne/i,
          stichwort: /hülsenfrücht|kichererbse|linse|kidney/i,
          varianten: [[null, 'Kartoffelwürfel', 'Zucchini oder Möhre']] },

        /* ---------- Kräuter, Obst und Würzen ---------- */
        { name: 'Chili', muster: /chili(?!pulver|flocken|sauce|soße)|peperoni|jalape/i,
          varianten: [[null, 'frischer Ingwer', 'schwarzer Pfeffer, frisch gemahlen']] },
        { name: 'Koriander', muster: /koriander(?!samen|,?\s*gemahlen)/i,
          varianten: [[null, 'Thai-Basilikum', 'Minze + etwas Limettenschale']] },
        { name: 'Petersilie', muster: /petersilie/i,
          varianten: [[null, 'Schnittlauch', 'Basilikum']] },
        { name: 'Dill', muster: /\bdill/i,
          varianten: [[null, 'Schnittlauch', 'Petersilie']] },
        { name: 'Senf', kat: 'Senf', muster: /senf/i,
          varianten: [[null, 'Zitronensaft mit etwas Honig', 'Weißweinessig mit einer Prise Kurkuma']] },
        { name: 'Sojasauce', kat: 'Soja', muster: /sojasauce|sojasoße|soja-sauce/i,
          varianten: [[null, 'Kokosaminos', 'Gemüsebrühe, kräftig, mit etwas Honig']] },
        { name: 'Sojasauce', kat: 'Gluten', muster: /sojasauce|sojasoße|soja-sauce/i,
          varianten: [[null, 'Tamari (glutenfrei)', 'Kokosaminos']] },
        { name: 'Weißwein', muster: /weißwein|wein,?\s*weiß/i,
          varianten: [[null, 'Gemüsebrühe + 1 Spritzer Zitronensaft', 'weißer Traubensaft + 1 Spritzer Essig']] },
        { name: 'Rotwein', muster: /rotwein|wein,?\s*rot/i,
          varianten: [[null, 'Rinderbrühe + 1 EL Balsamico', 'roter Traubensaft + 1 Spritzer Essig']] },
        { name: 'Honig', muster: /honig/i,
          varianten: [[null, 'Ahornsirup', 'Agavendicksaft']] },
        { name: 'Ananas', muster: /ananas/i,
          varianten: [[null, 'Mango', 'Pfirsich (aus der Dose)']] },
        { name: 'Apfel', muster: /\bäpfel|\bapfel(?!mus|essig|saft)/i,
          varianten: [[null, 'Mango', U('Birne')]] },
        { name: 'Zitrone', muster: /zitrone/i,
          varianten: [[null, 'Weißweinessig (sparsam)', U('Limette')]] },
        { name: 'Kokosmilch', muster: /kokosmilch/i,
          varianten: [[null, 'Hafersahne', 'Joghurt (erst am Ende einrühren, nicht kochen)']] },
        { name: 'Rosinen', muster: /rosine/i,
          varianten: [[null, 'getrocknete Aprikosen, gewürfelt', 'getrocknete Cranberrys']] },

        /* ---------- Milchprodukte (1. Alternative pflanzlich = sicher bei Milch-Allergie) ---------- */
        { name: 'Schmand', kat: 'Milch/Laktose', muster: /schmand|crème fraîche|creme fraiche|saure sahne|sauerrahm/i,
          varianten: [[null, 'Hafer-Crème-fraîche (Haferfraiche)', L('laktosefreier Schmand')]] },
        { name: 'Sahne', kat: 'Milch/Laktose', muster: /(?<!hafer|soja|kokos|saure\s)sahne/i,
          varianten: [
              [/steif schlagen|aufschlagen|dessert|\btorte\b|kuchen/i, 'Kokossahne (gekühlt aufschlagen)', L('laktosefreie Sahne')],
              [null, 'Hafersahne (Kochsahne)', L('laktosefreie Sahne')]
          ] },
        { name: 'Butter', kat: 'Milch/Laktose', muster: /(?<!nuss|erdnuss|mandel|cashew|kakao|shea)butter(?!milch|schmalz)/i,
          varianten: [
              [W.backen, 'pflanzliche Margarine (Block)', L('laktosefreie Butter')],
              [null, 'Rapsöl', L('laktosefreie Butter')]
          ] },
        { name: 'Hartkäse', kat: 'Milch/Laktose', muster: /parmesan|pecorino|grana padano|bergkäse|hartkäse/i,
          varianten: [[null, 'Hefeflocken', L('laktosefreier Hartkäse')]] },
        { name: 'Mozzarella', kat: 'Milch/Laktose', muster: /mozzarella/i,
          varianten: [[null, 'pflanzlicher Mozzarella', L('laktosefreier Mozzarella')]] },
        { name: 'Feta', kat: 'Milch/Laktose', muster: /feta|hirtenkäse|schafskäse/i,
          varianten: [[null, 'Räuchertofu, gewürfelt', L('laktosefreier Feta')]] },
        { name: 'Frischkäse', kat: 'Milch/Laktose', muster: /frischkäse/i,
          varianten: [[null, 'pflanzlicher Frischkäse', L('laktosefreier Frischkäse')]] },
        { name: 'Käse', kat: 'Milch/Laktose', muster: /gouda|emmentaler|cheddar|reibekäse|gratinkäse|\bkäse\b|scheibenkäse|schmelzkäse|cheese/i,
          varianten: [[null, 'pflanzlicher Reibekäse', L('laktosefreier Reibekäse')]] },
        { name: 'Joghurt', kat: 'Milch/Laktose', muster: /(?<!soja)joghurt|skyr/i,
          varianten: [[null, 'Sojajoghurt', L('laktosefreier Joghurt'), 'Kokosjoghurt']] },
        { name: 'Quark', kat: 'Milch/Laktose', muster: /quark/i,
          varianten: [[null, 'Sojaquark (Sojaskyr)', L('laktosefreier Quark'), 'Kokosjoghurt']] },
        { name: 'Milch', kat: 'Milch/Laktose', muster: /(?<!kokos|hafer|soja|mandel|reis|kokosnuss)milch(?!schokolade)/i,
          varianten: [[null, 'Hafermilch', L('laktosefreie Milch')]] },

        /* ---------- Ei ---------- */
        { name: 'Ei', kat: 'Ei', muster: /\beier?\b|\beigelb|\beiweiß|\beiklar/i,
          varianten: [
              [/rührei|omelett|spiegelei|gekochte eier|hartgekocht/i, 'Rührtofu mit Kurkuma', 'Kichererbsenmehl-Omelett'],
              [/panier|panade|wenden/i, 'Mehl mit Wasser verrührt (2 EL + 3 EL pro Ei)', 'Milch oder Sahne'],
              [/bestreichen|einpinseln|glanz/i, 'Milch', 'etwas Öl mit Honig'],
              [W.backen, 'Apfelmus (2 EL pro Ei)', 'Joghurt (3 EL pro Ei)', 'zerdrückte Banane (½ pro Ei)'],
              [null, 'Speisestärke (1 EL + 3 EL Wasser pro Ei)', 'eingeweichtes Brötchen (½ pro Ei)', 'Kartoffelpüree (2 EL pro Ei)']
          ] },

        /* ---------- Getreide und Gluten ---------- */
        { name: 'Paniermehl', kat: 'Gluten', muster: /paniermehl|semmelbrösel|panko/i,
          varianten: [[null, 'glutenfreies Paniermehl', 'zerdrückte Cornflakes (glutenfrei)']] },
        { name: 'Lasagneplatten', kat: 'Gluten', muster: /lasagne/i,
          varianten: [[null, 'glutenfreie Lasagneplatten', 'Zucchini in dünnen Längsscheiben']] },
        { name: 'Mehl', kat: 'Gluten', muster: /(?<!panier|reis|mais|mandel|kichererbsen|kokos|buchweizen|kartoffel)mehl\b|weizenmehl|dinkelmehl/i,
          varianten: [
              [/andicken|binden|mehlschwitze|soße|sauce/i, 'Speisestärke (halbe Menge, kalt anrühren)', 'Kartoffelstärke'],
              [W.brot, 'glutenfreie Brotmischung', 'glutenfreie Pizzamehl-Mischung'],
              [null, 'glutenfreie Mehlmischung (gleiche Menge)', 'gemahlene Mandeln + Stärke (halb/halb)', 'Reismehl + Speisestärke (2:1)']
          ] },
        { name: 'Nudeln', kat: 'Gluten', muster: /(?<!reis|glas)nudel|spaghetti|pasta|penne|fusilli|tagliatelle|makkaroni|farfalle|linguine|rigatoni|tortellini/i,
          varianten: [
              [W.asia, 'Reisnudeln', 'Glasnudeln'],
              [null, 'glutenfreie Nudeln (Mais/Reis)', 'Linsen- oder Kichererbsennudeln']
          ] },
        { name: 'Couscous/Bulgur', kat: 'Gluten', muster: /couscous|bulgur/i,
          varianten: [[null, 'Quinoa', 'Hirse']] },
        { name: 'Brot', kat: 'Gluten', muster: /(?<!knäcke)brot\b|brötchen|toast|baguette|wrap|tortilla|fladenbrot/i,
          varianten: [[null, 'glutenfreies Brot', 'Kartoffeln oder Reis als Beilage']] },
        { name: 'Bier', kat: 'Gluten', muster: /\bbier\b/i,
          varianten: [[null, 'glutenfreies Bier', 'Brühe']] },

        /* ---------- Nüsse, Erdnüsse und Samen ---------- */
        { name: 'Erdnussbutter', kat: 'Erdnüsse', muster: /erdn[uü]ss\w*\s*(butter|mus|creme)/i,
          varianten: [[null, 'Sonnenblumenkernmus', 'Cashewmus']] },
        { name: 'Erdnüsse', kat: 'Erdnüsse', muster: /erdn[uü]ss/i,
          varianten: [[null, 'Sonnenblumenkerne, geröstet', 'Kokosflocken, geröstet']] },
        { name: 'Nussmus', kat: 'Schalenfrüchte', muster: /(mandel|haselnuss|cashew|walnuss|pistazien?)\w*\s*(mus|butter)/i,
          varianten: [[null, 'Sonnenblumenkernmus', 'Kokosmus']] },
        { name: 'Mandelmilch', kat: 'Schalenfrüchte', muster: /mandelmilch|mandeldrink/i,
          varianten: [[null, 'Hafermilch', 'laktosefreie Milch']] },
        { name: 'gemahlene Nüsse', kat: 'Schalenfrüchte', muster: /gemahlen\w*\s*(mandel|haselnu)|(mandel|haselnuss)\w*,?\s*gemahlen/i,
          varianten: [[null, 'Kokosraspeln', 'gemahlene Sonnenblumenkerne']] },
        { name: 'Nüsse', kat: 'Schalenfrüchte', muster: /mandel|haselnuss|walnuss|cashew|pistazie|pekan|macadamia|paranuss/i,
          varianten: [[null, 'Sonnenblumenkerne, geröstet', 'Kokosflocken, geröstet']] },
        { name: 'Pinienkerne', muster: /pinienkern/i,
          varianten: [[null, 'Sonnenblumenkerne, geröstet', 'Cashewkerne']] },
        { name: 'Tahin', kat: 'Sesam', muster: /tahin|sesammus|sesampaste/i,
          varianten: [[null, 'Sonnenblumenkernmus', 'Cashewmus']] },
        { name: 'Sesam', kat: 'Sesam', muster: /sesam/i,
          varianten: [[null, 'Sonnenblumenkerne', 'Mohn']] },

        /* ---------- Fleisch, Fisch und Soja ---------- */
        { name: 'Hackfleisch', muster: /hack(?!fleischfrei)/i, stichwort: /hack/i,
          varianten: [
              [W.sosse, 'Putenhack', 'rote Linsen'],
              [null, 'Putenhack', 'Sojahack']
          ] },
        { name: 'Speck', muster: /speck|bacon|pancetta|schinkenwürfel/i,
          varianten: [[null, 'Putenschinken, gewürfelt', 'geräucherter Tofu']] },
        { name: 'Schweinefleisch', muster: /schwein/i,
          varianten: [[null, 'Putenbrust', 'Kalbfleisch']] },
        { name: 'Rindfleisch', muster: /\brind|beef|steak/i,
          varianten: [[null, 'Lammfleisch', 'Putenoberkeule']] },
        { name: 'Hähnchen/Pute', muster: /hähnchen|hühnchen|\bhuhn|\bpute|truthahn|geflügel/i,
          varianten: [[null, 'Tofu (fest)', 'Kichererbsen']] },
        { name: 'Wurst', muster: /wurst|würstchen|krainer|salami|chorizo|cabanossi/i,
          varianten: [[null, 'Geflügelwurst', 'vegetarische Wurst']] },
        { name: 'Garnelen', kat: 'Fisch/Meeresfrüchte', muster: /garnele|shrimp|scampi|krabbe|gamba|meeresfrücht|muschel|tintenfisch|calamari/i,
          varianten: [[null, 'Hähnchenbrust, gewürfelt', 'Champignons, halbiert']] },
        { name: 'Lachs', kat: 'Fisch/Meeresfrüchte', muster: /lachs/i,
          varianten: [[null, 'Hähnchenbrust', 'Tofu, mariniert']] },
        { name: 'Thunfisch', kat: 'Fisch/Meeresfrüchte', muster: /thunfisch/i,
          varianten: [[null, 'Hähnchenbrust, gezupft', 'Kichererbsen, zerdrückt']] },
        { name: 'Fisch', kat: 'Fisch/Meeresfrüchte', muster: /fisch|kabeljau|seelachs|dorsch|forelle|zander|pangasius|scholle|rotbarsch|hering|makrele/i,
          varianten: [[null, 'Hähnchenbrust', 'Halloumi']] },
        { name: 'Tofu', kat: 'Soja', muster: /tofu/i,
          varianten: [[null, 'Kichererbsen', 'Hähnchenbrust']] },
        { name: 'Sojaprodukte', kat: 'Soja', muster: /soja(joghurt|milch|drink|sahne|quark|skyr|hack)/i,
          varianten: [[null, 'Haferprodukte', 'laktosefreie Milchprodukte']] },
        { name: 'Edamame', kat: 'Soja', muster: /edamame/i,
          varianten: [[null, 'Brokkoli-Röschen', U('Erbsen')]] },
        { name: 'Gelatine', muster: /gelatine/i,
          varianten: [[null, 'Agar-Agar (ca. 2 g statt 6 Blatt)', 'Speisestärke (für Cremes)']] }
    ];

    /* Was jemand mit dieser Checkbox zusätzlich auf keinen Fall vorgeschlagen bekommen soll. */
    const VERBOTEN = {
        'Milch/Laktose': t => /(milch|joghurt|sahne|butter|käse|quark|mozzarella|feta|schmand|halloumi)/i.test(t) && !/hafer|soja|kokos|margarine|hefe|pflanz|reis|laktosefrei/i.test(t),
        'Gluten': t => /weizen|dinkel|roggen|brötchen|bier\b|mehl mit wasser/i.test(t) && !/glutenfrei/i.test(t),
        'Ei': t => /\b(ei|eier|eigelb|eiweiß)\b|omelett/i.test(t) && !/kichererbsenmehl-omelett/i.test(t),
        'Erdnüsse': t => /erdn[uü]ss/i.test(t),
        'Schalenfrüchte': t => /mandel|haselnuss|walnuss|cashew|pistazie|pekan|macadamia|pinienkern/i.test(t),
        'Soja': t => /soja|tofu|tamari|edamame/i.test(t),
        'Fisch/Meeresfrüchte': t => /fisch|lachs|garnele|kabeljau|forelle/i.test(t),
        'Sellerie': t => /sellerie/i.test(t),
        'Senf': t => /senf/i.test(t),
        'Sesam': t => /sesam|tahin/i.test(t),
        'Paprika': t => /\bpaprika(?!pulver)/i.test(t)
    };

    const NIE = /kürbis/i;
    const FLEISCH = /\b(fleisch|hähnchen|hühnchen|geflügel|rind(er|fleisch)?\b|schwein|hack|fisch|lachs|garnele|thunfisch)/i;

    /* Alte Einträge „Erdnüsse/Nüsse“ werden auf die getrennten Punkte umgestellt. */
    function altAuflösen(liste) {
        const out = [];
        (liste || []).forEach(a => {
            if (a === 'Erdnüsse/Nüsse') out.push('Erdnüsse', 'Schalenfrüchte');
            else out.push(a);
        });
        return [...new Set(out)];
    }

    function lese(key, fallback) {
        try {
            const v = JSON.parse(localStorage.getItem(key));
            return v == null ? fallback : v;
        } catch (e) {
            return fallback;
        }
    }

    /* Welche Einträge der Liste in einem freien Text vorkommen („Mag ich nicht“, „Weitere …“). */
    function ausText(text) {
        const t = String(text || '');
        if (!t.trim()) return [];
        return LISTE.filter(e => (e.stichwort || e.muster).test(t));
    }

    /* Alle Personen aus dem Profil, mit Namen, Ernährungsform, Allergien und „Mag ich nicht“. */
    function personen() {
        const liste = lese(DETAILS_KEY, []);
        return (Array.isArray(liste) ? liste : []).map((p, i) => {
            const texte = Array.isArray(p.texte) ? p.texte : [];
            /* texte: [Name, Vorlieben, Mag ich nicht] (Reihenfolge der Felder auf der Personen-Seite) */
            const magNicht = String(texte[2] || '');
            const weitere = String(p.weitere != null ? p.weitere : (texte[3] || ''));
            return {
                index: i,
                name: (p.name || texte[0] || '').trim() || `Person ${i + 1}`,
                ernaehrung: (p.ernaehrung || '').toLowerCase(),
                allergien: altAuflösen(p.allergien),
                eigeneErsaetze: p.eigeneErsaetze || {},
                magNicht,
                weitere
            };
        });
    }

    /* Alle Unverträglichkeiten, die bei mindestens einer Person eingetragen sind. */
    function unvertraeglichkeiten() {
        const alle = new Set();
        personen().forEach(p => p.allergien.forEach(a => alle.add(a)));
        return [...alle];
    }

    /* Auswahl „Wer isst mit?“ für ein Rezept: { ids: [Personen-Nummern], weitere: Zahl }. */
    function werIsstMit(rezeptId) {
        const alle = lese(WER_KEY, {});
        const gespeichert = alle && alle[rezeptId];
        const anzahlPersonen = Number(lese(ANZAHL_KEY, 2)) || 2;
        const standard = Array.from({ length: anzahlPersonen }, (_, i) => i);
        if (!gespeichert) return { ids: standard, weitere: 0 };
        return {
            ids: Array.isArray(gespeichert.ids) ? gespeichert.ids : standard,
            weitere: Math.max(0, Number(gespeichert.weitere) || 0)
        };
    }

    function werIsstMitSpeichern(rezeptId, auswahl) {
        const alle = lese(WER_KEY, {}) || {};
        alle[rezeptId] = { ids: auswahl.ids, weitere: auswahl.weitere };
        try { localStorage.setItem(WER_KEY, JSON.stringify(alle)); } catch (e) { /* Speicher voll oder gesperrt */ }
    }

    /* Die Personen, die beim Rezept mitessen. */
    function gewaehlte(rezeptId) {
        const auswahl = werIsstMit(rezeptId);
        return personen().filter(p => auswahl.ids.includes(p.index));
    }

    /* Wofür die Zutat im Gericht da ist: Zutat, Titel, Stichwörter und die Schritte, in denen sie vorkommt. */
    function kontext(eintrag, zutatText, rezept) {
        const teile = [zutatText];
        if (rezept) {
            teile.push(rezept.titel || '', rezept.kategorie || '', (rezept.tags || []).join(' '));
            const schritte = (rezept.schritte || []).map(s => typeof s === 'string' ? s : (s && s.text) || '');
            const passend = schritte.filter(s => eintrag.muster.test(s));
            teile.push((passend.length ? passend : schritte).join(' '));
        }
        return teile.join(' ');
    }

    function variante(eintrag, ctx) {
        const v = eintrag.varianten.find(([wenn]) => wenn && wenn.test(ctx))
            || eintrag.varianten.find(([wenn]) => !wenn)
            || eintrag.varianten[0];
        return v.slice(1).map(a => typeof a === 'string' ? { t: a } : a);
    }

    /* Was diese Person meidet: Einträge der Liste mit Grund. */
    function gemiedenVon(p) {
        const out = [];
        LISTE.forEach(e => { if (e.kat && p.allergien.includes(e.kat)) out.push({ e, grund: e.kat, streng: true }); });
        ausText(p.weitere).forEach(e => { if (!out.some(x => x.e === e)) out.push({ e, grund: 'Unverträglichkeit', streng: true }); });
        ausText(p.magNicht).forEach(e => { if (!out.some(x => x.e === e)) out.push({ e, grund: 'Mag ich nicht', streng: false }); });
        return out;
    }

    /* Passt ein Vorschlag nicht für diese Person (selbst unverträglich oder nicht gemocht)? */
    function fuerPersonVerboten(p, text, gemieden) {
        if (NIE.test(text)) return true;
        /* Mengenhinweise in Klammern („2 EL pro Ei“) zählen nicht als Zutat. */
        const kern = text.replace(/\([^)]*\)/g, ' ');
        if (p.allergien.some(a => (VERBOTEN[a] || (() => false))(kern))) return true;
        /* Angekreuzte Punkte prüft VERBOTEN (dort sind z. B. glutenfreie oder pflanzliche Produkte erlaubt).
         * Alles aus „Mag ich nicht“ und „Weitere Unverträglichkeiten“ über die Stichwörter. */
        return gemieden.some(g => !(g.e.kat && p.allergien.includes(g.e.kat)) && g.e.muster.test(kern));
    }

    function anzeigeText(a, streng) {
        if (a.laktose) return `${a.t} (nicht bei Milch-Allergie)`;
        if (a.unv && streng) return `${a.t} (nicht bei Allergie)`;
        return a.t;
    }

    /* Ersatz für eine Zutat. Es wird EIN Gericht für alle gekocht: Darum gibt es eine gemeinsame Liste
     * mit Vorschlägen, die für alle übergebenen Personen passen (Standard: alle).
     * rezept (optional) hilft, den passenden Ersatz für die Verwendung zu finden.
     * Ergebnis: [] (kein Ersatz nötig) oder [{ vorschlaege: [...] }] */
    function fuerZutat(zutat, liste, rezept) {
        const text = [zutat.name, zutat.text].filter(Boolean).join(' ');
        const nehmen = liste || personen();
        const alle = nehmen.map(p => ({ p, gemieden: gemiedenVon(p) }));
        const kandidaten = [];
        let noetig = false;

        const dazu = (a, streng, eigen) => {
            const vorhanden = kandidaten.find(k => k.t === a.t);
            if (vorhanden) { vorhanden.streng = vorhanden.streng || streng; return; }
            kandidaten.push({ ...a, streng, eigen: !!eigen });
        };

        alle.forEach(({ p, gemieden }) => {
            const schonGezeigt = new Set();
            gemieden.forEach(({ e, grund, streng }) => {
                if (!e.muster.test(text)) return;
                /* Pro Zutat nur der erste passende Eintrag je Grund (z. B. „Erdnussbutter“ vor „Erdnüsse“). */
                const schluessel = grund + '|' + (e.kat || e.name);
                if (schonGezeigt.has(schluessel)) return;
                schonGezeigt.add(schluessel);
                noetig = true;
                const eigen = e.kat && (p.eigeneErsaetze || {})[e.kat];
                if (eigen) dazu({ t: String(eigen).trim() }, false, true);
                variante(e, kontext(e, text, rezept)).forEach(a => dazu(a, streng));
            });
            if (/vegetarisch|vegan/.test(p.ernaehrung) && FLEISCH.test(text)) {
                noetig = true;
                ['Tofu', 'Kichererbsen', /vegan/.test(p.ernaehrung) ? 'Linsen' : 'Halloumi'].forEach(t => dazu({ t }, false));
            }
        });
        if (!noetig) return [];

        /* Nur, was für alle am Tisch passt. Eigene Ersätze zuerst, dann die sicheren, dann verwandte/laktosefreie. */
        const rang = k => k.eigen ? 0 : (k.unv || k.laktose ? 2 : 1);
        const vorschlaege = kandidaten
            .filter(k => alle.every(({ p, gemieden }) => !fuerPersonVerboten(p, k.t, gemieden)))
            .map((k, i) => ({ k, i }))
            .sort((a, b) => rang(a.k) - rang(b.k) || a.i - b.i)
            .slice(0, 2)
            .map(({ k }) => k.eigen ? `${k.t} (dein eigener Ersatz)` : anzeigeText(k, k.streng));
        return [{ vorschlaege: vorschlaege.length ? vorschlaege : ['weglassen oder selbst ersetzen (kein passender Vorschlag)'] }];
    }

    window.KPErsatz = { fuerZutat, unvertraeglichkeiten, personen, werIsstMit, werIsstMitSpeichern, gewaehlte, LISTE, REGELN: LISTE };
})();
