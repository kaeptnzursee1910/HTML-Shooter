# PROJECT_STATE.md – Kompakter Kontext-Snapshot

Stand: 2026-12-09d · Projekt: HTML Egoshooter (offline, Three.js r128 lokal) · **Alle Tests grün (SMOKE_OK, DOOR_OK)**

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

## Neu (2026-12-15d): Lag-Kompensation, Wiederverbinden, Host-Wechsel, Uhr-Sync
- **Uhr-Sync**: `netNow()` = Host-Uhr. Gast schätzt Offset aus Pong (`ht` = Host-Zeit, `_clockSample`, nur Messungen mit kleiner Laufzeit); anfangs Ping alle 0,3 s. Reset bei Host-Wechsel.
- **Lag-Kompensation**: Opfer hält Positionsverlauf (`_hist`, 1,2 s). `sh` trägt `ts` (Netzzeit des Schützen); `_rewound(ts)` prüft den Schuss gegen die Position von `jetzt − 2·Laufzeit` (Laufzeit auf `NET_REWIND_MAX` = 175 ms begrenzt, < 8 ms → kein Rückspulen).
- **Wiederverbinden** (Gast): Verbindung weg → gleiche `peerId`, `join(code,0,true)` mit Backoff bis `NET_RECONNECT_TRIES` (12), dann Menü. Host hält Bilanz `NET_AWAY_MS` (30 s) als `away` („(offline)“ in der Rangliste); `bye{away}`; `hello` hebt es auf. Alte hängende Verbindung derselben Kennung wird ersetzt. `leave` = bewusst gegangen → Bilanz sofort weg. Spiel läuft offline lokal weiter (`update` nur noch an `active` gebunden).
- **Host-Wechsel**: Host sendet `roster.o` (Beitrittsreihenfolge). Fällt er aus, übernimmt der Gast mit Rang r nach 2+2r fehlgeschlagenen Versuchen den **gleichen Raumcode** (`_promote`, PeerJS-ID eindeutig → kein Split-Brain über den Vermittler); die anderen verbinden sich über ihr Wiederverbinden dort neu. Alter Host gilt als offline. Grenze: Host mit totem Vermittler-Zugang, aber lebenden Gast-Verbindungen → mögliche Teilung.
- Tests: `peer_test.js` (Uhr, Wiederverbinden, Leave, Host-Wechsel, Aufgeben), `net_test.js` (Lag-Kompensation).

## Neu (2026-12-15c): Netcode – Binärpaket, Dead-Reckoning, Diagnose
- **Binäres `st`-Paket** (31 Byte statt ~113–130 JSON): `_encState/_decState` (Layout im Kommentar), Absender (6 ASCII, `peerId` ist jetzt immer 6 Zeichen), Nr. u16, f32-Position, i16-Winkel, hp u8, Waffen-Index, Geschwindigkeit vx/vz. Host relayt das Paket unverändert (Absender steckt drin). Handler unterscheidet String (JSON) / Binär; `binaryType='arraybuffer'`.
- **Dead-Reckoning** (Sender, `_needSend`): nur senden, wenn Empfänger mit „letzte Position + Geschwindigkeit" > 5 cm danebenläge, Blick > ~0,9°, HP/Waffe anders oder 250 ms Lebenszeichen; max. `NET_STATE_HZ`. **Empfänger** extrapoliert mit `p.vx/vz` bis 350 ms (`_animateAvatar`), Avatare laufen bei Paketverlust weiter.
- **Verlust**: Sequenznummer u16 mit Umlauf, Lücken = verloren (gleitendes Fenster) → `netInfo(id).loss`.
- **Diagnose**: Rangliste (Tab) mit Ping, Weg (direkt/Relay), Verlust je Spieler + Datenrate ↑/↓; Host sendet alle 2 s `roster` (Ping/Weg aller Gäste). Verbindungsprotokoll im MP-Menü (`netLog`, Kopieren-Taste, `NetSys.logNet`).
- Tests: `tests/peer_test.js` deckt Paketformat, Dead-Reckoning, Verlust/Umlauf, Vorhersage, Roster ab.

## Neu (2026-12-15b): Touch-Steuerung
- `js/touch.js` (`TouchSys`, Pointer Events): Joystick links, Look rechts, Tasten; `Main.lockPointer()` ruft im Touch-Modus `TouchSys.engage()` statt Pointer-Lock; Maus-Handler werden bei Touch ignoriert; `moveInput` addiert `TouchSys.mx/mz`; Sprint/Sprung über `Game.keys`. HUD in `body.touch` kompakter. Viewport-Meta ergänzt. Geprüft mit Playwright-Touch-Emulation (Pixel 7), noch nicht auf echtem Gerät.

## Neu (2026-12-15): Netzwerk-Transport auf PeerJS umgestellt (nach Vorbild Horizon Rush)
- MQTT-Signaling und die Einzel-`_pc` (Gast 2 überschrieb Gast 1) sind weg. Jetzt: `vendor/peerjs.min.js`, Peer-ID = `htmlshooter-v1-<Code>`, **eine Verbindung pro Gast**, bis 8 Spieler (`NET_MAX_PLAYERS`), volle Räume bekommen `{t:'full'}`.
- `_wrapConn()` kapselt die PeerJS-Verbindung als dc-Interface → `_wireDataChannel` und Spielprotokoll unverändert. Serialisierung `raw` (Strings).
- Robustheit: Host-Code-Kollision → bis 5 Neuversuche; `_keepAlive` meldet den Host nach Vermittler-Abbruch neu an; Gast-Timeout 20 s + 1 Wiederholung bei `peer-unavailable`; ICE-`failed/closed` beendet die Verbindung; Gast landet bei Hostverlust im MP-Menü.
- ICE: STUN (Google, Metered) + PeerJS-TURN; optional eigener Metered-TURN im MP-Menü (localStorage, nicht im Code). Modi auto/direct/relay.
- Tests: `tests/peer_test.js` (Fake-PeerJS im Speicher: Multi-Gast, Weiterleitung, voll, Abbruch, TURN-Config).
- **Positionsupdates 60 Hz** (`NET_STATE_HZ`) auf **eigenem Kanal**: Gast öffnet nach dem Haupt-Kanal eine zweite PeerJS-Verbindung (`label:'state'`, `reliable:false` = ungeordnet), der Host hängt sie an den Gast (`dc.attachState`). Nur `t:'st'` geht dorthin (mit Sequenznummer `q`, veraltete Pakete werden verworfen); fällt der Kanal aus, läuft `st` über den zuverlässigen. Host-Upload ≈ 60 × Spieler² × ~130 B (8 Spieler ≈ 3,5 Mbit/s).
- Offen: echter Zwei-Geräte-Test (NAT/Mobilfunk). PeerJS erlaubt kein `maxRetransmits:0`; der Kanal ist ungeordnet, aber mit Wiederholung.

## (Historie, 2026-12-09b): Multiplayer P2P (Infrastruktur) – Signaling-Teil überholt, siehe oben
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
## Match-Ablauf (Multiplayer)
- `js/match.js` (`MatchSys`): Warteraum → Countdown (4 s) → Runde → Ergebnis → „Nochmal“/Warteraum. Host-autoritativ, Nachricht `{t:'match'}` mit komplettem Zustand (auch an Nachzügler). Zeiten in Netzzeit.
- Modi: Deathmatch und Team-Deathmatch (ROT/BLAU, Teamfarbe am Avatar, kein Friendly Fire, Teamkürzel in der Rangliste). Ende per Fraglimit (10–50) oder Zeit (3/5/10 min).
- In Lobby/Countdown/Ergebnis: kein Schaden, kein Schießen, keine Bewegung (`MatchSys.frozen()`).
- 2 s Spawn-Schutz nach Respawn (endet beim ersten eigenen Schuss). Faire Spawns: Gegner-Sichtlinie, Blickrichtung, Mindestabstand.
- Host-Wechsel rechnet Start-/Endzeit in die neue Uhr um (`onPromoted`).
