# HTML Shooter

Ein kompletter 3D-Egoshooter (Three.js), der **komplett offline** per Doppelklick auf `index.html` läuft – kein Server, kein Internet nötig.

## Spielen

`index.html` doppelklicken → **Spielfeld wählen** (Stadt, Downtown, Dschungel oder Alpen) → **SPIELEN**.

### Spielfelder
| Map | Beschreibung |
|---|---|
| 🏘️ **Stadt** | Die klassische Karte: Wohnblocks, Ladenzeilen, Stadtpark mit **Brunnen/Spielplatz**, Marktzeile, Schrebergärten, Industriegebiet mit Container-Yard + Wasserturm, Ampeln/Bushaltestelle/Telefonzelle |
| 🏙️ **Downtown** | Wolkenkratzer-Bezirk – jeder Turm hat ein **begehbbares Treppenhaus**, abwechselnd Glas- und Steinfassaden, auf hohen Dächern Klimaanlagen/Wassertanks, auf dem höchsten Turm ein **Hubschrauberlandeplatz (per Dachzugang erreichbar)**, Plaza mit Brunnen, Baustelle mit Kran |
| 🌴 **Dschungel (Vietnam)** | Dichter Urwald im Nebel: Hütten + **Stelzenhütten** (begehbar), Dorf-Lagerfeuer, **bewässerte Reisfelder**, Teich mit Palmen, Bambus, Tempelruine, **zwei Wachtürme** |
| ⛰️ **Alpen** | Hochgebirge mit Chalet-Dorf, **Kapelle + Dorfbrunnen**, Passstraße mit Lawinenbarrieren, Alm mit Heuschobern, **Bergbahn-Seilbahn**, Frostsee, Felsgruppen – verschneite Gipfel ab ~11 m |

| Taste | Aktion |
|---|---|
| W A S D | Bewegen |
| Maus | Umsehen |
| Klick / halten | Schießen (Halbschockler: ein Klick = ein Schuss) |
| R | Nachladen |
| Shift | Sprinten |
| Leertaste | Springen |
| 1–5, Mausrad, Q | Waffe wechseln |
| Rechtsklick halten | Zielen (Sturmgewehr: Visierzoom, Scharfschütze: Zielfernrohr) |
| Esc | Pause |

## Features

- **Welt (400×400 m) als echte Stadt:** Straßengrid mit Hauptallee, Nebenstraße und drei Nord-Süd-Achsen; Wohnblocks mit Einfamilienhäusern und **zweistöckigen Häusern**, Ladenzeilen mit Schaufenstern/Markise/Regalen, Stadtpark, Schrebergärten am Stadtrand, Industriegebiet mit Lagerhallen und Container-Yard im Osten, ländlicher Süden mit Bauernhof und Scheune, Waldgebiete und Felsen im Umland. Dazu Laternen, parkende Autos und Roller, Kisten/Fässer in den Gassen – alles auf der Minimap sichtbar.
- **Zweistöckige Häuser (begehbares Obergeschoss):** Treppe aus Stufen (Ankle-Skip + `supportHeight()`), Deckenöffnung mit Geländer, OG-Innenwände mit Türdurchgang, **Balkon mit Brüstung** und Balkontür. Man kann die Treppe hinauflaufen, vom Balkon aus schießen – und stürzt, wer die Kante verlässt.
- **Keine Schüsse durch Wände/Decken:** Alle strukturellen Flächen (Wände, Decken, Böden, Treppen, Balkone, Dächer, Zäune) sind `shootTargets` + Sichtblocker; nur echte Öffnungen (Türen, Fenster, Balkontür, Tor) lassen Kugeln und Sichtlinien durch. Regressionstests prüfen Wand/Decke/Dach/Balkontür.
- **Volles Höhenprofil (Berge & Täler):** Deterministisches Value-Noise-Terrain (fBm + Ridge-Noise) mit bis zu ~20 m Bergen am Weltrand – eine natürliche Grenze um das bespielbare Tal. Spieler, Gegner, Props und Pickups folgen der Höhe (`heightAt()`).
  - **Hang-Physik:** Steigungen über ~39° blockieren bergaufwärts (man gleitet entlang der Höhenlinie); Gegner haben Unstuck-Logik.
  - **Sichtlinien & Kugeln:** Hügel/Berge blockieren Sichtlinien (Raymarching) und Kugeln (analytische Geländetastung mit Bisektion – kein teurer Mesh-Raycast).
  - **Straßen** folgen als Riemchen-Mesh dem Gelände; **Gebäude stehen auf Terrassenfundamenten** (Sockel + geebnete Zonen mit sanftem Blend); Stadt-/Industrieareale sind flache Becken im Gebirge.
  - **Gelände-Textur:** Vertex-Farben mischen Gras → trockenes Erdreich → Fels je nach Höhe und Steilheit.
- **5 Waffen** mit eigenen Modellen und Stats: Pistole (unendliche Reserve), SMG, Sturmgewehr, Schrotflinte (8 Pellets), Scharfschütze (Kopfschuss ×2 Schaden, Zielfernrohr). Waffen/Munition/Health als Pickups in der Welt (respawnen nach ~35 s).
- **First-Person-Viewmodel wie bei regulären Ego-Shootern:** Jede Waffe ist ein detailliertes 3D-Modell (Empfänger, Lauf mit Mündungsvorrichtung, Schiene, Kimme/Korn, Magazin, Kolben; Sniper mit Zielfernrohr inkl. Glaslinse, Schrotflinte mit Pumppumpe), unten rechts auf dem Bildschirm mit **gehandschuhten Händen und Unterarmen**. Dazu: Mündungsfeuer (Sternform + Licht) exakt an der Mündung, Rückstoß, Laufwackeln beim Gehen, Sprint-Pose, Nachlade-Animation (Waffe kippt), dezentes Idle-Atmen; beim Zielfernrohr-Zoom verschwindet das Viewmodel hinter dem Scope-Overlay.
- **Plausible Innenräume:** Möbel-Helfer in `world.js` (Tisch mit 4 Beinen, Stühle mit Lehne, Bett mit Gestell auf dem Boden + Kopfteil + Kissen, Regale mit Seiten/Rückwand, Sofa, Theken) – **alles geerdet**, nichts schwebt; Möbel stehen nie in Tür-/Fensterdurchgängen. Regressionstest prüft, dass jedes Möbelstück seine Unterkante auf Bodenniveau (EG oder OG) hat.
- **3 Gegnertypen:** Späher (schnell), Söldner (präzise), Schwerer (Panzer). KI mit Sichtlinien-Check, Strafing, Distanzhaltung und Fernkampf; Lauf- und Ziel-Animationen; Umfall-Animation beim Tod.
- **Game Feel:** Treffermarker (Kopfschuss/Abschuss farbcodiert), Screen-Shake, Bullet-Tracer, Einschlag-Decals, Schadensrichtungs-Anzeige, Kill-Feed, FOV-Kick beim Sprinten, Lande-Dip, Kamera-Roll beim Seitenbewegen.
- **HUD:** Leben, Munition (Magazin/Reserve), Waffenname, Punkte/Abschüsse/Zeit, Minimap mit Gegnern & Pickups.
- **Einstellungen** (Maus-Sensitivität, FOV, Lautstärke) und **Highscore**, beides in `localStorage` persistiert.
- **Audio:** komplett synthetisch per WebAudio (waffenspezifische Schüsse, Schritte, Wind-Ambient, Stereo-Panorama für Gegnerschüsse).
- **Touch-Steuerung:** Auf Handy/Tablet automatisch aktiv (`?touch=1` erzwingt, `?touch=0` schaltet aus): links schwebender Joystick (bis zum Anschlag = Sprinten), rechts wischen = Umsehen, Tasten für Feuer (halten + wischen), Sprung, Nachladen, Waffe, Zoom (bei Scharfschütze), Pause und im Multiplayer die Rangliste. Querformat, Vollbild wird versucht.
- **Multiplayer (P2P, optional):** Im Startmenü „Multiplayer (P2P)“ – zwei Verbindungswege:
  - **4-stelliger Code (PeerJS):** Host erstellt einen Code, Gäste geben ihn ein (bis 8 Spieler). PeerJS vermittelt nur den Handshake, Spieldaten laufen direkt P2P; hinter strengem NAT/Mobilfunk springt automatisch ein TURN-Relay ein. Unter „Verbindungs-Einstellungen“ lassen sich der Weg (automatisch / nur direkt / immer Relay) und ein eigener TURN-Zugang (z. B. metered.ca) einstellen. Der Host bleibt nach Netzaussetzern automatisch beim Vermittler angemeldet, Beitritt wird einmal wiederholt.
  - **Direktverbindung ohne Server (2 Spieler):** Reines WebRTC per Copy-&-Paste – Host erzeugt einen Verbindungscode, Gast antwortet mit einem Antwort-Code; danach keine dritten Dienste mehr.
  In beiden Fällen laufen die Spieldaten **direkt zwischen den Browsern** (WebRTC DataChannel). Der Host bestimmt die Karte (Gäste laden sie automatisch). Mitspieler erscheinen als animierte Avatare mit Namen, ihre Schüsse sind mit Tracer und Raumklang sichtbar/hörbar und werden beim Empfänger per Hitscan validiert (keine Treffer durch Wände). Abschüsse landen im Kill-Feed, **Tab** zeigt die Rangliste; Tod → Respawn nach 3 s an einem Punkt fern der Gegner. Für den MP-Modus wird Internet benötigt – der Singleplayer bleibt vollständig offline.

## Projektstruktur

```
index.html          – UI, Styles, Einstieg
vendor/three.min.js – Three.js r128 (lokal, offline)
js/core.js          – Game-Kontext + Hilfsfunktionen
js/audio.js         – WebAudio-Sounds
js/effects.js       – Partikel, Tracer, Decals, Screen-Shake
js/world.js         – Map-System (4 Spielfelder), Gelände, Gebäude, Props, Kollision
js/weapons.js       – Waffen, Viewmodelle, Pickups
js/enemies.js       – Gegnermodelle + KI
js/player.js        – Bewegung, Schaden
js/ui.js            – HUD, Menüs, Einstellungen
js/touch.js         – Touch-Steuerung (Joystick, Wischen, Tasten; ersetzt Pointer-Lock)
js/net.js           – Multiplayer P2P (WebRTC via PeerJS, 4-stelliger Code, TURN-Rückfall)
vendor/peerjs.min.js – PeerJS 1.5.4 (MIT)
js/main.js          – Setup, Eingaben, Hauptschleife
tests/smoke_test.js – Headless-Test (node tests/smoke_test.js)
tests/door_test.js    – Begehbarkeit + Treppe/Balkon (node tests/door_test.js)
```

## Test

```
node tests/smoke_test.js   # Gameplay-Smoke-Test (endet mit SMOKE_OK)
node tests/door_test.js    # Prüft, dass alle Gebäude begehbar sind (DOOR_OK)
```

Die Tests laden das Spiel headless (DOM-Stubs), bauen die Welt und simulieren Gameplay: Laufen, alle Waffen feuern/nachladen, Gegner-KI, Pickups, Abschüsse, Tod + Neustart, Geländehöhe (Spawn/Grundstücke flach, Hügel vorhanden, Spieler/Gegner folgen der Höhe) sowie Kugel-Blockade (Wand/Decke/Dach stoppen, Balkontür frei).

`door_test.js` läuft **durch jede Haustür** des dynamisch gelesenen Gebäude-Verzeichnisses (`World.buildings`, Türseite je Haus beachtet), steigt die Treppe eines zweistöckigen Hauses bis ins Obergeschoss und prüft, dass der Balkon begehbar ist und das Geländer hält.

## Hinweise

- Benötigt einen modernen Browser (Chrome/Edge/Firefox). Pointer Lock (Maus-Sperre) funktioniert per `file://` ohne Server.
- Bei schwacher Hardware: FOV in den Einstellungen reduzieren oder Fenster verkleinern (weniger Pixel = mehr FPS).
### Rundenablauf im Multiplayer
Nach dem Verbinden landen alle im Warteraum. Der Host wählt Modus (Deathmatch / Team-Deathmatch), Fraglimit und Zeit und startet die Runde. Danach folgen Ergebnis-Tabelle und „Nochmal“.
