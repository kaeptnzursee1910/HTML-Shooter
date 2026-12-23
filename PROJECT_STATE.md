# PROJECT_STATE.md – Kompakter Kontext-Snapshot

Stand: 2026-12-09d · Projekt: HTML Egoshooter (offline, Three.js r128 lokal) · **Alle Tests grün (SMOKE_OK, DOOR_OK)**

## Neu (2026-12-23): ROADMAP F und G
- TDM gegen Bots auf den Rundenkarten (`RoundSys.dm()`, `startDm`), Waffe ablegen, piepender Sprengsatz.
- Survival: Taschenlampe, Versorgungsabwurf, Stachelfalle/Regensammler/Reparatur, Bogen, Angeln, „Erste Schritte“-Ziele, „Welt neu beginnen“.
- Netzprotokoll **5**. F-Taste: `SurvivalSys.useTarget` (Anzeige und Aktion nutzen dieselbe Wahl).
- Touch-Knöpfe unterdrücken `touchstart`, sonst klickt derselbe Tipp ins gerade geöffnete Fenster (`TouchSys._noGhost`).
- Alle Tests: `for t in tests/*_test.js; do node $t; done` (u. a. `progress_test.js` = Durchspielen ab leeren Händen).

## Neu (2026-12-22, Teil 2): Survival-Ausbau und Rundenmodus „Einsatz“
Plan und Kriterien: `ROADMAP.md` (alle Punkte abgehakt). Module: items/inventory/survival_world/survival_life/rounds.
Fallstricke:
- `SurvivalSys` ist auf mehrere Dateien verteilt (`Object.assign`); Ladereihenfolge in index.html, sw.js und allen Test-Bundles beachten.
- Jeder Gast bekommt nur sein eigenes Inventar (`networkState(peerId)`); `survivalState` nie per Broadcast senden.
- Bots im Rundenmodus sind Actors des Hosts (`NetSys._actors`), Obergrenze `NET_MAX_ENTITIES`.
- Solo-Einsatz = lokaler Host ohne Transport (`NetSys.startLocal`); `_send` läuft ins Leere.
- Lokal getestet (2026-12-23): echte WebRTC-Verbindung zweier Browserfenster über einen eigenen PeerServer (Schalter `window.HTMLSHOOTER_PEER_SERVER` und `window.HTMLShooterIceServers`).
- Nie mit echten Geräten getestet: Verbindung zwischen zwei Geräten über das Internet, Touch-Bedienung der neuen Tasten, Balance (Preise, Schaden, Bot-Stärke, Beutemengen).
- Zuschauer-Wechsel, zweite Rundenkarte (Frachthof) und Händler sind eingebaut (ROADMAP Teil D).
- `tests/menu_test.js` klickt die Menüknöpfe wirklich an. Nach Änderungen an `bindInput` laufen lassen: Eine zeilenbasierte Ersetzung hatte die Kartenwahl unbemerkt stillgelegt.
- Aufträge (ORDERS in items.js) und Bot-Granaten sind eingebaut (ROADMAP Teil E).
- Offene Ideen: Fahrzeuge im Raster-Bau, weitere Gegnertypen.

## Neu (2026-12-22): Netcode auf PeerJS, Runden, Touch
- `js/net.js`: PeerJS statt MQTT (Peer-ID `htmlshooter-v1-<Code>`), je Gast zuverlässiger Kanal + ungeordneter Kanal (`label:'state'`) für `input`/`snap`; `snapshot` (Rangliste, Fahrzeuge) 10 Hz; Protokoll 3 (inzwischen 5); Host bleibt autoritativ, max. 4 Spieler.
- Host: Gelände blockt Schüsse, Lag-Kompensation (`_hist`/`_rewound`), Spawn-Schutz (`actor.protectUntil`), faire Spawns (`_pickSpawn`), Pickups (`pkreq/pk/pks`), Sperre in Lobby/Countdown (`_frozen`).
- `js/match.js` (nur ffa/tdm), `js/touch.js`, Treffer-Rückmeldung (`damageNumber`, `showDeath`).
- Offen: Host-Wechsel (Survival-Zustand liegt nur beim Host), automatisches Wiederverbinden (manuell vorhanden), Touch für Survival-Aktionen, echter Mehrgeräte-Test.

## Erweiterung: Grenzland, Persistenz und Survival-Weltspiel
- Neue Karte `frontier` (1.200 × 1.200 m): verwendet die vier vorhandenen Regionen als Kern, erweitert die Ränder seed-basiert und ergänzt vier Farm-/Hafenposten mit separaten Lootquellen, Fahrzeugspawns und Survival. `Main.selectMap()` merkt die Seeds der Survival-Karten browserlokal.
- Der Survival-Zustand wird pro Karte und Seed in `localStorage` versioniert gesichert: Bedürfnisse, Ressourceninventar, Quest, aktive/respawnende Beute, Tageszeit, Fahrzeuge und platzierte/zerstörte Schutzwände. Speichern geschieht bei Aktionen und während der Spielzeit alle fünf Sekunden; Browser-Speicherfehler werden protokolliert.
- Open World und Grenzland haben einen 240-Sekunden-Tag/Nachtzyklus; nachts wachsen Infiziertenanteil, Spawnrate und Gegnerlimit. Das Waldlager schützt vor Infizierten und bietet einen sammelbaren Kräuterauftrag gegen Proviant.
- Fahrzeuge besitzen hostvalidierten Treibstoff und ein Acht-Stapel-Lager. Treibstoffkanister tanken, Metallteile+Holz reparieren; O/P/U/Y steuern Ein-/Auslagern, Tanken und Reparieren. Neue Schutzwände haben Haltbarkeit und werden durch Waffenschaden zerstört; Zustand und Entfernung synchronisieren hostautoritativ.
- Platzierbare Basisbauteile umfassen Wände, eine Werkbank, Lagerkisten mit 12 Stapeln und schaltbare Tore; Bauteile haben Haltbarkeit und werden durch Waffenschaden entfernt. Kisten-/Fahrzeuglager und Bauzustand bleiben im Speicher und werden vom Host synchronisiert.
- Tests ergänzen Frontier-Ausdehnung/Quellen, lokale Wiederherstellung, Fahrzeuge, Basisbau/-lager/-tore, Auftrag, sichere Zone, Nachtbedrohung und zerstörbare Multiplayer-Bauteile. Persistenz ist browserlokal; es existiert weiterhin kein dauerhafter autoritativer Gameserver.
- Noch nicht umgesetzt aus dem größeren Ausbau: zusätzliche Waffen-/Werkzeugklassen, Kleidung und separate Ausrüstungsplätze, Händler/Handelsökonomie, Serverkonfiguration und serverseitige Speicherung.

## Neu (2026-12-17): Survival Stufe 2
- Open-World-HUD zeigt zusätzlich Ausdauer; Sprinten kostet 25 Punkte/s, Ruhe regeneriert 18/s, Bewegung 10/s. Erschöpfung sperrt weiteres Sprinten. Im P2P-Modus wird Sprintabsicht mit den vorhandenen Spielerzuständen übertragen und der Host simuliert/verteilt Ausdauer.
- Lootquellen sind nach Weltquadrant benannt: Versorgungshof, Lagerdepot, Waldsaum und Gebirgspfad mit jeweils plausiblen Ressourcen (u. a. Dosenproviant und Heilkräuter). Interaktion zeigt Quelle, Gegenstand und Fundmenge; Loot respawnt nach ~55–90 s, im MP durch den Host.
- Inventargrenze: 12 Stapel mit je höchstens 6 Einheiten und 30 kg Gesamtgewicht; Gewicht und Stapelbelegung sind im HUD sichtbar. Aufnehmen über Kapazität wird abgewiesen.
- Dosenproviant ergänzt Nahrung; Kräuterumschlag (1 Stoff + 2 Kräuter) ergänzt die Rezepte. Bestehende Beere/Wasser-Nutzung, Feldverband, Filterflasche und Schutzwand bleiben erhalten.
- Tests decken Lootquellen/Vielfalt, Respawn, Inventargrenzen, Ausdauer, Rezept sowie Multiplayer-Synchronisierung der Beute, Ausdauer und Wände ab.

## Neu (2026-12-16): Open-World-Survival
- Open World hat ein eigenes Survival-System: deterministische Beute (Holz, Metallteile, Stoff, Beeren, Wasser), HUD für Inventar/Hunger/Durst, Bedürfnisse mit Erschöpfungsschaden und Bewegungseinbußen bei niedrigem Bedarf.
- F stellt aus 2 Stoff einen Feldverband her, V kombiniert Stoff+Holz zu einer Filterflasche, G/T verbrauchen Beeren/Wasser, B baut aus 4 Holz+2 Metallteilen eine Schutzwand. Schutzwände sind Kollider, Sicht-/Schussblocker und Minimap-Elemente.
- Survival-Aktionen, Beutestatus, Inventar, Bedürfnisse und Schutzwände werden im P2P-Modus vom Host validiert/synchronisiert; Beute wird nur einmal vergeben. Bis zu vier Teilnehmer verwenden dieselben Seed-basierten Beuteorte.
- Infizierte sind ein eigener bewaffnungsloser Nahkampf-Gegner und erscheinen in der Open World gemischt mit Robotern. Andere Karten und Spielmodi behalten ihre Roboterpopulation.
- Headless-Tests ergänzen Crafting, Bedürfnisse, Beute und die hostautoritativ synchronisierte Loot-Vergabe. Änderungen an UI/Modulen: `index.html`, `js/survival.js`, `main.js`, `player.js`, `ui.js`, `net.js`, `enemies.js`.

## Neu (2026-12-09d): Karten aufwendiger gestaltet (Props + neue Gebäude-Typen)
- **Neue Materialien** in `initShared`: `glass` (dunkel-blau, metal), `water` (transparent teal), `whiteMark`. Neue Test-Registrierungen: `World._helipads`, `World.stiltHuts` (werden in `dispose()` geleert!).
- **Neue Prop-Helfer** (world.js nach addLamp): addBench(rotY, AABB-Collider), addBin, addBusStop, addPhoneBooth, addMarketStall(Streifenmarkise), addFountain(Randsegmente=Wasser+Deckung), addStatue, addPlayground, addWaterTower, addBillboard, addSandbags(invisible blocker-Box = Schussdeckung!), addCrosswalk(optisch), addTrafficLight, addPalm, addFir(3 Kegel), addBamboo, addWaterPatch(nur Deko, keine Kollision), addCrane(Mast kollidiert, Ausleger Deko), addHaystack, addCampfire.
- **Neue Gebäude:** `buildStiltHut` (Plattform lift=1.3, 5-Stufen-Treppe begehbar, Wände via buildWallRun baseY, NICHT in buildings → door_test ignoriert sie; Möbel y0=1.3), `buildChapel` (Langhaus+Glockenturm/Kreuz, in buildings face S → door_test läuft hindurch).
- **buildTower-Erweiterungen:** `opts.glass` (dunkle Banden zwischen Etagen, nur Deko – Fenster bleiben offen!), `opts.roofGear` (Klimaanlagen+Wassertank, kollidieren), `opts.helipad` + `opts.roofAccess` (Dach in 3 Platten mit Treppenöffnung geteilt + letzte Treppe von oberster Etage aufs Dach + Geländer; Landeplatz-Scheibe+H).
- **buildWarehouse:** 2 Regale an der Ostwand innen.
- **Layouts:** Stadt (Park: Brunnen/Statue/Spielplatz/Bänke vor Tree-Streuung → _excl schützt; Marktstände z=-53; Gartenhäuser in garden(); Wasserturm 183,-72; Ampeln/Kreuzungen ±, Busstop -95,-69, Telefonzelle -20,-81, Billboard 100,-81). Downtown (glass abwechselnd ti%2, Helipad+roofAccess auf [65,-68] fl=7, roofGear fl≥5; Plaza-Brunnen (-30,-33) vor Spawn; Baustelle SE: Zaun 96..140/-160..-138 + Kran (120,-150,26) + Container + Sandsäcke; Ampeln an allen Kreuzungen; 2 Niedrighäuser Südseite -156). Dschungel (Lagerfeuer (-14,-32) – NICHT auf Spawn (-20,-30)!; Stelzenhütten (-8,-44,S)/(-34,-22,N); Reisfelder mit Wasserfläche; Teich (-130,-115)+6 Palmen; 2. Wachturm (48,-30) nutzt platY/twStD der ersten; Bambus+Palmen; Tempelruine (95,-60)). Alpen (Kapelle (24,-92)+Brunnen (-6,-92); Heuschober; Lawinenbarrieren x=-5.2 z=-60/-100/-130; Tannen addFir gemischt; Felsgruppen; Frostsee (38,-128); Bergbahn: cableTop(x)=14-(x/120)*6, Pfeiler x=3/30/60/90 z=-95, Seil als rotierte Boxen).
- **Tests:** smoke_test erlaubt Möbel-y0 ∈ {0, 1.3, 3.25}; neue Checks: Helipad, Glas/Wasser-MAT, Stelzenhütten ≥2, Wasserflächen ≥2 (scene.traverse nach MAT.water), Kapelle bei (24,-92). door_test: läuft zusätzlich durch die Kapelle (alps) + ersteigt Stelzenhütten-Treppe (jungle).
- Kollider-Budgets: stadt 1339, downtown 3435, jungle 374, alps 321 (Limit 9000).

## Neu (2026-12-09c): Map-System – 4 Spielfelder zur Auswahl
- **`World.MAPS`-Registry** (am Ende von world.js): `stadt` (bestehende Karte, unverändert), `downtown` (NEU: Wolkenkratzer), `jungle` (Vietnam), `alps`. Jede Map: {id,name,desc,spawn{x,z,yaw},sky,fog,fogNear/far,terrain{amp,ridgeStart,ridgeAmp},palette{low,high,rock[,snow,snowLine]},spawnMaxH,build}.
- **`World.loadMap(scene,id)`**: dispose() (Root-Group entfernen, Arrays leeren, nicht-geteilte Geometrien disposalen) → Gelände-Parameter/Palette/Atmosphäre setzen → `map.build.call(World, root)` → `_buildTerrain(root)` → updateMatrixWorld. `World.build()` = Kompatibilität → lädt 'stadt'. **Achtung: initShared() nur bei leerem MAT (Guard in loadMap).**
- **`heightAt` map-aware** über `this._tp` {amp,ridgeStart,ridgeAmp}; Terrain-Farben über `_palette` (+Schnee oberhalb snowLine); `randomSpawnFar` nutzt `spawnMaxH`.
- **`buildTower(scene,cx,cz,w,d,{floors,...})`**: Wolkenkratzer mit begehbarem Treppenhaus – pro Etagenwechsel Treppe (13 Stufen, rise .23) entlang Ostwand, Decken mit Öffnung+Geländer, Fenster grobmaschig (len/5, Performance!), Dach+Attika, EG-Büro/Etagenschreibtische. Trägt {lvl2:floorH} in house2List → door_test-artig testbar.
- **Layouts:** `_buildDowntown` (14 Türme 3–7 Etagen auf Straßengrid + Niedrigbebauung), `_buildJungle` (Hütten mit Strohdach, Reisfelder, besteigbarer Wachturm, dichter Urwald, Nebel near40/far165), `_buildAlps` (Tal-Flachzone, Chalets, Passstraße, Alm, Bergstation auf Felsterrasse, Schnee ab 11 m).
- **UI:** Startmenü `.mapRow` mit 4 Kacheln (`btnMap_<id>`, Klasse `active`); `Main.selectMap(id)` lädt sofort + setzt Player/Enemy/Effects/Pickups zurück. `Player.reset()` nutzt `World.MAPS[Game.state.mapId].spawn`.
- **Tests:** smoke_test lädt JEDE Map und prüft Gebäude/Kollider (<9000), flachen Spawn, Pickups ≥8, Spieler-Spawn; Downtown-Treppen ≥10. Stadt-Checks (Kugeln/Türme) laufen vor dem Map-Loop auf der unveränderten Stadt.

## Neu (2026-12-09b): Multiplayer P2P (Infrastruktur)
- **`js/net.js` (NetSys):** Direktes P2P über WebRTC-DataChannels; Verbindung nur mit **vierstelligem Raumcode** (Host generiert via `genCode()`, Gast gibt ihn ein).
  - Signaling: handgemachter **Minimal-MQTT-Client** (v3.1.1, QoS 0) über öffentliche Broker (`NET_BROKERS`: HiveMQ, EMQX; Fallback-Kette). Topic = `htmlshooter/mp/<code>/h|sig`. **Achtung: MQTT-Strings sind UTF-8** (`_encStr` mit TextEncoder), PUBLISH-Typ ist 3 (nicht 9=SUBACK).
  - Topologie: Star – Host ist Relay-Hub für Gäste; SDP/ICE via Broker, Spieldaten direkt P2P. STUN: Google.
  - Protokoll: `st` (Zustand 15 Hz), `sh` (Schuss mit Origin/Dir → Empfänger validiert per Hitscan gegen Welt+eigenen Körper), `hi` (Trefferbestätigung → Score/Hitmarker beim Schützen), `ping/pong`, `bye`.
  - Avatare: `EnemySys.buildModel('soldier')` recoloriert (PeerId-Hash) + Nametag-Sprite; Interpolation in `update()`.
  - MP-Modus: `Game.state.mode='mp'` → keine KI-Gegner (Guard in main.js), Tod → Respawn nach 3 s statt Game Over (`Main.gameOver`-Zweig + `NetSys.onLocalDeath/respawn`).
- **Direktverbindung ohne Broker:** `manualHost()`/`manualAccept()` – reines WebRTC per Copy-&-Paste: Offer-Code (base64-JSON `{k:'offer',sdp}`, Non-Trickle via `_waitGathered`, 6 s-Fallback), Gast erzeugt Answer-Code, Host übernimmt → DC offen. Kein Broker nötig; UI-Zweite Box in `overlayNet` (`manualOut`/`manualIn`, Buttons `btnManualHost`/`btnManualAccept`).
- **UI:** Startmenü „Multiplayer (P2P)“ → `overlayNet` (Code-Anzeige, Code-Eingabe, Status); Buttons in main.js gebunden; Klick-ins-Bild lockt Pointer nach (falls Lock ohne Geste ablehnt).
- **Tests:** smoke_test deckt ab: 4-stelliger Code, MQTT-Paket-Rundlauf (PUBLISH→pong→Latenz), Base64-Code-Rundlauf + manualAccept-Robustheit, Avatar-Erzeugung via `_onState`, keine KI-Spawns im MP-Modus. net.js in Bundle-Listen beider Tests.

## Neu (2026-12-09): Viewmodel + plausible Innenräume
- **Viewmodel:** `Game.scene.add(Game.camera)` in main.js (fehlte → Viewmodel wurde nie gerendert!). `WeaponSys.buildModel()` komplett neu: 5 detaillierte Waffen (Empfänger/Lauf/Mündungsvorrichtung/Schiene/Kimme-Korn/Magazin/Griff/Kolben; Sniper mit Zielfernrohr + Glaslinse, Shotgun mit Pumpe) + gehandschuhte Hände/Unterarme (`addHand`). Position (.26,-.24,-.52), rotation.y=-.07.
- **Mündungsfeuer:** flashMesh ist jetzt eine Group (2 gekreuzte additive Flächen); wird pro Schuss ans `userData.muzzle` des aktuellen Modells reparentet, danach zurück in gunGroup (Position (0,0,-1)).
- **Animationen in update():** Bob, Recoil, Switch-Dip, + Sprint-Pose (`Game.state.sprintKick`), Nachlade-Kippen (`reloadTilt`), Idle-Atmen; Sniper beim Zoom ausgeblendet (`model.visible = !scoped`).
- **Möbel-Helfer in world.js:** `addTable/addChair/addBed/addShelfUnit/addSofa/addCounter` – alles geerdet (Unterkante = baseY), max. 1 Collider pro Möbel; `World.furniture` registriert {y0} für Tests. addShelfUnit hat rot-Parameter (Group + AABB-Swap). buildHouse/buildShop/buildHouse2 nutzen die Helfer; Treppenraum/ Türachsen bleiben frei.
- **Tests:** smoke_test prüft jetzt zusätzlich: Kamera in Szene, Viewmodel-Teile ≥15 pro Waffe + Mündung, Möbel geerdet (y0 ∈ {0, 3.25}).

## Architektur
- `index.html` – UI/CSS/Overlays, lädt Skripte in Reihenfolge (klassische Skripte, KEINE ES-Module → Doppelklick-fähig).
- `vendor/three.min.js` – Three.js r128 (lokal).
- Module (Reihenfolge): `js/core.js` (Game/Util) → `audio.js` (WebAudio-Synth) → `effects.js` (Partikel/Tracer/Decals/Shake) → `world.js` (Gelände/Gebäude/Kollision/Pickup-Spots) → `weapons.js` (5 Waffen, Pickups) → `enemies.js` (3 Gegnertypen, KI) → `player.js` (Bewegung/Schaden) → `ui.js` (HUD/Minimap/Menüs/Settings/Highscore) → `main.js` (Setup/Input/Loop).
- Kollision: 2D-AABBs mit minY/maxY (`World.colliders`, ~1300 Stück); `resolve(pos,radius,height)` mit Ankle-Skip (Colliders mit maxY ≤ feet+.35 werden nicht weggedrückt → Stufen/Balkonschwellen begehbar).
- **Vertikallogik (player.js):** `World.supportHeight(x,z,feetY,r)` = höchste Standfläche unterhalb feet+.35 über Kollisions-Boxen → Treppen besteigen, auf Böden/Balkonen stehen; ohne Support → Free-Fall. Landung im Flug nutzt supportHeight too (auf Balkone/Autos landen).
- LOS: `losBlocked` = Terrain-Raymarch + Mesh-Raycast gegen `blockers`; Kugeln: Raycast gegen `shootTargets` (~1400) + analytische Geländetastung. **Alle strukturellen Flächen sind blocker+shootTarget** (Wände, Decken P1–P3, Treppenstufen, Balkonplattform/Brüstung, Dächer, Zäune, Autos) → keine Schüsse durch Wände/Decken; nur Öffnungen (Tür/Fenster/Balkontür/Tor) sind frei.
- Wichtig: `World.build()` endet mit `scene.updateMatrixWorld(true)` – Raycasts brauchen korrekte Matrizen (Stub-Renderer in Tests aktualisiert sie nicht).
- Gelände: `heightAt(x,z)` = Value-Noise fBm + Ridge-Bergkamm (rm ab r=.58·HALF, Amp 17, Wellenlänge 45); ebene Zonen (`_flatZones`, ~43) mit Blend; Straßen als Geländeribbons.
- Steigungen > ~39° (tan .8) blockieren bergauf (`slopeBlocks`); `randomSpawnFar(px,pz,minDist)` = relative Distanz [minDist, minDist+90], lehnt Höhe >7 m und Steilkanten ab.

## Welt-Layout (HALF=200 → 400×400 m)
- Terrasse `_addFlatRect(-178,192,-190,-26, blend 80)` = Stadt + Industrie (breiter Blend hält Übergänge begehbar).
- Straßengrid (`World._roads`): Hauptallee O-W z=-75 (x -192..192), Nebenstraße z=-145, N-S bei x=-145/-75/+15. `_scatterOk` hält Straßenkorridore frei (`_distToSeg`).
- Blöcke: A Wohnen (Reihen face S/N zur Straße), B Ladenzeile+Wohnen, C Wohnen gemischt, D Gewerbe/Mehrfamilienhaus (58,-118,15×10), E Stadtpark, F Marktzeile; Schrebergärten nördlich; Industrie O (Lagerhallen 150,-95 / 150,-140, Container); Süden Hof+Scheune+Zäune; Wälder SW/O; Felsen Süd.
- Props: Laternen, parkende Autos (`addCar`, Achsen-along), Roller (`addMoped`), Kisten/Fässer.
- **Spawn:** (-75, -35) auf der N-S-Allee, Blick Norden (yaw 0) in die Stadt.

## Gebäude-Bausteine (world.js)
- `buildHouse(scene,cx,cz,w,d,{face:'S'|'N', light, chimney,...})` – 1 Etage; `face` = Türseite; PointLight nur bei `opts.light`.
- `buildShop(...)` – flaches Dach, Schaufenster, Markise, Regale/Theke.
- `buildHouse2(...)` – 2 Etagen: EG h=3.0, Decke slabT=.25 → lvl2=3.25; Treppe 13 Stufen (rise .25, stD .34) entlang Ostwand steigt nach Norden (stZ1 = cz+d/2-t-2.0); Deckenöffnung + Geländer an Westkante; OG-Wände via `buildWallRun({baseY:lvl2})`; Balkon mittig in der Frontfassade (Plattform+3 Brüstungen als Collider, Balkontür b=0/top=2.2); flaches Dach mit Attika. **Eintrag in `house2List`** {cx,cz,w,d,face,stX,stZ1,lvl2} für Tests.
- `buildWarehouse`, Scheune (in build()) – Tor/Openings Südseite.
- Alle Gebäude pushen `{cx,cz,w,d,face}` in `World.buildings` → door_test läuft dynamisch durch alle Türen.
- Pickups: 1 Spot pro Gebäude (Typ rotiert weapon/ammo/health) + 7 Extra-Spots; zu viele Pickups fluten die Karte.

## Tests (immer ausführen!)
```
node tests/smoke_test.js   # ~40 Checks, endet SMOKE_OK  (DOM-Stubs, headless)
node tests/door_test.js    # alle Gebäude begehbar + Treppe rauf + Balkon, endet DOOR_OK
```
- Tests bundlen ALLE JS-Dateien in einen Eval-Scope mit DOM/WebGL-Stubs.
- smoke_test prüft u. a.: Kugel-Blockade (Decke/Wand/Dach stoppen, Balkontür+Sichtlinie frei), Steigungen im Berggürtel (Sample-Ring relativ zu `World.HALF`!), Kontinuität <3 m/2 m.
- door_test: Türseite je Gebäude (`face==='N'` → von Norden starten, yaw=π).

## Bekannte Fallstricke
- Pointer Lock: `requestPointerLock()` kann nach Esc kurz scheitern → Promise-Catch in `Main.lockPointer`.
- Zonen für `heightAt` MÜSSEN vor der Prop-Streuung registriert sein (Reihenfolge in `World.build`).
- Terrain ist KEIN shootTarget (Performance) – Geländetreffer laufen analytisch.
- UI-IDs in index.html sind an `UISys.el` gebunden – DOM nicht blind umbauen.
- `node --check js/*.js` vor jedem Testlauf; Tests aus Projekt-Root starten.
- Raycasts in headless Tests brauchen `scene.updateMatrixWorld(true)` (s.o.).

## Offene Aufgaben / Ideen (nächste Schritte)
0. **Manueller Map-Test:** Alle 4 Kacheln durchklicken (Ladezeit/Performance, besonders Downtown mit ~3300 Kollidern + Türme ersteigen), Dschungel-Nebel, Alpen-Schnee.
1. **MP-Echttest** (zwei Browser): Broker erreichbar? NAT-Durchgang? Gelände-Hitscan-Lücken (Terrain ist kein shootTarget → Schüsse durch Hügel möglich, bewusst offen).
2. Manueller Browser-Spieltest: Viewmodel-Position/-Pose im Spiel prüfen (Referenzbild: Waffe unten rechts), Innenräume durchlaufen.
2. Optional: Hülsen-Auswurf, Gegner können Treppen/Häuser besser nutzen; Innenraum-Beleuchtung drosseln.
3. Optional: Minimap-Legende, Straßen-Namen als HUD-Text, Wetter/Tag-Nacht.