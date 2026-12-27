# ROADMAP – Survival-Sandbox + Rundenmodus

Auftrag (2026-12-22): Survival-Sandbox nach dem Spielprinzip von Unturned, dazu ein Teammodus nach dem
Prinzip von CS 1.6. **Eigenes Spiel:** eigene Namen, Figuren, Grafik, Karten, Klänge – nichts kopieren.
Autonom arbeiten, nicht auf Eingaben warten.

Arbeitsweise: Branch `claude/funny-franklin-k9qk30`; nach jedem Punkt alle Tests
(`for t in tests/*.js; do timeout 100 node $t </dev/null; done`) und eine Browser-Probe, dann committen,
pushen und hier abhaken. Neue `js/*.js` in `index.html`, `sw.js` (FILES) und die Test-Bundles eintragen.
Neue Nachrichtentypen Gast→Host in die Whitelist in `net.js/_wireDataChannel`. Neuer Modus-String überall,
wo `matchMode` gelesen wird. Geänderte Formate → `NET_PROTOCOL_VERSION` erhöhen.

## A. Survival-Grundlage
- [x] A1 Item-System: `ITEM_DEFS` (Kategorie, Gewicht, Stapel, Wirkung), Ausrüstungsplätze (Kopf, Körper, Beine, Rucksack), Speicherformat v2 mit Migration von v1. *Test: items_test – v1-Stand lädt, Rucksack erhöht Kapazität.*
- [x] A2 Inventar-/Crafting-Bildschirm (I), auch per Touch; Rezepte zeigen Zutaten, manche brauchen Werkbank. *Test: items_test – Rezept nur mit Zutaten/Werkbank; Browser: öffnen, craften.*
- [x] A3 Waffen und Munition als Items (Start: Fäuste/Messer, Nachladen aus dem Inventar); Arcade-Modi unverändert. *Test: ohne Munition kein Nachladen.*
- [x] A4 Nahkampf und Werkzeuge: Bäume → Holz, Felsen → Stein; Vorkommen wachsen nach. *Test: Axt am Baum liefert Holz.*
- [x] A5 Beute je Gebäudetyp (Wohnen, Polizei/Militär, Lebensmittel, Medizin), in Gebäuden. *Test: Loot liegt in Gebäuden, Tabellen unterscheiden sich.*
- [x] A6 Tod: Beutesack am Todesort; Respawn am Bett, sonst zufällig. *Test.*
- [x] A7 Zombies: hören Schüsse, Ducken leiser; normal/schnell/Koloss; Nachthorden. *Test.*
- [x] A8 Zustände: Blutung, Beinbruch durch Stürze, Infektion/Immunität; Gegenmittel. *Test.*
- [x] A9 Bauen im Raster: Fundament, Wand, Türrahmen, Tür (nur Besitzer), Dach, Bett. *Test.*
- [x] A10 Tiere, Lagerfeuer/Kochen, Anbau; Erfahrung und Fertigkeiten. *Test.*

## B. Rundenmodus (nach A3 beginnen)
- [x] B1 Neuer Modus neben dem bisherigen TDM: Runden ohne Respawn, Standzeit, Sieg durch Ausschalten/Zeit, Seitenwechsel, erster auf N Runden; auch solo (lokaler Host ohne Netz). *Test: rounds_test.*
- [x] B2 Geld (Start, Abschuss, Rundensieg, wachsender Verlustbonus, Obergrenze) und Kaufmenü (Taste + Touch) nur in Kaufzone und Kaufzeit; Weste und Helm. *Test.*
- [x] B3 Bots füllen die Teams (Wegfindung, Zielen mit Schwierigkeitsgrad). *Test: Runde mit Bots endet.*
- [x] B4 Granaten: Spreng, Blend, Rauch (Rauch blockt Sicht, keine Kugeln); Waffe fällt beim Tod. *Test.*
- [x] B5 Sprengsatz legen/entschärfen an zwei Zielorten. *Test.*
- [x] B6 Eigene Rundenkarte. *Test: Spawns, Zielorte, Wege erreichbar.*

## C. Abschluss
- [x] C1 README und PROJECT_STATE aktualisiert; übrige Wecknachrichten gelöscht; kurzer Bericht an den Nutzer.

## D. Weiterer Ausbau (ab „Fahre fort“)
- [x] D1 Zuschauen: Wer tot ist, wechselt per Klick/Leertaste/Feuer-Taste zwischen lebenden Mitspielern und sieht, wen er beobachtet. *Test: rounds_test.*
- [x] D2 Zweite Rundenkarte „Frachthof“, wählbar allein und beim Hosten. *Test: Wege zu allen Zielorten, Bot-Partie endet auf beiden Karten.*
- [x] D3 Händler im Survival: verkaufen und kaufen gegen Marken, vom Host geprüft. *Test: items_test.*

## E. Feinschliff
- [x] E1 Wechselnde Aufträge im Lager und am Händlerstand (auch per Touch): Ware aus dem Inventar abliefern, Lohn in Marken. *Test: items_test.*
- [x] E2 Bots werfen Granaten (kaufen sie bei genug Geld, werfen auf Gegner in mittlerer Entfernung, nie auf Mitspieler in der Nähe des Ziels). *Test: rounds_test.*

## F. Nächste Runde (2026-12-23)
- [x] F1 Team-Deathmatch gegen Bots (allein und als Auffüllung): Wiedereinstieg, Abschusslimit, freie Waffenwahl, auf beiden Rundenkarten. *Test: Bot-Partie erreicht das Limit.*
- [x] F2 Rückstoß mit Wirkung: Dauerfeuer verzieht das echte Zielen nach festem Muster und erholt sich. *Test.* (Muster war schon vorhanden; ergänzt: Zielen erholt sich nach der Feuerpause)
- [x] F3 Einsatz: Sprengsatz piept immer schneller (auch beim Gast); Waffe fallen lassen und aufheben. *Test.*
- [x] F4 Taschenlampe für die Nacht (Taste und Touch). *Test.*
- [x] F5 Versorgungsabwürfe mit Ansage und Kartenmarke. *Test: begehbarer Ort, Inhalt, Gast.*
- [x] F6 Basisverteidigung: Infizierte beschädigen Gebautes, Stachelfalle, Regensammler, Reparieren. *Test inkl. Speichern und Gast.*
- [x] F7 Bogen mit Pfeilen (lautlos) und Angeln. *Test.*
- [x] F8 Durchspiel-Test ab leeren Händen nur mit echten Aktionen; jedes Rezept, Bauteil und jeder Auftrag ist erreichbar und tragbar. *(vor F5 erledigen)* (Fund: Beutestapel ließen sich nur ganz aufheben – jetzt teilweise)

## G – Einstieg und Alltagstauglichkeit

- [x] G1 „Erste Schritte“: die Anzeige nennt das nächste sinnvolle Ziel, bis man sich eingerichtet hat. *Test.*
- [x] G2 Überlebensstand neu beginnen (mit Rückfrage). *Test.*
- [x] G3 Rechenzeit bei großer Basis und Horde messen und nötigenfalls senken. (24 Infizierte: 78 → 8 ms je Bild im Node-Test; Kollisionsprüfung)

## H – Nachweise

- [x] H1 Nur mit Antippen: ab leeren Händen Rucksack, Werkbank, Auftrag; Stand übersteht Neuladen. (Chromium-Touch-Emulation)
- [x] H2 Bildzeiten in Chromium bei Nacht mit Horde, Lampe an/aus. (Logik 4,4 ms je Bild; Grafik nur in Software gemessen: Lampe 133 → 159 ms, echte Bildrate ungeprüft)
- [x] H3 Dauerlauf je Modus: keine Seitenfehler, keine wachsenden Objektzahlen. (je 10 Spielminuten, vorgespult)

## I – Fehlersuche und Lücken (2026-12-23)

- [x] I1 Host verschwindet ohne Abschied: der Gast kommt ins Menü, Wiederverbinden bleibt möglich.
- [x] I2 Abschied des Hosts bei offenem Inventar: keine neue Maussperre. *Test für „bye“.*
- [x] I3 Bauten reparieren auch neben einem Fahrzeug; Kisten- und Fahrzeugreihen unabhängig. *Test.*
- [x] I4 Gäste behalten Inventar, Ausrüstung und Fortschritt, wenn der Host neu lädt. *Test über WebRTC.*
- [x] I6 Beim erneuten Hosten bleibt die Welt erhalten (vorher neuer Seed, Basis des Hosts weg).
- [x] I5 Moduswechsel aus laufender Runde, Zufallstest mit >70 % Spielzeit (Tastatur und Touch), Alpen nach vielen Wechseln messen.
- [x] I7 Ein Gast behält seine eigene Solo-Welt (Seed und Stand) nach dem Besuch beim Host. *Test.*
- [x] I8 Lädt nur der Host neu, kommt der wartende Gast mit dem neuen Code wieder hinein. *WebRTC geprüft.*
- [x] I9 Nach dem Koop bleibt beim Host auch der noch nicht automatisch gespeicherte Stand. *Test.*
- [x] I10 Gäste werden auch nach einem Weltwechsel wieder gespeichert. *Test.*
- [x] I11 Deathmatch auf Survival-Karten nimmt eine Wegwerfwelt und rührt den Speicherstand nicht an. *Test.*
- [x] I12 Neu geladener Gast kommt auch bei vollem Raum sofort zurück, mit seinem Stand und ohne Geistereintrag. *Test, WebRTC mit drei Gästen.*
- [x] I13 Gespeicherte Fahrzeuge sind nicht mehr von Fahrern alter Sitzungen besetzt. *Test.*
- [x] I14 Nur Koop speichert in Sitzungen; ein unlesbarer Stand wird nicht überschrieben. *Test.*
- [x] I15 Flache Handys: Tasten lassen die Bildmitte frei; Hinweise nennen Knöpfe statt Tasten.
- [x] I16 Scharfschützen-Bots lösen Patts auf große Entfernung auf. *Test.*
- [x] I17 Linkshänder: keine Überdeckung von Tasten und Anzeigen, Tasten auf der richtigen Seite.
- [x] I18 Meldung, wenn der Spielstand nicht gespeichert werden kann.

## J – Weitere Spielinhalte (ab 2026-12-23)

- [x] J0 Gespeicherte Welten schützen: derselbe Seed ergibt bei jedem Laden dieselbe Welt (vorher wich jeder zweite Aufbau ab). *Test.*
- [x] J1 Kisten und Fahrzeuge: wählen, was und wie viel ein- und ausgeladen wird.
- [x] J2 Mehr Waffen: Revolver, Präzisionsgewehr, Leichtes MG (Arena, Einsatz-Kaufmenü, Survival-Beute). *Test.*
- [x] J3 Große Karte (M, Touch: KARTE) mit Basis, Bett, Fahrzeugen, Händler, Abwurf, Mitspielern und Wegpunkt. *Test.*
- [x] J4 Chat (Enter, Umschalt+Enter fürs Team) und Funkbefehle (Komma); Touch: CHAT. *Test.*
- [x] J5 Mitfahren (E an besetztem Fahrzeug); Laster mit mehr Ladefläche und schneller Flitzer. *Test.*
- [x] J6 Dritte eigene Arena „Steinbruch“ für Einsatz und Team-Deathmatch. *Test.*

## K – Mittel- und Langzeitspiel (ab 2026-12-23)

Eigene Namen, Gestaltung, Aufgaben und Klänge. Je Punkt: Test, Browser-Probe aus Spielersicht, bei
Netzwerkfolgen WebRTC als Host und Gast, Speichern/Laden vergleichen, erst bei grünen Tests committen.

- [x] K0 Altlasten: README berichtigen; Schrot eines Gasts trifft Fahrzeuge und Bauteile so stark wie beim Host. *Test: gleicher Schuss, gleicher Schaden.*
- [x] K1 Gefahrenzone um die Militärposten mit bester Beute; Schutzmaske und Filter. *Test: ohne Maske Schaden, mit Maske und Filter keiner; Filter verbraucht sich.*
- [x] K2 Zwei eigene Pilz-Infizierte: Sporenschleuderer (Wurfkapseln) und Knollenträger (platzt beim Tod). *Test: spore_test; WebRTC als Gast.*
- [x] K3 Waffenaufsätze (Rotpunktvisier, Schalldämpfer, Großmagazin): in Militär- und Polizeibeute, beim Händler und an der Werkbank; im Inventar montieren und abnehmen; Host und Schütze rechnen mit denselben Werten. *Test: mods_test, WebRTC-Probe als Gast.*
- [x] K4 Auftragskette in fünf Schritten: Material, Atemschutz, Erregerprobe aus dem Sperrgebiet, Gegenmittel, Einsatztagebuch. Melden beim Händler oder im Waldlager (im Inventar). Fundstücke liegen erneut bereit, wenn sie verloren gehen. *Test: mission_test.*
- [x] K5 Basistechnik: Stromerzeuger (bis 5 Kanister, je 4 Minuten), Flutlicht (Licht bei Nacht; keine neuen Infizierten und Horden im Umkreis von 40 m) und Selbstschussanlage (lädt Sturmgewehrmunition, braucht Strom). *Test: base_test.*
- [x] K6 Team-Deathmatch als Host und Gast über WebRTC durchgespielt: Beitritt, Punktestand, Teams, Punktetafel, Tod und Wiederkehr, Abschuss durch den Gast, Ergebnisbildschirm (Ende über die Zeit). Behoben: Am Team-Start blickte man nach außen gegen die Wand. *Test: yaw_test.*
- [x] K7 Kartengestaltung (Wunsch vom 2026-12-23): vier Arenen neu, Alpen-Start, Rundenkarten eingekleidet, Open World und Grenzland mit weichen Regionsübergängen, Ufern, Straßenmarken, Schildern und Waldlager. Einzelkarte Stadt mit neuer Südsiedlung; Downtown, Dschungel und Alpen wirkten in den Bildern nicht leer und blieben so (bis auf den Alpen-Start). *Test: arenas_test, dm_test, world_test.*
- [x] K8 Fließende Übergänge (Wunsch vom 2026-12-23) in Open World und Grenzland: Gelände ohne Kämme und Kanten an den inneren Grenzen, breiterer Farbverlauf, Bewuchs der Nachbarregion, gestufte Skyline, Umzug alter Basen. *Test: border_test, world_test.*

## L – Feinschliff nach dem ersten Durchgang (ab 2026-12-23)

- [x] L1 Gastschüsse auf Infizierte auch während des Spawn-Schutzes des Hosts. *Test: mods_test und WebRTC (Gast tötet, Abschuss und Erfahrung kommen an).*
- [x] L2 Aufsätze an der Waffe sichtbar, Zielansicht mit Rotpunktvisier. *Test: Teile erscheinen und verschwinden, nichts davon in den Arenen, Visierpunkt in der Bildmitte.*
- [x] L3 Team-Deathmatch: Anzeige ohne Überlappung, Ende über das Abschussziel geprüft.
- [x] L4 Knollenträger platzt erst nach kurzer Warnung. *Test: in der Frist kann man Abstand gewinnen.*
- [x] L5 Eigene Bauten abreißen (Teil des Materials zurück); zerstörte oder abgerissene Kisten lassen ihren Inhalt als Beutesack liegen. *Test: dismantle_test.*

## M – Gelände und Durchspielen (ab 2026-12-23)

- [x] M1 Alpenpass ohne senkrechte Böschungen (vorher bis zu 49 m); Grundrisse unverändert, alte Spielstände ziehen mit. *Test: border_test, world_test (nur Höhen neu).*
- [x] M2 Sitzungen als Gast über WebRTC: Sammeln, Spitzhacke, Haus mit Tür, Bett und Kiste; mit echten Tasten durch die Tür ins Haus und den Pass hinauf; Infizierte bringen den Gast nachts um; Beutesack wiederholen; erneuter Beitritt behält Gepäck, Rucksack und Aufsatz (diese drei dafür direkt gegeben). Versetzen zwischen den Orten per Skript. Schaden an Bauten und Autofahrt als Gast nicht geprüft (Auto nur allein).
- [x] M3 Aus M1/M2: schwebende Gipfelmäuerchen behoben (border_test prüft alle Objekte); Gäste bekommen Rückmeldung bei vollem Inventar, fremder Tür, fehlendem Platz oder Material.

## N – Inselkarte (Wunsch vom 2026-12-23: Karte wie bei Unturned)

Eigene Insel mit eigenen Namen und eigenem Grundriss, keine Nachbildung einer fremden Karte.

- [x] N1 Unregelmäßige Küste, Strände, Meer ringsum, Waten ohne Schwimmen; Berg und Hügel. *Test: island_test.*
- [x] N2 Elf benannte Orte (seit N6: 17) mit Freiland dazwischen, Ringstraße und Stichstraßen; Gebäude eben, trocken, neben der Fahrbahn; alle Orte und alle Beute zu Fuß erreichbar. *Test: island_test.*
- [x] N3 Beute passt zur Art des Gebäudes; Sperrgebiet auf der abgelegenen Basis; abseits der Orte weniger Infizierte. *Test: island_test (Beute, Sperrgebiet).*
- [x] N4 Große Karte und Minikarte mit Gelände und Ortsnamen; Ortsname beim Betreten.
- [x] N5 Koop-Welt wählbar; bisherige Welten und Spielstände bleiben. *Test: world_test (alte Karten unverändert); WebRTC als Gast: Beute aufheben, Auto fahren.*
- [x] N6 Deutlich größere Welt (Wunsch vom 2026-12-23): Insel 1600 × 1600 m (vierfache Fläche), 17 Orte, Gelände in Kacheln. Gemessen im Test-Browser: weniger Zeichenaufrufe als Open World (405 gegen 1682), Laden 2,7 s gegen 0,8 s. Bildrate auf echten Geräten nicht gemessen. *Test: island_test.*
- [x] N7 Nachprüfung der großen Insel: Hafen liegt am Wasser, jeder Ort außer dem Startlager hat Außenfunde, Gesteinsdichte angepasst, Gebautes übersteht Neuladen, Gast mit 5-fach gedrosseltem Prozessor kommt herein (39 s; vorher „Host nicht erreichbar“). *Test: island_test, WebRTC.* Offen: fünf der 17 Orte sind Kopien anderer, Bildrate auf echten Geräten.
- [x] N8 Richtig große Welt zum Erkunden (Wunsch vom 2026-12-24): 3200 × 3200 m, 33 benannte Orte, rund 60 Fundorte abseits der Wege, Innenstadt Kieselstadt, Dschungel mit Dorf und Tempel. Gemessen im Test-Browser: 360–720 Zeichenaufrufe (Open World 1682), Laden 5–6 s, JavaScript-Speicher rund 300 MB (Open World 100 MB), Koop-Beitritt 25 s. *Test: island_test, smoke_test, WebRTC.* Offen: Handys (Speicher rund 300 MB JavaScript, rund 1,5 GB Browser gesamt, Ladezeit, Bildrate) ungemessen – Absturz auf schwachen Handys ist möglich; viele Orte nutzen dieselben Bausteine; obere Stockwerke der Hochhäuser sind leer. Der Rückschritt beim gedrosselten Gast ist behoben: Der Weltzustand rechnete fünfmal je Sekunde die Lage aller Objekte neu (2-fach gedrosselt: Beitritt 70 s).
- [x] N9 Karte stückweise nachladen (Wunsch vom 2026-12-24): Gelände und Bewuchs in 201-m-Kacheln, laden ab 430 m, freigeben ab 600 m; der Host baut auch rund um die Mitspieler (gleiche Weite). Gemessen im Test-Browser gegenüber N8: Laden 2 s statt 7 s, JavaScript-Speicher 80–170 MB statt 300 MB, Koop-Beitritt 8 s statt 25 s (5-fach gedrosselt 25 s). *Test: island_test (Nachladen), WebRTC.* Offen: Handys ungemessen; das Höhenraster (ca. 1 s Ladezeit) und die Sammelvorkommen (ca. 0,5 s) entstehen noch für die ganze Karte; in Speicherständen vom Stand N8 kann jetzt ein Baum in der eigenen Basis stehen.
- [x] N10 Gebäude mit nachladen (Wunsch vom 2026-12-24): Feste Teile werden nach dem Bauen als Bauteillisten je Kachel gehalten und mit ihr wieder zu Objekten; Hindernisse und Beute gelten weiter überall. Gemessen: JavaScript-Speicher nach dem Laden 62 statt 78 MB, Ladezeit unverändert rund 2 s. *Test: island_test (fernes Haus, gleiche Trefferflächen), WebRTC.* Offen: Lampenlichter in Häusern bleiben dauerhaft geladen; einzelne Bauschritte dauern im Test-Browser bis rund 60 ms.

## O – Spielgefühl wie in Unturned (Wunsch vom 2026-12-24: weiterarbeiten bis zum Wochenlimit)

Eigene Gestaltung und Namen. Je Punkt: Test, Blick ins Spiel, eigener Commit und Push.

- [x] O1 Aufgeräumte Anzeige: kompakte Balken unten links (Nahrung, Wasser, Immunität, Ausdauer, Leben), Zeit und Ziel oben rechts, Gegenstandsname am Fadenkreuz, Tastenliste im Inventar; Arcade-Punkte im Survival ausgeblendet. Fäuste, Messer und Werkzeuge mit richtigen Händen und Armen. *Test: alle; Blick ins Spiel am PC und als Handy.*
- [x] O2 Beute als erkennbare Modelle (`js/items3d.js`): 52 Gegenstände, je ein geteiltes Netz; Ring nur unter dem, was F gerade nimmt; ferne Beute wird nicht gezeichnet. *Test: items_test; Blick auf alle Modelle.*
- [x] O3 Zustand in Prozent für Waffen, Werkzeug und Schutzkleidung: Funde 30–100 %, Schüsse, Hiebe und Treffer nutzen ab, unter 50 % weniger Schaden, Schutz sinkt mit dem Zustand; Reparieren im Inventar gegen Material. Kisten und Beutesäcke merken sich den Zustand nicht je Stück (er bleibt beim Spieler je Art). *Test: items_test.*
- [x] O4 Haltungen in Survival: zweimal X (Handy: DUCKEN zweimal) legt hin – langsamer, lautlos, für Infizierte kaum zu sehen, ruhigeres Zielen, flacheres Ziel; X oder Leertaste steht auf. Anzeige bei den Balken. *Test: items_test; Blick ins Spiel.*
- [x] O5 Schnellleiste mit den getragenen Waffen (Zifferntasten, Zustand) und Verbrauchsgütern; Bildsymbole aus den Modellen auch im Inventar. Am Handy ausgeblendet. *Test: items_test; Blick ins Spiel.*
- [x] O6 Regenschauer auf der Survival-Karte (Host würfelt, Gäste sehen dasselbe): dunklerer Himmel, weniger Sicht, Regengeräusch, trocken unter Dächern, Regensammler viermal so schnell voll. *Test: items_test; Blick ins Spiel.*
- [x] O7 Infizierte in unterschiedlicher Kleidung (Zivil, Arbeiter, Polizei, Sanitäter, Militär, Wanderer) mit passender Beute; Mitspieler als Menschen mit sichtbarem Helm, Weste, Jacke, Hose und Rucksack. *Test: items_test; Blick ins Spiel.*
- [x] O8 Ego-Arme wie bei den anderen Figuren (Wunsch vom 2026-12-24): Kästen für Hand, Unter- und Oberarm in den Farben der eigenen Figur (Survival: Haut und Hemd bzw. Jacke; sonst Söldner-Farben); Waffen sitzen höher, damit man sie sieht. *Test: items_test; Blick ins Spiel.*
- [x] O9 Kompass oben in der Mitte (Survival, am Handy ausgeblendet) mit Richtungen, Händlerlager, eigenem Bett und Kartenmarke samt Entfernung. *Test: items_test; Blick ins Spiel.*
- [x] O10 Wasser holen an Fluss, Teich und Meer (F; mit Angel geduckt): trübes Wasser stillt Durst, macht aber krank; am Lagerfeuer abgekocht ist es sauber. *Test: items_test, progress_test.*
- [x] O11 Lärm beim Fahren: ein fahrendes Fahrzeug lockt Infizierte in der Nähe an (je schneller, desto weiter, höchstens 70 m). *Test: items_test.*
- [x] O12 Überlebenszeit: Anzeige „Tag n“ (ein Spieltag = 4 Minuten), beim Tod steht, wie lange man durchgehalten hat; statt Punkten im Survival. *Test: items_test; Blick ins Spiel.*
- [x] O13 Böller zum Ablenken (1 Stoff + 1 Metallteil = 2): im Inventar werfen, knallt nach 1,5 s 16 m voraus und lockt Infizierte im Umkreis von 45 m dorthin. *Test: items_test.*
- [x] O14 Holzfällen sichtbar: ein abgeholzter Baum kippt um, ein Stumpf bleibt, das Hindernis verschwindet; später wächst er nach. *Test: island_test.*
- [x] O15 Infizierte hört man: Stöhnen aus ihrer Richtung (bis 40 m), aufgescheuchte öfter, der Koloss tiefer. *Test: items_test.*
- [x] O16 Erholung: wer satt und getrunken ist (je ab 60), nicht blutet und wenig infiziert ist, gewinnt alle 3 s einen Lebenspunkt; am Lagerfeuer oder im eigenen Bett dreimal so schnell. *Test: items_test.*
- [x] O17 Geteilte Kartenmarken: die auf der Karte gesetzte Marke sehen Mitspieler im Team (bzw. alle im Coop) auf Minikarte und Kompass, mit Namen. *Test: net_test.*
- [x] O18 Fehler aus dem Koop-Probelauf behoben: beim Host wurden Gäste nie geduckt oder liegend gezeichnet, weil `_setAvatarTarget` nur die Netzfelder `cr`/`pr` las, nicht `crouch`/`prone` des Actors. *Test: net_test; Koop-Probelauf.*
- [x] O19 Schwimmen (Insel, Survival): tiefes Wasser wird durchschwommen statt blockiert; 40 s Kraft (mit Ausdauer-Fertigkeit mehr), danach Schaden; keine Waffen, kein Ducken. Gegner und Fahrzeuge bleiben an Land. Kurzes Antippen der Leertaste zum Aufstehen geht nicht mehr verloren. *Test: island_test.*
- [x] O20 Fernglas: aus Militär-/Polizeibeute, vom Händler oder von der Werkbank; zoomt mit rechter Maustaste bzw. ZOOM, wenn die Waffe kein Visier hat; dabei fällt kein Schuss. *Test: items_test.*
- [x] O21 Vollmond: jede vierte Nacht (Welttag, 4 Minuten) rötlicher Himmel, 60 % mehr Infizierte, Horden alle 40 s, doppelte Erfahrung je Abschuss. Der Welttag wird gespeichert und an Gäste übertragen. *Test: island_test.*
- [x] O22 Dunkler Nachthimmel: Himmel und Wolken werden nachts wirklich dunkel (vorher wie bewölkter Nachmittag), Vollmond deutlich rot. *Im Spiel angesehen.*
- [x] O23 Scheinwerfer und Hupe: nachts leuchtet das besetzte Fahrzeug nach vorn; am Steuer hupt H bzw. HUPE, was Infizierte im Umkreis von 90 m anlockt und alle hören. *Test: items_test.*
- [x] O24 Tankstelle: verbrauchte Kanister bleiben leer zurück (auch als Werkstattbeute) und lassen sich an den Zapfsäulen am Rasthof Mitte mit F wieder füllen. *Test: island_test.*
- [x] O25 Handgranate (Militärbeute, Werkbank): im Inventar werfen, nach 2 s Sprengwirkung in 7 m auf Infizierte, Tiere, Bauten und Spieler, auch den Werfer; Wände und Hügel schützen; lockt Infizierte an. *Test: items_test.*
- [x] O26 Nachtsichtgerät (seltene Militärbeute, Kopfplatz, an der Figur sichtbar): die Lampen-Taste schaltet eine grüne Nachtsicht mit angehobenem Grundlicht; Absetzen beendet sie. *Test: items_test.*
- [x] O27 Fensterwand beim Bauen: feste Wand mit Öffnung, durch die man aus der Basis schießt; trägt ein Dach wie die Hauswand. *Test: dismantle_test.*
- [x] O28 Minikarte nicht mehr lange blau: die Geländekarte wird zuerst rund um den Spieler gezeichnet statt ab dem Startlager. *Test: island_test; im Spiel angesehen.*
- [x] O29 Machete: Nahkampfwaffe zwischen Messer und Axt (schneller Hieb, 40 Schaden), aus Werkstattbeute oder von der Werkbank. *Test: items_test; im Spiel angesehen.*
- [x] O30 Treppe beim Bauen: steigt in Blickrichtung auf Dachhöhe, so kommt man auf das eigene Dach. *Test: dismantle_test; im Spiel angesehen.*
- [x] O31 Hüne: in Vollmondnächten führt einmal je Nacht ein großer, zäher Boss eine Horde an und hinterlässt seltene Beute (Granaten, Nachtsichtgerät oder Schalldämpfer). *Test: island_test; im Spiel angesehen.*
- [x] O32 Inventar: die Gegenstände stehen jetzt vor den Fertigkeiten – am Handy ohne Scrollen benutzbar. *Im Spiel angesehen.*
- [x] O33 Leistung: Flutlicht und Scheinwerfer hängen nur auf Survival-Karten in der Szene, nicht mehr im Team-Deathmatch. *Test: items_test.*
- [x] O34 Koop-Prüfung mit Wirt und Gast: Zapfsäule, Machete, Fensterwand, Treppe (beide sehen dieselbe Position), Hüne samt Beutesack – keine Fehler. *Lokaler PeerServer, zwei Browserseiten.*
- [x] O35 Eigener Nachlass nach dem Tod auf Karte und Kompass. Fehler behoben: Der Gast sah das Bett des Wirts als sein eigenes. *Test: items_test; Koop-Lauf.*
- [x] O36 Geworfene Granaten und Knaller fliegen sichtbar im Bogen und liegen bis zum Knall am Boden; Mitspieler sehen das auch. *Test: items_test; Koop-Lauf; im Spiel angesehen.*
- [x] O37 Koop: Horden (auch der Hüne) treffen einen zufälligen Spieler statt immer den Wirt, und alle bekommen die Meldung. *Test: island_test; Koop-Lauf.*
- [x] O38 Infizierte und Tiere entstehen um jeden Spieler (vorher nur um den Wirt); was weiter als 260 m von allen weg ist, verschwindet und zählt nicht mehr mit. *Test: island_test; Koop-Lauf.*
- [x] O39 Nachlass auch auf der kleinen Karte (rotes Kreuz, außerhalb am Rand) – am Handy gibt es keinen Kompass. *Im Spiel in Handygröße angesehen.*
- [x] O40 Durchschuss wie bei CS 1.6: starke Waffen treffen in Einsatz und Team-Deathmatch durch Wände bis 60 cm mit halbem Schaden. *Test: weapons_test; im Spiel nachgestellt.*
- [x] O41 Schnellwurf im Survival: Punkt-Taste, mittlere Maustaste oder WURF am Handy, mit Feld in der Schnellleiste. *Test: items_test; im Spiel in Handygröße angesehen.*
- [x] O42 Startmenü: erst Kartenwahl und „Spielen“, die Tastenliste darunter (am Handy ohne Tastatur). Fehler behoben: nicht gewählte Karten waren knallrot, die gewählte blass. *Im Spiel am PC und in Handygröße angesehen.*
- [x] O43 Mehrspieler-Fenster: nur die zum Modus passende Kartenwahl, Auswahlfelder im Stil des Spiels. *Im Spiel in Handygröße angesehen.*
- [x] O44 Kaufmenü: eigene Knöpfe im Spielstil, Gesperrtes lesbar (gestrichelt, grau). *Im Spiel in Handygröße angesehen.*
- [x] O45 Namensschilder: Gegner nur im Fadenkreuz mit freier Sicht (vorher durch Wände sichtbar), aus der Nähe verkleinert. *Test: net_test; in Einsatz-Runde angesehen.*
- [x] O46 Lauftempo nach Waffe in Einsatz und Team-Deathmatch: Messer schneller, Gewehre und MG langsamer (auch für Gäste und Bots). *Test: weapons_test; in einer Runde gemessen.*
- [x] O47 Todesanzeige in den Kampfmodi: Entfernung zum Schützen und wie viel Leben ihm blieb. *Test: net_test; in einer TDM-Runde angesehen.*
- [x] O48 Heile Holzbauten mit Metallteilen verstärken (Y oder im Inventar): zweieinhalbmal so haltbar, sichtbar grau; wird gespeichert und an Gäste übertragen. *Test: items_test; im Spiel angesehen.*
- [x] O49 Zweite Feldfrucht Kartoffel: als Beute in Häusern und Läden, geduckt (oder ohne Möhrensaat) ins Beet, am Feuer als Ofenkartoffel. *Test: items_test; Beet im Spiel angesehen.*
- [x] O50 Motorboote auf der Insel: am Steg und rundum an den Küsten; fahren nur in tiefem Wasser, mit Mitfahrer, Ladung und Tank wie andere Fahrzeuge. *Test: island_test; im Spiel am Steg eingestiegen, gefahren und ausgestiegen.*
- [x] O51 Motorgeräusch: Tonhöhe folgt dem Tempo, Boote brummen tiefer, fremde besetzte Fahrzeuge werden mit der Entfernung leiser. *Im Browser geprüft (Lautstärke und Tonhöhe); gehört auf echtem Gerät noch nicht.* Dazu Boot mit Wirt und Gast in zwei Browsern gefahren.
- [x] O52 Am Steuer keine Fäuste oder Nahkampfwaffen mehr im Bild (Schusswaffen bleiben). *Test: island_test; im Spiel angesehen.* Fehler behoben: Wer aus dem Wasser ins Boot stieg, galt weiter als schwimmend und konnte nicht schießen.
- [x] O53 Einsatz wie CS: am Rundenende wird der Rundenbeste des Siegerteams mit Abschüssen genannt; lange Meldungen bleiben länger stehen. *Test: rounds_test; Meldung im Spiel angesehen.*
- [ ] O54 Leuchtsignal wie in Unturned: an der Werkbank oder aus Militärbeute; lockt drei Wellen an, danach liegt Beute da. Gäste sehen den Lichtstrahl. *Test: items_test; voller Testlauf und Ansicht im Spiel offen.*
