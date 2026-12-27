# HTML Shooter

Ein kompletter 3D-Egoshooter (Three.js), der **komplett offline** per Doppelklick auf `index.html` läuft – kein Server, kein Internet nötig.

## Spielen

`index.html` doppelklicken → **Spielfeld wählen** (einzelne Karte oder Open World) → **SPIELEN**. Der Einzelspielermodus behält den Kampf gegen Roboter; Open World verbindet Stadt, Downtown, Dschungel und Alpen zu einem größeren Gebiet.

### Spielfelder
| Map | Beschreibung |
|---|---|
| 🏘️ **Stadt** | Die klassische Karte: Wohnblocks, Ladenzeilen, Stadtpark mit **Brunnen/Spielplatz**, Marktzeile, Schrebergärten, Industriegebiet mit Container-Yard + Wasserturm, Ampeln/Bushaltestelle/Telefonzelle |
| 🏙️ **Downtown** | Wolkenkratzer-Bezirk – jeder Turm hat ein **begehbbares Treppenhaus**, abwechselnd Glas- und Steinfassaden, auf hohen Dächern Klimaanlagen/Wassertanks, auf dem höchsten Turm ein **Hubschrauberlandeplatz (per Dachzugang erreichbar)**, Plaza mit Brunnen, Baustelle mit Kran |
| 🌴 **Dschungel (Vietnam)** | Dichter Urwald im Nebel: Hütten + **Stelzenhütten** (begehbar), Dorf-Lagerfeuer, **bewässerte Reisfelder**, Teich mit Palmen, Bambus, Tempelruine, **zwei Wachtürme** |
| ⛰️ **Alpen** | Hochgebirge mit Chalet-Dorf, **Kapelle + Dorfbrunnen**, Passstraße mit Lawinenbarrieren, Alm mit Heuschobern, **Bergbahn-Seilbahn**, Frostsee, Felsgruppen – verschneite Gipfel ab ~11 m |
| 🏝️ **Insel Kieselholm** | Fest entworfene Survival-Insel (3200 × 3200 m) mit Innenstadt, Dschungel, Berg, Küste, 33 benannten Orten, rund 60 Fundorten abseits der Wege und Geländekarte |
| 🗺️ **Open World** | Generiertes Gebiet von 800 × 800 m mit Ozeanrand, vier Landschaftsstilen, Fahrzeugen und Survival |
| 🌾 **Grenzland** | Seed-basierte 1.200 × 1.200-m-Wildnis mit vier Farm-/Hafenposten, Lootzonen und Fahrzeugen |
| **TDM-Arenen** | Eigene taktische Karten für Stadt, Downtown, Dschungel und Alpen; zwei Teams mit fortlaufenden Respawns und Team-Killwertung |

Alle vier Karten haben zusätzliche, begehbare Deckungsriegel und versetzte Durchgänge. Sie unterbrechen direkte Sicht- und Schusslinien, ohne Gebäudezugänge zu verschließen; die Dschungelkarte ergänzt damit ihre natürliche Vegetation, die Stadt- und Bergkarten erhalten verwinkeltere Gefechtswege.

| Taste | Aktion |
|---|---|
| W A S D | Bewegen |
| Maus | Umsehen |
| Klick / halten | Schießen (Halbschockler: ein Klick = ein Schuss) |
| R | Nachladen |
| Waffe (Einsatz/TDM) | Lauftempo wie bei CS: Messer am schnellsten, schwere Waffen langsamer |
| Y | Reparieren; heile Holzbauten mit 3 Metallteilen verstärken |
| . / mittlere Maustaste | Granate oder Knaller werfen (Survival) |
| H (am Steuer) | Hupen |
| Shift | Sprinten |
| Leertaste | Springen |
| E | Fahrzeug übernehmen/verlassen (Open World) |
| F / G / T | Ressourcen sammeln / Nahrung essen / Wasser trinken (Open World) |
| C / H / V / B | Feldverband / Kräuterumschlag / Filterflasche / Schutzwand (Open World) |
| J | Kräuterauftrag am Waldlager annehmen/abgeben |
| Enter / Umschalt+Enter / , | Chat an alle / ans Team / Funkbefehle (Mehrspieler) |
| M | Große Karte (Basis, Fahrzeuge, Händler, Abwurf, Mitspieler, Wegpunkt) |
| N / L / K | Lagerkiste / Tor bauen / Tor öffnen-schließen (Werkbank: Inventar) |
| O / P / U / Y | Nahes Kisten- oder Fahrzeuglager ein-/ausräumen / tanken / reparieren |
| 1–8, Mausrad, Q | Waffe wechseln |
| Rechtsklick halten | Zielen (Zielfernrohr bei Scharfschütze und Präzisionsgewehr, Rotpunktvisier im Survival) |
| Esc | Pause |

## Team-Deathmatch gegen Bots

Startmenü → „Team-Deathmatch gegen Bots“ (Karte, Teamgröße, Bot-Stärke wie beim Einsatz): alle Waffen geladen, Wiedereinstieg nach 3 s, erstes Team mit 30 Abschüssen gewinnt. Beim Hosten eine der beiden „mit Bots“-Karten als TDM-Arena wählen; im Warteraum lässt sich das Auffüllen einstellen.

## Einsatz (Runden-Teammodus)

Zwei Teams, kein Wiedereinstieg in der laufenden Runde. Rundenkarten: **Alte Gerberei**, **Frachthof** und **Steinbruch**. **Angreifer** tragen einen Sprengsatz zu Zielort A oder B (E halten zum Legen, 40 s bis zur Zündung), **Verteidiger** halten sie auf oder entschärfen (E halten, 8 s, mit Set 4 s). Geld gibt es für Start, Abschüsse, Legen/Entschärfen und Rundenende (Niederlagenserie erhöht den Trostbonus). **B** öffnet in der Kaufzeit am Startpunkt das Kaufmenü (Waffen, Weste, Helm, Granaten, Set; Ziffern 1–0 sowie Q, E, R kaufen direkt). **G** wirft die nächste Granate, **6/7/8** Spreng-, Blend-, Rauchgranate. Waffen und Sprengsatz bleiben beim Tod liegen; **V** legt die Waffe ab (für Mitspieler). Der gelegte Sprengsatz piept immer schneller. Seitenwechsel zur Halbzeit; gewonnen hat, wer zuerst 4, 8 oder 13 Runden holt.

- **Team-Arenen** (Stadt, Downtown, Dschungel, Alpen): eigene Entwürfe mit drei Wegen; Team-Deathmatch, auch gegen Bots.
- **Allein:** Startmenü → „Einsatz gegen Bots“ (2–5 je Team, drei Bot-Stärken) – ganz ohne Netz.
- **Mit Freunden:** Multiplayer → Spielmodus „Einsatz“; Bots füllen die Teams auf (max. 4 Menschen).
- Karten: **Alte Gerberei** (drei Wege zwischen Mauern) und **Frachthof** (Containerhafen) und **Steinbruch** (um einen Felsstock), wählbar neben „Einsatz gegen Bots“ und vor dem Hosten.
- **Durchschuss:** Gewehr, Scharfschützen- und Präzisionsgewehr, MG und Revolver treffen durch dünne Wände und Deckung (bis 60 cm) mit halbem Schaden – auch im Team-Deathmatch.
- Bots kaufen und werfen auch Granaten.
- Tot? Klick, Leertaste oder Feuer-Taste wechselt zum nächsten lebenden Mitspieler.

## Survival (Insel, Open World und Grenzland)

Du beginnst mit bloßen Fäusten. Waffen, Munition und Ausrüstung liegen in Gebäuden (Wohnhaus, Laden, Praxis, Werkstatt, Polizei, Militär) oder entstehen beim Craften. **I** öffnet Inventar, Crafting, Hausbau und Fertigkeiten; **F** sammelt, öffnet Türen und bestellt Beete; **Z** setzt das letzte Bauteil erneut.

- **Rohstoffe:** Bäume geben Holz (mit Axt doppelt), Felsen mit Spitzhacke Stein und Metall; beides wächst nach.
- **Bauen im 4-m-Raster:** Fundament, Wand, Fensterwand (zum Hinausschießen), Türrahmen, Tür (nur der Besitzer öffnet sie), Dach, Treppe (aufs eigene Dach), Bett (Neustartpunkt), Lagerfeuer, Beet. Eigene Bauteile reißt du im Inventar (**I**) wieder ab und bekommst die Hälfte des Materials zurück; der Inhalt abgerissener oder zerstörter Bauten bleibt als Beutesack liegen.
- **Gefahren:** Infizierte (normal, schnell, Koloss, **Sporenschleuderer** mit Wurfkapseln, **Knollenträger**, deren Knollen nach dem Tod kurz zischen und dann platzen – wegrennen; Wände schützen) hören Schüsse, nachts kommen Horden; geduckt wirst du später bemerkt. Blutung (Verband), Beinbruch (Schiene), Infektion (Antibiotika).
- **Nacht:** Taste **0** (Touch: LICHT) schaltet die Taschenlampe.
- **Sperrgebiet:** Um den abgelegensten Militärposten liegt eine verseuchte Zone (Warnpfosten, grüner Kreis auf den Karten) mit der besten Beute. Ohne **Atemschutzmaske** und **Filterpatrone** verlierst du dort Leben; ein Filter hält 60 Sekunden. Beides lässt sich herstellen, Filter verkauft auch der Händler.
- **Waldlager:** Am Start stehen Zelte, Sitzstämme und ein Holzstapel; Regionsschilder, Straßenpfosten und Uferbewuchs helfen bei der Orientierung.
- **Versorgungsabwurf:** Alle paar Minuten landet eine Kiste mit seltener Ausrüstung (gelber Rauch, gelbes Quadrat auf der Karte).
- **Fahrzeuge:** Nachts leuchten Scheinwerfer; am Steuer hupt **H** (Touch: HUPE) – laut genug, um Infizierte anzulocken. Geländewagen, Laster (16 Stapel Fracht, langsam) und Flitzer (schnell, leicht). Mit **E** an einem besetzten Fahrzeug steigst du als Mitfahrer ein, kannst dich umsehen und schießen.
- **Basis verteidigen:** Infizierte schlagen ein, was ihnen den Weg versperrt. **Stachelfallen** verletzen sie (und nutzen sich ab), **Regensammler** liefern Wasser (F), **Y** (oder Inventar → Reparieren) bessert mit Holz aus.
- **Umladen:** Steht eine Kiste oder ein Fahrzeug in der Nähe, wählst du im Inventar die Menge (1, Stapel, Alle) und lädst gezielt ein oder aus.
- **Bogen & Angeln:** Der Bogen ist fast lautlos und lockt kaum Infizierte an. Mit der Angel am Wasser **F** zum Auswerfen, nach einigen Sekunden nochmal **F**; Fisch am Feuer braten.
- **Erste Schritte:** Die Anzeige nennt das nächste Ziel, bis du eingerichtet bist. Pause → **Welt neu beginnen** verwirft den gespeicherten Stand.
- **Handel:** Im Waldlager (und im Grenzland zusätzlich an beiden Häfen) kauft ein Händler Rohstoffe, Felle und Essen gegen Marken und verkauft Proviant, Medizin, Munition und Treibstoff (**I** am Stand).
- **Waffenaufsätze:** Rotpunktvisier (weniger Streuung), Schalldämpfer (leise, ohne Mündungsfeuer, etwas weniger Schaden) und Großmagazin findest du bei Militär und Polizei, kaufst sie beim Händler oder baust sie an der Werkbank. Montiert wird im Inventar (**I**); ein Teil sitzt immer nur an einer Waffe. Montierte Teile sieht man an der eigenen Waffe; mit Visier zielst du per Rechtsklick (Touch: **ZOOM**) über den Rotpunkt.
- **Auftragskette:** Im Waldlager oder beim Händler steht im Inventar oben rechts der nächste Schritt (★). Fünf Schritte führen von der Ausrüstung bis ins Zentrum des Sperrgebiets.
- **Basistechnik:** Ein Stromerzeuger (**F** füllt Treibstoff nach) speist im Umkreis Flutlichter und Selbstschussanlagen. Nachts leuchtet es den Hof aus; im Umkreis von 40 m erscheinen keine neuen Infizierten und formieren sich keine Horden (von weiter weg laufen sie trotzdem heran); die Anlage schießt nur mit geladener Sturmgewehrmunition (**F**) und lockt mit ihrem Lärm auch an.
- **Aufträge:** Im Lager oder am Händler nacheinander Ware abliefern (**J** oder **I**), Lohn in Marken.
- **Zustand:** Waffen, Werkzeug und Schutzkleidung aus der Welt sind gebraucht (30–100 %), nutzen sich ab und lassen sich im Inventar reparieren. Unter 50 % lässt der Schaden nach.
- **Haltung und Lärm:** **X** halten zum Ducken, zweimal tippen zum Hinlegen (fast unsichtbar). Sprinten, Schüsse und fahrende Fahrzeuge locken Infizierte an; ein **Böller** (herstellen, im Inventar werfen) lenkt sie ab. Man hört sie stöhnen.
- **Tanken:** Verbrauchte Kanister bleiben leer zurück; an den Zapfsäulen am **Rasthof Mitte** füllt **F** sie wieder.
- **Leuchtsignal:** Von der Werkbank oder aus Militärbeute. Im Inventar zünden: drei Wellen Infizierte kommen, wer sie übersteht (im Umkreis von 80 m bleibt), findet dort Beute.
- **Handgranate:** Aus Militärbeute oder von der Werkbank; werfen mit der **Punkt-Taste** oder der mittleren Maustaste (Touch: **WURF**), auch im Inventar. Nach 2 Sekunden trifft die Explosion alles in 7 m – auch dich. Wände und Hügel schützen.
- **Nachtsichtgerät:** Seltene Militärbeute für den Kopfplatz; die Lampen-Taste (**0** / **LICHT**) schaltet dann die grüne Nachtsicht.
- **Nachlass:** Beim Tod bleibt dein Gepäck als Beutesack liegen; Karte und Kompass (☠) führen dich zurück, bis du ihn leerst oder er nach 30 Minuten verfällt.
- **Koop:** Infizierte, Tiere und Horden gibt es rund um jeden Mitspieler, nicht nur beim Wirt.
- **Nahkampf:** Messer, **Machete** (Werkstattbeute oder Werkbank; schnell und kräftig), Axt und Spitzhacke.
- **Wasser:** An Fluss, Teich und Meer schöpft **F** trübes Wasser (mit Angel: geduckt). Roh macht es krank, am Lagerfeuer abgekocht ist es sauber. Regen füllt die Regensammler viermal so schnell.
- **Fernglas:** Mit Fernglas im Gepäck (Militär, Polizei, Händler oder Werkbank) zoomt die rechte Maustaste bzw. **ZOOM** weit heran, sofern die Waffe kein eigenes Visier hat.
- **Vollmond:** Jede vierte Nacht (ein Welttag dauert 4 Minuten) schimmert rot: mehr Infizierte, Horden viel häufiger, doppelte Erfahrung je Abschuss. Einmal je Nacht führt ein **Hüne** eine Horde an; er hinterlässt seltene Beute.
- **Erholung:** Satt und getrunken heilt man langsam, am Lagerfeuer oder im eigenen Bett dreimal so schnell.
- **Anzeige:** Schnellleiste mit Waffen und Verbrauchsgütern, Kompass mit Lager, Bett und Kartenmarken (auch die der Mitspieler), „Tag n“ für die Überlebenszeit.
- **Aussehen:** Infizierte tragen verschiedene Kleidung mit passender Beute; bei Mitspielern sieht man, was sie angelegt haben. Abgeholzte Bäume kippen um und hinterlassen einen Stumpf.
- **Versorgung:** Rehe und Wildschweine liefern Fleisch und Fell, gebraten wird am Lagerfeuer; Saatgut ergibt Möhren.
- **Tod:** Alles bleibt als Beutesack liegen; Erfahrung und Fertigkeiten bleiben.

## Features

- **Welt (400×400 m) als echte Stadt:** Straßengrid mit Hauptallee, Nebenstraße und drei Nord-Süd-Achsen; Wohnblocks mit Einfamilienhäusern und **zweistöckigen Häusern**, Ladenzeilen mit Schaufenstern/Markise/Regalen, Stadtpark, Schrebergärten am Stadtrand, Industriegebiet mit Lagerhallen und Container-Yard im Osten, ländlicher Süden mit Bauernhof und Scheune, Waldgebiete und Felsen im Umland. Dazu Laternen, parkende Autos und Roller, Kisten/Fässer in den Gassen – alles auf der Minimap sichtbar.
- **Insel Kieselholm (3200×3200 m):** Eine eigene Insel nach den Prinzipien klassischer Survival-Inselkarten: unregelmäßige Küste mit Stränden, ringsum Meer (in Survival kann man schwimmen: etwa 40 Sekunden Kraft, mit Ausdauer länger, danach ertrinkt man; schießen geht dabei nicht), Berg mit Serpentine und Funkstation und ein Straßennetz. **Kieselstadt** ist die Innenstadt mit Straßenblöcken, begehbaren Hochhäusern, Wolkenkratzern, Läden, Wache, Marktplatz und Park. Im Westen liegt ein **Dschungel** mit Urwaldriesen, Bambus, Stelzendorf und Tempelruine. Dazu Städtchen, Weiler, Höfe, Sägewerke, Steinbrüche, Häfen, Klinik, Güterlager, Flugfeld, Sperrbasis (Sperrgebiet, beste Beute), zwei sichere Lager mit Händler und rund 60 unbenannte Fundorte (Hütten, Ruinen, Nachtlager, Wracks) abseits der Straßen. Jedes Gebäude hat die Beute seiner Art. Große Karte (**M**) und Minikarte zeigen Gelände und Ortsnamen. Die Insel wird **stückweise nachgeladen**: Gelände, Gebäude, Bäume, Felsen und Gras entstehen in Kacheln rund um die Spieler und werden in der Ferne wieder freigegeben. Beute und Hindernisse gelten immer für die ganze Karte. Beim ersten Laden steht das Bild kurz still; die Geländekarte füllt sich in den ersten Sekunden. Zu sehen ist bis 400 m weit. Küste, Orte und Straßen sind fest, der Seed bestimmt Bewuchs und Beute. Bauten von der früheren, kleineren Insel ziehen mit ihrem Ort um. Im Koop wählt der Host die Welt (Insel, Open World, Grenzland).
- **Open World (800×800 m):** Vier durch Straßen verbundene Regionen übernehmen die vorhandenen Stadt-, Downtown-, Dschungel- und Alpenlayouts mit ihren jeweils passenden Gebäuden, Pflanzen, Wasserflächen und Geländeprofilen. Fahrzeug-Spawns sind über die Welt verteilt; der Spieler kann einsteigen, fahren und aussteigen. An den Regionsgrenzen gehen die Themen ineinander über: Das Gelände läuft weich aus, Bodenfarben und Bewuchs der Nachbarregion mischen sich, und die Skyline steigt erst zur Innenstadt hin an. Bauten aus älteren Spielständen werden beim Laden auf das neue Gelände gesetzt.
- **Grenzland (1200×1200 m):** Größere seed-basierte Karte mit zusätzlichen äußeren Wildnisgebieten, vier Farm- und Hafenposten, eigenen Lootquellen und Fahrzeugspawns. Der Seed wird browserlokal gemerkt, damit dieselbe Karte erneut geladen werden kann.
- **Survival (Open World/Grenzland):** Hunger, Durst und Ausdauer erscheinen im HUD. Sprinten verbraucht Ausdauer; sie regeneriert beim Gehen oder Rasten. Hunger und Durst sinken allmählich, verursachen bei Erschöpfung Schaden und verlangsamen die Bewegung. Loot hat lesbare Quellen: Versorgungshöfe/Lagerdepots liefern eher Metall, Stoff, Proviant und Treibstoff; Waldsäume/Gebirgspfade eher Holz, Beeren und Heilkräuter. Beute respawnt nach rund einer Minute. Das Inventar fasst zu Beginn 12 Stapel und 30 kg (Rucksäcke erweitern das); Gegenstände zeigen Quelle, Typ und Menge. G isst Beeren oder Dosenproviant; T trinkt Wasser. C stellt aus 2 Stoff einen Feldverband, H aus Stoff+2 Kräutern einen stärkeren Kräuterumschlag und V aus Stoff+Holz eine Filterflasche her. B baut mit 4 Holz+2 Metallteilen eine zerstörbare Schutzwand; N/L errichten Lagerkiste oder Tor, die Werkbank entsteht über das Inventar (I). K schaltet ein Tor, O/P transferieren Stapel zwischen Inventar und naher Lagerkiste oder Fahrzeug.
- **Infizierte:** In der Open World kommen neben den erhaltenen Robotern auch eigenständige, bewaffnungslose Nahkampf-Infizierte vor. Andere Karten und vorhandene Spielmodi behalten ihre bisherigen Robotergegner.
- **Tages-/Nachtbedrohung:** Open World und Grenzland durchlaufen einen 4-Minuten-Tag. In der Nacht steigt die maximale Gegnerzahl und der Anteil der Infizierten; das HUD zeigt Tagesphase und Bedrohungsstufe. Das Waldlager am Spawn schützt vor Infizierten und bietet einen einfachen Kräuter-Sammelauftrag mit Proviantbelohnung.
- **Prozedurale Küste:** Sandstrände und Ozean bilden einen sichtbaren, endlichen Kartenrand. Zwei Leuchttürme, Wasserläufe mit begehbaren Brücken und zusätzliche, landschaftsgerecht verteilte Bäume/Felsen ergänzen die Welt. Multiplayer-Gäste erhalten den Welt-Seed des Hosts, sodass sie dieselbe Karte generieren.
- **Fahrzeuge:** Fahrbare Autos mit Kollisionen, Schadenspunkten und zerstörbarem Zustand. Treibstoff wird verbraucht; Kanister füllen den Tank nach, Holz+Metallteile reparieren, und ein 8-Stapel-Lager nimmt Ressourcen auf. Roboter und andere Spieler können überfahren werden; auch Mitspieler bleiben verwundbar.
- **Lokale Survival-Persistenz:** Browser-speichert je Map-Seed Inventare/Bedürfnisse, Questfortschritt, Fahrzeugtank/-lager/-schäden, Loot-Respawn, Tageszeit und gebaute/zerstörte Schutzwände. Im P2P-Spiel bleibt der Host Quelle des Multiplayer-Zustands; die Speicherung liegt nur im Browser des Hosts, nicht auf einem dauerhaften Gameserver. Hostet er dieselbe Karte erneut, ist die Welt wieder da, und jeder Gast bekommt sein Inventar, seinen Fortschritt und seine Bauten zurück (Zuordnung über eine zufällige Kennung im Browser des Gasts).
- **Zweistöckige Häuser (begehbares Obergeschoss):** Treppe aus Stufen (Ankle-Skip + `supportHeight()`), Deckenöffnung mit Geländer, OG-Innenwände mit Türdurchgang, **Balkon mit Brüstung** und Balkontür. Die Außenwände schließen bündig durch die Geschossdecke, sodass am Stockwerksübergang keine horizontale Sichtlücke bleibt.
- **Keine Schüsse durch Wände/Decken:** Alle strukturellen Flächen (Wände, Decken, Böden, Treppen, Balkone, Dächer, Zäune) sind `shootTargets` + Sichtblocker und werden beidseitig geprüft; nur echte Öffnungen (Türen, Fenster, Balkontür, Tor) lassen Kugeln und Sichtlinien durch. Spielerschüsse, Bot-Hitscan und Bot-Sichtprüfung teilen dieselben Blocker. Regressionstests prüfen Treffer von innen und außen, Geschossdecken, Dach und offene Türen.
- **Volles Höhenprofil (Berge & Täler):** Deterministisches Value-Noise-Terrain (fBm + Ridge-Noise) mit bis zu ~20 m Bergen am Weltrand – eine natürliche Grenze um das bespielbare Tal. Spieler, Gegner, Props und Pickups folgen der Höhe (`heightAt()`).
  - **Hang-Physik:** Steigungen über ~39° blockieren bergaufwärts (man gleitet entlang der Höhenlinie); Gegner haben Unstuck-Logik.
  - **Sichtlinien & Kugeln:** Hügel/Berge blockieren Sichtlinien (Raymarching) und Kugeln (analytische Geländetastung mit Bisektion – kein teurer Mesh-Raycast).
  - **Straßen** folgen als Riemchen-Mesh dem Gelände; **Gebäude stehen auf Terrassenfundamenten** (Sockel + geebnete Zonen mit sanftem Blend); Stadt-/Industrieareale sind flache Becken im Gebirge.
  - **Gelände-Textur:** Vertex-Farben mischen Gras → trockenes Erdreich → Fels je nach Höhe und Steilheit.
- **8 Schusswaffen** mit eigenen Modellen und Stats: Pistole (unendliche Reserve), Revolver, SMG, Sturmgewehr, Leichtes MG, Schrotflinte (8 Pellets), Präzisionsgewehr (halbautomatisch, Zielfernrohr) und Scharfschütze (Kopfschuss ×2 Schaden, Zielfernrohr). Waffen/Munition/Health als Pickups in der Welt (respawnen nach ~35 s).
- **First-Person-Viewmodel wie bei regulären Ego-Shootern:** Jede Waffe ist ein detailliertes 3D-Modell (Empfänger, Lauf mit Mündungsvorrichtung, Schiene, Kimme/Korn, Magazin, Kolben; Sniper mit Zielfernrohr inkl. Glaslinse, Schrotflinte mit Pumppumpe), unten rechts auf dem Bildschirm, gehalten von denselben kantigen **Händen und Armen**, die auch die anderen Figuren haben. Dazu: Mündungsfeuer (Sternform + Licht) exakt an der Mündung, Rückstoß, Laufwackeln beim Gehen, Sprint-Pose, Nachlade-Animation (Waffe kippt), dezentes Idle-Atmen; beim Zielfernrohr-Zoom verschwindet das Viewmodel hinter dem Scope-Overlay.
- **Plausible Innenräume:** Möbel-Helfer in `world.js` (Tisch mit 4 Beinen, Stühle mit Lehne, Bett mit Gestell auf dem Boden + Kopfteil + Kissen, Regale mit Seiten/Rückwand, Sofa, Theken) – **alles geerdet**, nichts schwebt; Möbel stehen nie in Tür-/Fensterdurchgängen. Regressionstest prüft, dass jedes Möbelstück seine Unterkante auf Bodenniveau (EG oder OG) hat.
- **4 Gegnertypen:** Späher (schnell), Söldner (präzise), Schwerer (Panzer) und ein bewaffnungsloser Nahkampf-Infizierter. In der Open World mischen sich Infizierte und Roboter; vorhandene Gegner auf den anderen Karten bleiben erhalten.
- **Game Feel:** Treffermarker (Kopfschuss/Abschuss farbcodiert), Screen-Shake, Bullet-Tracer, Einschlag-Decals, Schadensrichtungs-Anzeige, Kill-Feed, FOV-Kick beim Sprinten, Lande-Dip, Kamera-Roll beim Seitenbewegen.
- **HUD:** Leben, Munition (Magazin/Reserve), Waffenname, Punkte/Abschüsse/Zeit, Minimap mit Gegnern & Pickups.
- **Einstellungen** (Maus-Sensitivität, FOV, Lautstärke) und **Highscore**, beides in `localStorage` persistiert.
- **Audio:** komplett synthetisch per WebAudio (waffenspezifische Schüsse, Schritte, Wind-Ambient, Stereo-Panorama für Gegnerschüsse).
- **Multiplayer (P2P, optional, bis zu 4 Spieler):** Im Startmenü „Multiplayer (P2P)“ – zwei Verbindungswege:
  - **4-stelliger Code:** Host erstellt einen Code, Gast gibt ihn ein; den Verbindungsaufbau vermittelt PeerJS, bei strengem NAT läuft das Spiel über einen TURN-Relay. Weg (Automatisch / nur direkt / immer Relay) und ein eigener TURN-Zugang sind im Menü einstellbar.
  - **Direktverbindung ohne Broker:** Reines WebRTC per Copy-&-Paste – Host erzeugt einen Verbindungscode, Gast antwortet mit einem Antwort-Code; danach keine dritten Dienste mehr.
  In beiden Fällen laufen die Spieldaten **direkt zwischen den Browsern** (WebRTC DataChannel); bei bis zu drei Gästen vermittelt der Host Spieler-, Fahrzeug- und Botzustände. Der Host bestimmt Karte, Modus und Welt-Seed; Gäste übernehmen alles automatisch. **Open-World-Koop + PvP** kombiniert host-simulierte Gegner mit Spieler-gegen-Spieler-Kämpfen und Fahrzeugen. Beute respawnt hostgesteuert; Ressourcen, Inventargrenzen, Ausdauer, Bedürfnisse, Basisbauteile, Queststatus und Fahrzeuge werden vom Host verwaltet und synchronisiert. **Team-Deathmatch** behält taktische Arenen, Teams, fortlaufende Respawns und Team-Killwertung. Mitspieler erscheinen als animierte Avatare; Schüsse werden hostautoritativ per Hitscan geprüft. Abschüsse landen im Kill-Feed, **Tab** zeigt die Rangliste; Tod → Respawn nach 3 s. Es gibt keinen dedizierten Server; Erreichbarkeit hängt von Browser-P2P, NAT und dem gewählten Signalisierungsweg ab. Der Singleplayer bleibt vollständig offline.

### Multiplayer-Protokoll und Browser-Test

Das Datenprotokoll ist Version **46** (Welt-/Regelversion **1**). Gäste senden sequenzierte Eingaben mit **60 Hz**; der Host simuliert ihre Bewegung mit 60 Hz und sendet Positionen mit 60 Hz über einen eigenen ungeordneten Kanal, Rangliste und Fahrzeuge mit 10 Hz zuverlässig. Gäste gleichen bestätigte Eingaben ab und korrigieren ihre Vorhersage. Schüsse prüft der Host gegen die Position, die der Schütze gesehen hat (Lag-Kompensation bis 250 ms). Treffer, Survival-Loot, Überleben, Bauen und Fahrzeugzustand werden vom Host entschieden. Ein neuer Beitritt oder Rejoin synchronisiert Version, Karte, Seed, Spieler, Rangliste, Survival-Zustand, Fahrzeuge und gegebenenfalls Koop-Gegner. Inkompatible Protokoll-/Weltversionen werden gemeldet; ein ungültiger vollständiger Snapshot wird nicht angewendet.

Der Heartbeat läuft alle 2 Sekunden. Nach 15 Sekunden ohne Nachricht trennt der Host einen Gast; dessen Spielstand bleibt 30 Sekunden für einen Rejoin erhalten. Im Code-Raum kann der Gast über **Erneut verbinden** neu beitreten. Bei Copy-&-Paste-Verbindungen muss nach einem Abbruch ein neuer Verbindungscode ausgetauscht werden. Das ist hostautoritatives P2P, kein unabhängiger Server: Der Host-Browser ist die Instanz, der die Gäste vertrauen, und ist zugleich ein einzelner Fehlerpunkt. Lokale Persistenz ist nicht zwischen Hosts/Geräten geteilt.

Standardmäßig werden öffentliche Google-STUN-Server verwendet. Eine eigene TURN-Konfiguration kann vor dem Laden der Spielskripte eingebunden werden:

```html
<script>
window.HTMLShooterIceServers = [{
  urls: ["turn:turn.example.net:3478?transport=udp", "turn:turn.example.net:3478?transport=tcp"],
  username: "<kurzlebiger-benutzername>",
  credential: "<kurzlebige-kennung>"
}];
</script>
```

`turn.example.net` und die Zugangsdaten sind Platzhalter; das Projekt stellt keinen TURN-Dienst bereit. TURN muss selbst gehostet oder bei einem Anbieter eingerichtet werden. Da eine statische Browser-App ihre Konfiguration offenlegt, keine dauerhaften TURN-Geheimnisse einchecken; kurzlebige Zugangsdaten verwenden. TURN dient als Relay, wenn direkte ICE-Verbindungen scheitern, und ersetzt weder den Signalisierungsweg noch einen dedizierten Spielserver.

Für einen echten Mehrgeräte-Test die statische App über HTTPS bereitstellen und auf zwei bis vier separaten PCs/Browsertabs öffnen. Den Raumcode- oder Copy-&-Paste-Verbindungsweg verwenden, die vom Host gewählte Karte und denselben Seed prüfen, dann Bewegung, Treffer, Loot-Aufnahme, Bauen und Fahrzeugzustand zwischen den Clients vergleichen. Während eines Tests einen Client kurz trennen und innerhalb von 30 Sekunden erneut verbinden; zusätzlich mit vier Spielern testen, dass ein fünfter abgewiesen wird. Diese manuelle Prüfung ist nötig: Headless-Tests simulieren DataChannels und können keine reale WebRTC-/NAT-/TURN-Erreichbarkeit nachweisen.

### Rundenablauf, Touch und Treffer-Anzeige
- **Deathmatch / Team-Deathmatch:** Nach dem Verbinden landen alle im Warteraum; der Host wählt Fraglimit und Zeit und startet. Countdown, Endbildschirm mit Tabelle, „Nochmal“ oder zurück in den Warteraum. Koop (Open World) läuft ohne Runden.
- **Touch (Handy/Tablet, quer):** Joystick links, Wischen zum Umsehen, Tasten für Feuer, Sprung, Nachladen, Waffe, Zoom und Ein-/Aussteigen. Für Survival gibt es die Tasten TASCHE und NEHMEN, für Einsatz KAUF, WURF und AKTION. `?touch=1` / `?touch=0` erzwingt bzw. deaktiviert.
- **Treffer-Rückmeldung:** Schadenszahlen, Funken/Blut und Todesinfo mit Schütze und Waffe.

### Waffen, Bewegung, Klang, Geräte
- **Waffen:** Rückstoß mit festem Muster, mehr Streuung beim Laufen/Springen (Fadenkreuz öffnet sich), Hülsen, Nachladeanimation.
- **Bewegung:** `X` halten zum Ducken (leise, ruhiger, kleineres Ziel), in Survival zweimal tippen zum Hinlegen; Stufen ohne Kamerasprung.
- **Klang:** Schüsse und Schritte räumlich, Hall in Gebäuden, Regler für Effekte und Umgebung.
- **Einstellungen:** Grafikstufe, FPS-Anzeige, Wetter und Tageszeit (nur Optik, je Gerät; in Survival laufen Tageszeit und Wetter von selbst: Regenschauer füllen den Regensammler schneller), Touch an/aus, Tastengröße, Linkshänder, Vibration, Vollbild.
- **Karte:** Legende, Straßennamen, Mitspieler im Team.
- **Gegner:** suchen nach Treffern Deckung, rücken von verschiedenen Seiten vor, feuern mit steigender Abschusszahl schneller.
- **Als App:** Über HTTPS oder `localhost` installierbar (PWA), offline spielbar; der Bildschirm bleibt beim Spielen an.

## Projektstruktur

```
index.html          – UI, Styles, Einstieg
vendor/three.min.js – Three.js r128 (lokal, offline)
js/core.js          – Game-Kontext + Hilfsfunktionen
js/audio.js         – WebAudio-Sounds
js/effects.js       – Partikel, Tracer, Decals, Screen-Shake
js/island.js        – Inselkarte: Küste, Höhenraster, Orte, Straßen, Kartenbild
js/world.js         – Map-System, Open World/TDM-Arenen, Gelände, Gebäude, Props, Kollision
js/chat.js         – Chat und Funkbefehle
js/map.js          – große Karte mit Wegpunkt
js/weapons.js       – Waffen, Viewmodelle, Pickups
js/enemies.js       – Gegnermodelle + KI
js/vehicles.js      – Open-World-Fahrzeuge und Fahrzeugschaden
js/player.js        – Bewegung, Schaden
js/items.js         – Gegenstände, Ausrüstungsplätze, Rezepte
js/survival.js      – Bedürfnisse, Beute, Bauen, Speichern, Netzstand
js/inventory.js     – Inventar, Crafting, Beutesäcke, Rohstoffabbau, Inventar-Bildschirm
js/survival_world.js – Gebäudebeute, Zustände, Tod, Horden
js/survival_life.js – Wild, Beete, Fertigkeiten
js/rounds.js        – Rundenmodus: Ökonomie, Bots, Granaten, Sprengsatz
js/ui.js            – HUD, Menüs, Einstellungen
js/match.js         – Warteraum, Runden, Endbildschirm
js/touch.js         – Touch-Steuerung
js/device.js        – Grafikstufe, Wetter, Vibration, Wake-Lock, PWA
sw.js, manifest.webmanifest, icons/ – Installation und Offline-Betrieb
js/net.js           – Multiplayer P2P, autoritative Simulation und Protokollversionierung
js/main.js          – Setup, Eingaben, Hauptschleife
tests/smoke_test.js – Headless-Test (node tests/smoke_test.js)
tests/door_test.js    – Begehbarkeit + Treppe/Balkon (node tests/door_test.js)
tests/tower_test.js   – Begehbarkeit der Downtown-Türme (node tests/tower_test.js)
tests/net_test.js     – Multiplayer-Sync, Respawn und Spielerlimit (node tests/net_test.js)
```

## Test

```
node tests/smoke_test.js   # Gameplay-Smoke-Test (endet mit SMOKE_OK)
node tests/door_test.js    # Prüft, dass alle Gebäude begehbar sind (DOOR_OK)
node tests/tower_test.js  # Prüft Treppen und Etagen der Downtown-Türme (TOWER_OK)
node tests/peer_test.js   # Prüft den PeerJS-Transport mit simuliertem PeerJS (PEER_OK)
node tests/net_test.js    # Prüft Autorität, Sequenzen, Join, Lag/Verlust und Reconnect (NET_OK)
node tests/items_test.js   # Survival: Inventar, Crafting, Beute, Zombies, Bauen, Tiere (ITEMS_OK)
node tests/menu_test.js    # Menüknöpfe: Kartenwahl, Start, Neustart, Einsatz (MENU_OK)
node tests/progress_test.js # Durchspielen ab leeren Händen (PROGRESS_OK)
node tests/dm_test.js      # Team-Deathmatch gegen Bots (DM_OK)
node tests/rounds_test.js  # Einsatz: Kaufen, Bots, Granaten, Sprengsatz, Gast (ROUNDS_OK)
```

Die Tests laden das Spiel headless (DOM-Stubs), bauen die Welt und simulieren Gameplay: Laufen, alle Waffen feuern/nachladen, Gegner-KI, Pickups, Abschüsse, Tod + Neustart, Geländehöhe (Spawn/Grundstücke flach, Hügel vorhanden, Spieler/Gegner folgen der Höhe) sowie Kugel-Blockade (Wand/Decke/Dach stoppen, Geschossübergang geschlossen, Balkontür frei). Survival-Regressionen prüfen Beute, Inventar, Rezepte und Bedürfnis-Schaden. Der Netztest prüft hostautoritatives Schießen, Loot, Bauen und Fahrzeuge, Protokoll-/Seed-Handshake, Snapshot-Korrektur, simulierte Verzögerung/Paketverluste, Heartbeat, Disconnect, Rejoin und Ablauf der Rejoin-Frist. Der Paketverlust ist ein simulierter Anwendungsnachrichten-Verlust und kein Modell des tatsächlichen Browser-/Netzwerkverhaltens.

`door_test.js` läuft **durch jede Haustür** des dynamisch gelesenen Gebäude-Verzeichnisses (`World.buildings`, Türseite je Haus beachtet), steigt die Treppe eines zweistöckigen Hauses bis ins Obergeschoss und prüft, dass der Balkon begehbar ist und das Geländer hält.

## Hinweise

- Benötigt einen modernen Browser (Chrome/Edge/Firefox). Pointer Lock (Maus-Sperre) funktioniert per `file://` ohne Server.
- Bei schwacher Hardware: FOV in den Einstellungen reduzieren oder Fenster verkleinern (weniger Pixel = mehr FPS).