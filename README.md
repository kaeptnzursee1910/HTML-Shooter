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
| 🗺️ **Open World** | Generiertes, begrenztes Gebiet von 800 × 800 m mit Ozeanrand, Stränden, Leuchttürmen, Brücken, vier Landschaftsstilen und Fahrzeugen |
| **TDM-Arenen** | Eigene taktische Karten für Stadt, Downtown, Dschungel und Alpen; zwei Teams mit fortlaufenden Respawns und Team-Killwertung |

Alle vier Karten haben zusätzliche, begehbare Deckungsriegel und versetzte Durchgänge. Sie unterbrechen direkte Sicht- und Schusslinien, ohne Gebäudezugänge zu verschließen; die Dschungelkarte ergänzt damit ihre natürliche Vegetation, die Stadt- und Bergkarten erhalten verwinkeltere Gefechtswege.

| Taste | Aktion |
|---|---|
| W A S D | Bewegen |
| Maus | Umsehen |
| Klick / halten | Schießen (Halbschockler: ein Klick = ein Schuss) |
| R | Nachladen |
| Shift | Sprinten |
| Leertaste | Springen |
| E | Fahrzeug übernehmen/verlassen (Open World) |
| 1–5, Mausrad, Q | Waffe wechseln |
| Rechtsklick halten | Zielen (Sturmgewehr: Visierzoom, Scharfschütze: Zielfernrohr) |
| Esc | Pause |

## Features

- **Welt (400×400 m) als echte Stadt:** Straßengrid mit Hauptallee, Nebenstraße und drei Nord-Süd-Achsen; Wohnblocks mit Einfamilienhäusern und **zweistöckigen Häusern**, Ladenzeilen mit Schaufenstern/Markise/Regalen, Stadtpark, Schrebergärten am Stadtrand, Industriegebiet mit Lagerhallen und Container-Yard im Osten, ländlicher Süden mit Bauernhof und Scheune, Waldgebiete und Felsen im Umland. Dazu Laternen, parkende Autos und Roller, Kisten/Fässer in den Gassen – alles auf der Minimap sichtbar.
- **Open World (800×800 m):** Vier durch Straßen verbundene Regionen übernehmen die vorhandenen Stadt-, Downtown-, Dschungel- und Alpenlayouts mit ihren jeweils passenden Gebäuden, Pflanzen, Wasserflächen und Geländeprofilen. Fahrzeug-Spawns sind über die Welt verteilt; der Spieler kann einsteigen, fahren und aussteigen.
- **Prozedurale Küste:** Sandstrände und Ozean bilden einen sichtbaren, endlichen Kartenrand. Zwei Leuchttürme, Wasserläufe mit begehbaren Brücken und zusätzliche, landschaftsgerecht verteilte Bäume/Felsen ergänzen die Welt. Multiplayer-Gäste erhalten den Welt-Seed des Hosts, sodass sie dieselbe Karte generieren.
- **Fahrzeuge:** Fahrbare Autos mit Kollisionen, Schadenspunkten und zerstörbarem Zustand. Roboter und andere Spieler können überfahren werden; auch Mitspieler bleiben verwundbar.
- **Zweistöckige Häuser (begehbares Obergeschoss):** Treppe aus Stufen (Ankle-Skip + `supportHeight()`), Deckenöffnung mit Geländer, OG-Innenwände mit Türdurchgang, **Balkon mit Brüstung** und Balkontür. Die Außenwände schließen bündig durch die Geschossdecke, sodass am Stockwerksübergang keine horizontale Sichtlücke bleibt.
- **Keine Schüsse durch Wände/Decken:** Alle strukturellen Flächen (Wände, Decken, Böden, Treppen, Balkone, Dächer, Zäune) sind `shootTargets` + Sichtblocker und werden beidseitig geprüft; nur echte Öffnungen (Türen, Fenster, Balkontür, Tor) lassen Kugeln und Sichtlinien durch. Spielerschüsse, Bot-Hitscan und Bot-Sichtprüfung teilen dieselben Blocker. Regressionstests prüfen Treffer von innen und außen, Geschossdecken, Dach und offene Türen.
- **Volles Höhenprofil (Berge & Täler):** Deterministisches Value-Noise-Terrain (fBm + Ridge-Noise) mit bis zu ~20 m Bergen am Weltrand – eine natürliche Grenze um das bespielbare Tal. Spieler, Gegner, Props und Pickups folgen der Höhe (`heightAt()`).
  - **Hang-Physik:** Steigungen über ~39° blockieren bergaufwärts (man gleitet entlang der Höhenlinie); Gegner haben Unstuck-Logik.
  - **Sichtlinien & Kugeln:** Hügel/Berge blockieren Sichtlinien (Raymarching) und Kugeln (analytische Geländetastung mit Bisektion – kein teurer Mesh-Raycast).
  - **Straßen** folgen als Riemchen-Mesh dem Gelände; **Gebäude stehen auf Terrassenfundamenten** (Sockel + geebnete Zonen mit sanftem Blend); Stadt-/Industrieareale sind flache Becken im Gebirge.
  - **Gelände-Textur:** Vertex-Farben mischen Gras → trockenes Erdreich → Fels je nach Höhe und Steilheit.
- **5 Waffen** mit eigenen Modellen und Stats: Pistole (unendliche Reserve), SMG, Sturmgewehr, Schrotflinte (8 Pellets), Scharfschütze (Kopfschuss ×2 Schaden, Zielfernrohr). Waffen/Munition/Health als Pickups in der Welt (respawnen nach ~35 s).
- **First-Person-Viewmodel wie bei regulären Ego-Shootern:** Jede Waffe ist ein detailliertes 3D-Modell (Empfänger, Lauf mit Mündungsvorrichtung, Schiene, Kimme/Korn, Magazin, Kolben; Sniper mit Zielfernrohr inkl. Glaslinse, Schrotflinte mit Pumppumpe), unten rechts auf dem Bildschirm mit **gehandschuhten Händen und Unterarmen**. Dazu: Mündungsfeuer (Sternform + Licht) exakt an der Mündung, Rückstoß, Laufwackeln beim Gehen, Sprint-Pose, Nachlade-Animation (Waffe kippt), dezentes Idle-Atmen; beim Zielfernrohr-Zoom verschwindet das Viewmodel hinter dem Scope-Overlay.
- **Plausible Innenräume:** Möbel-Helfer in `world.js` (Tisch mit 4 Beinen, Stühle mit Lehne, Bett mit Gestell auf dem Boden + Kopfteil + Kissen, Regale mit Seiten/Rückwand, Sofa, Theken) – **alles geerdet**, nichts schwebt; Möbel stehen nie in Tür-/Fensterdurchgängen. Regressionstest prüft, dass jedes Möbelstück seine Unterkante auf Bodenniveau (EG oder OG) hat.
- **3 Gegnertypen:** Späher (schnell), Söldner (präzise), Schwerer (Panzer). KI mit Sichtlinien-Check, Strafing, Distanzhaltung, Ausweichen an Hindernissen und Suche am letzten bekannten Spielerort; Schüsse werden unmittelbar vor dem Treffer erneut auf freie Sicht geprüft. Lauf- und Ziel-Animationen; Umfall-Animation beim Tod.
- **Game Feel:** Treffermarker (Kopfschuss/Abschuss farbcodiert), Screen-Shake, Bullet-Tracer, Einschlag-Decals, Schadensrichtungs-Anzeige, Kill-Feed, FOV-Kick beim Sprinten, Lande-Dip, Kamera-Roll beim Seitenbewegen.
- **HUD:** Leben, Munition (Magazin/Reserve), Waffenname, Punkte/Abschüsse/Zeit, Minimap mit Gegnern & Pickups.
- **Einstellungen** (Maus-Sensitivität, FOV, Lautstärke) und **Highscore**, beides in `localStorage` persistiert.
- **Audio:** komplett synthetisch per WebAudio (waffenspezifische Schüsse, Schritte, Wind-Ambient, Stereo-Panorama für Gegnerschüsse).
- **Multiplayer (P2P, optional, bis zu 4 Spieler):** Im Startmenü „Multiplayer (P2P)“ – zwei Verbindungswege:
  - **4-stelliger Code:** Host erstellt einen Code, Gast gibt ihn ein; der Handshake läuft über öffentliche MQTT-Broker (anonym).
  - **Direktverbindung ohne Broker:** Reines WebRTC per Copy-&-Paste – Host erzeugt einen Verbindungscode, Gast antwortet mit einem Antwort-Code; danach keine dritten Dienste mehr.
  In beiden Fällen laufen die Spieldaten **direkt zwischen den Browsern** (WebRTC DataChannel); bei bis zu drei Gästen vermittelt der Host Spieler-, Fahrzeug- und Botzustände. Der Host bestimmt Karte, Modus und Welt-Seed; Gäste übernehmen alles automatisch. **Open-World-Koop + PvP** kombiniert host-simulierte Roboter mit Spieler-gegen-Spieler-Kämpfen und Fahrzeugen. **Team-Deathmatch** bietet taktische Stil-Arenen, zwei Teams, fortlaufende Respawns und Team-Killwertung; eigene Teamtreffer richten keinen Schaden an. Mitspieler erscheinen als animierte Avatare; Schüsse werden per Hitscan geprüft. Abschüsse landen im Kill-Feed, **Tab** zeigt die Rangliste; Tod → Respawn nach 3 s. Für Multiplayer wird Internet benötigt – der Singleplayer bleibt vollständig offline.

## Projektstruktur

```
index.html          – UI, Styles, Einstieg
vendor/three.min.js – Three.js r128 (lokal, offline)
js/core.js          – Game-Kontext + Hilfsfunktionen
js/audio.js         – WebAudio-Sounds
js/effects.js       – Partikel, Tracer, Decals, Screen-Shake
js/world.js         – Map-System, Open World/TDM-Arenen, Gelände, Gebäude, Props, Kollision
js/weapons.js       – Waffen, Viewmodelle, Pickups
js/enemies.js       – Gegnermodelle + KI
js/vehicles.js      – Open-World-Fahrzeuge und Fahrzeugschaden
js/player.js        – Bewegung, Schaden
js/ui.js            – HUD, Menüs, Einstellungen
js/net.js           – Multiplayer P2P (WebRTC + MQTT-Signaling, 4-stelliger Code)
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
node tests/net_test.js    # Prüft simulierte Multiplayer-Verbindungen (NET_OK)
```

Die Tests laden das Spiel headless (DOM-Stubs), bauen die Welt und simulieren Gameplay: Laufen, alle Waffen feuern/nachladen, Gegner-KI, Pickups, Abschüsse, Tod + Neustart, Geländehöhe (Spawn/Grundstücke flach, Hügel vorhanden, Spieler/Gegner folgen der Höhe) sowie Kugel-Blockade (Wand/Decke/Dach stoppen, Geschossübergang geschlossen, Balkontür frei). Weitere Prüfungen decken Turmwege, den synchronisierten Multiplayer-Karten-Seed, Spielerlimit, Respawns, Koop-Roboter und Fahrzeuge ab. Multiplayer-Tests verwenden simulierte DataChannels; eine Browser-Verbindung zwischen echten Geräten ist damit nicht nachgewiesen.

`door_test.js` läuft **durch jede Haustür** des dynamisch gelesenen Gebäude-Verzeichnisses (`World.buildings`, Türseite je Haus beachtet), steigt die Treppe eines zweistöckigen Hauses bis ins Obergeschoss und prüft, dass der Balkon begehbar ist und das Geländer hält.

## Hinweise

- Benötigt einen modernen Browser (Chrome/Edge/Firefox). Pointer Lock (Maus-Sperre) funktioniert per `file://` ohne Server.
- Bei schwacher Hardware: FOV in den Einstellungen reduzieren oder Fenster verkleinern (weniger Pixel = mehr FPS).