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
- [ ] A1 Item-System: `ITEM_DEFS` (Kategorie, Gewicht, Stapel, Wirkung), Ausrüstungsplätze (Kopf, Körper, Beine, Rucksack), Speicherformat v2 mit Migration von v1. *Test: items_test – v1-Stand lädt, Rucksack erhöht Kapazität.*
- [ ] A2 Inventar-/Crafting-Bildschirm (I), auch per Touch; Rezepte zeigen Zutaten, manche brauchen Werkbank. *Test: items_test – Rezept nur mit Zutaten/Werkbank; Browser: öffnen, craften.*
- [ ] A3 Waffen und Munition als Items (Start: Fäuste/Messer, Nachladen aus dem Inventar); Arcade-Modi unverändert. *Test: ohne Munition kein Nachladen.*
- [ ] A4 Nahkampf und Werkzeuge: Bäume → Holz, Felsen → Stein; Vorkommen wachsen nach. *Test: Axt am Baum liefert Holz.*
- [ ] A5 Beute je Gebäudetyp (Wohnen, Polizei/Militär, Lebensmittel, Medizin), in Gebäuden. *Test: Loot liegt in Gebäuden, Tabellen unterscheiden sich.*
- [ ] A6 Tod: Beutesack am Todesort; Respawn am Bett, sonst zufällig. *Test.*
- [ ] A7 Zombies: hören Schüsse, Ducken leiser; normal/schnell/Koloss; Nachthorden. *Test.*
- [ ] A8 Zustände: Blutung, Beinbruch durch Stürze, Infektion/Immunität; Gegenmittel. *Test.*
- [ ] A9 Bauen im Raster: Fundament, Wand, Türrahmen, Tür (nur Besitzer), Dach, Bett. *Test.*
- [ ] A10 Tiere, Lagerfeuer/Kochen, Anbau; Erfahrung und Fertigkeiten. *Test.*

## B. Rundenmodus (nach A3 beginnen)
- [ ] B1 Neuer Modus neben dem bisherigen TDM: Runden ohne Respawn, Standzeit, Sieg durch Ausschalten/Zeit, Seitenwechsel, erster auf N Runden; auch solo (lokaler Host ohne Netz). *Test: rounds_test.*
- [ ] B2 Geld (Start, Abschuss, Rundensieg, wachsender Verlustbonus, Obergrenze) und Kaufmenü (Taste + Touch) nur in Kaufzone und Kaufzeit; Weste und Helm. *Test.*
- [ ] B3 Bots füllen die Teams (Wegfindung, Zielen mit Schwierigkeitsgrad). *Test: Runde mit Bots endet.*
- [ ] B4 Granaten: Spreng, Blend, Rauch (Rauch blockt Sicht, keine Kugeln); Waffe fällt beim Tod. *Test.*
- [ ] B5 Sprengsatz legen/entschärfen an zwei Zielorten. *Test.*
- [ ] B6 Eigene Rundenkarte. *Test: Spawns, Zielorte, Wege erreichbar.*

## C. Abschluss
- [ ] C1 README und PROJECT_STATE aktualisiert; übrige Wecknachrichten gelöscht; kurzer Bericht an den Nutzer.
