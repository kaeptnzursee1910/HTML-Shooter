# Multiplayer-Plan

## Historischer Ausgangsstand

- Die folgenden Notizen beschreiben den Stand vor dem Multiplayer-Ausbau und sind keine aktuelle Bestandsaufnahme.
- Das damalige GitHub-Repo war leer; Basis war ein lokaler Stand ohne Git-Verlauf.
- Der damalige Multiplayer (`js/net.js`, ~540 Zeilen) verwendete:
  - WebRTC-DataChannels, Stern-Topologie (Host leitet an alle Gäste weiter).
  - Signaling wahlweise über öffentliche MQTT-Broker (4-stelliger Raumcode) oder per Copy-&-Paste (ohne Dritte).
  - Protokoll: `st` Zustand (15 Hz), `sh` Schuss, `hi` Trefferbestätigung, `ping/pong`.
  - Treffer werden **beim Opfer** geprüft (Hitscan gegen Welt und eigenen Körper).
  - Avatare: Gegnermodell, umgefärbt, Nametag = zufällige ID; Respawn nach 3 s.

## Lücken im damaligen Stand

| # | Lücke | Folge |
|---|---|---|
| 1 | **Map wird nicht synchronisiert** | Host und Gast können auf verschiedenen Karten spielen – Kollision/Deckung passen nicht zusammen |
| 2 | Fremde Schüsse sind unsichtbar/lautlos | Kein Tracer, kein Mündungsfeuer, kein Schussgeräusch des Gegners |
| 3 | Keine Kills/Tode/Rangliste | Nur Punkte pro Treffer; kein Kill-Credit, kein Scoreboard, keine Siegbedingung |
| 4 | Avatare statisch | Keine Lauf-/Zielanimation, keine sichtbare Waffe, tote Spieler bleiben stehen |
| 5 | Keine Spielernamen | Nametag zeigt eine Zufalls-ID |
| 6 | Pickups lokal | Jeder sieht eigene Waffen/Munition, Einsammeln wird nicht geteilt |
| 7 | Spawns ignorieren Gegner | Respawn kann direkt vor einem Gegner liegen |
| 8 | Host verlässt das Spiel → alles endet | Kein sauberes Ende, keine Meldung an die Gäste |
| 9 | Nur STUN, kein TURN | Hinter Mobilfunk/strengem NAT kommt oft keine Verbindung zustande |
| 10 | Öffentliche MQTT-Broker | Unzuverlässig, keine Kontrolle, keine Raumliste |
| 11 | Kein automatischer Test für das Netzprotokoll | Regressionen fallen erst im Browser auf |

## Vorgehen

Die folgenden Phasen 0–4 dokumentieren den ursprünglichen Umsetzungsplan. Der aktuelle Protokollstand und die neueren Arbeitsergebnisse stehen im Abschnitt „Aktueller Multiplayer-Stand“ weiter unten.

### Phase 0 – Repo aufsetzen ✅ erledigt
1. `git init` im Projektordner, `.gitignore` (Debug-Dateien `_dbg.js`, `tests/_debug_tower.js`, `.claude/`).
2. Erster Commit = aktueller Stand inkl. der neuen Maps.
3. Push auf `main` des leeren GitHub-Repos.
4. Danach Arbeit auf einem Branch `multiplayer`, Ergebnis als Pull Request.

### Phase 1 – Multiplayer spielbar machen (P2P bleibt) ✅ umgesetzt (Branch `multiplayer`, Test `tests/net_test.js`)
- **Map-Sync:** Host sendet beim Verbinden `{t:'cfg', map, mode, limits}`; Gast lädt dieselbe Map, Map-Wahl ist für Gäste gesperrt.
- **Spielernamen:** Namensfeld im MP-Menü (localStorage), Übertragung per `hello`.
- **Kills & Scoreboard:** Opfer meldet `{t:'kill', by, wid, head}`; alle führen Kills/Tode; Kill-Feed-Einträge; Rangliste auf **Tab**.
- **Fremde Schüsse sichtbar:** Bei `sh` Tracer + Mündungsfeuer am Avatar + räumliches Schussgeräusch (vorhandene Effects/Audio).
- **Avatare:** Laufanimation aus Geschwindigkeit, Waffe in der Hand je `w`, Umfall-Animation bei Tod, ausgeblendet bis Respawn.
- **Spawns:** Respawn-Punkt mit größtem Abstand zu allen Gegnern.

### Phase 2 – Matchablauf
- **Deathmatch** mit Frag- und Zeitlimit, Endbildschirm mit Rangliste, „Nochmal“ startet neue Runde.
- **Team-Deathmatch** (optional): Teamfarben, kein Friendly Fire.
- **Warteraum** vor dem Start (Host sieht verbundene Spieler, startet die Runde).
- **Survival-Zustand hostautoritativ (Open World):** Der Host vergibt und respawnt Ressourcen-Beute, erzwingt Inventarkapazität, simuliert Bedürfnisse/Ausdauer anhand der Spielerbewegungsnachrichten und synchronisiert platzierte Schutzwände; normale Waffen-/Munitions-Pickups bleiben weiterhin lokal.
- **Erweiterter Survival-Zustand (Open World/Grenzland):** Host übernimmt zusätzlich Weltzeit, Queststatus, Loot-Respawn, Fahrzeugposition/-schaden/-treibstoff/-lager sowie Bauzustand und Haltbarkeit. Der Host-Browser kann dieselben Zustände lokal per Seed wiederherstellen; Gäste laden den Host-Zustand und speichern nicht ihre eigene Kopie als Multiplayer-Wahrheit.
- **Host-Abgang:** `bye` an alle, Gäste landen mit Meldung im Menü.

### Phase 3 – Verbindungsaufbau robuster
- **TURN-Server** ergänzen (z. B. Cloudflare Calls TURN oder Open Relay, Gratiskontingent), konfigurierbar.
- **Signaling über Supabase Realtime (Broadcast)** als Alternative zu MQTT, mit **Raumliste/Lobby** (Tabelle `rooms`, Ablauf per Heartbeat).
  Benötigt ein Supabase-Projekt von dir (Gratis-Tarif reicht); der öffentliche *anon key* kommt in eine Konfigdatei.
  MQTT und Copy-&-Paste bleiben als Rückfall erhalten.

### Phase 4 – Tests & Doku
- Headless-Test mit zwei `NetSys`-Instanzen über einen simulierten DataChannel:
  Map-Sync, Treffer → Kill → Scoreboard, Respawn, Pickup-Vergabe.
- README und PROJECT_STATE.md aktualisieren.

## Aktueller Multiplayer-Stand

- **Hostautorität:** Gäste senden Bewegungs-/Fahrzeugabsichten mit Sequenznummern. Der Host simuliert Gast-Actors, prüft Schussrichtung und Treffer gegen Actor und Welt und entscheidet Survival-Aktionen, Ressourcen-Loot, Inventargrenzen, Bauen und Fahrzeugzustand. Normale Waffen-/Munitions-Pickups bleiben weiterhin lokale Spielmechanik.
- **Takt und Reconciliation:** Die Hostsimulation läuft mit festem 30-Hz-Schritt; Zustände werden alle 1/15 s als nummerierte, zeitgestempelte Snapshots übertragen. Gäste verwerfen veraltete Sequenzen, gleichen bestätigte Eingaben ab und interpolieren kleine Positionsabweichungen bzw. korrigieren größere.
- **Kompatibilität und Join:** Protokollversion 2 sowie Welt-/Regelversion 1 werden geprüft. Hostkarte und Seed bestimmen die deterministische Welt. Vollständige Join-/Rejoin-Snapshots enthalten Spieler, Rangliste, Survival-Zustand, Fahrzeuge und gegebenenfalls Koop-Gegner.
- **Verbindung:** Ein Ping läuft alle 2 s; nach 15 s ohne Gastnachricht bereinigt der Host die Verbindung und hält den autoritativen Spielerzustand 30 s für einen Rejoin. Der Gast kann Code-Räume über die Schaltfläche „Erneut verbinden“ erneut betreten; Copy-&-Paste erfordert einen neuen manuellen Signaling-Austausch. STUN/TURN wird über `window.HTMLShooterIceServers` konfiguriert; es gibt keine bereitgestellte TURN-Infrastruktur oder Zugangsdaten.
- **Validierung:** `node tests/net_test.js` simuliert Sequenzen, Verzögerung, Anwendungsnachrichten-Verlust, Snapshot-Korrektur, inkompatible/volle Join-Situationen, Hosttreffer, Loot/Bau/Fahrzeuge, Heartbeat, Disconnect, Rejoin und Ablauf der Grace-Frist. Diese Tests ersetzen keine Browser-/NAT-Prüfung mit zwei bis vier getrennten Geräten; das Verfahren und die Grenzen stehen in `README.md`.

## Weiterhin geltende Grenzen

Der Host ist ein Browser und damit sowohl Vertrauensanker als auch einzelner Fehlerpunkt; es gibt keinen dedizierten, unabhängig autoritativen Spielserver. Der Host kann die Runde beenden, und lokale Persistenz liegt nur in dessen Browser. WebRTC hängt von NAT/Firewall und ICE ab; TURN muss von Betreibern selbst bereitgestellt werden. Öffentliche MQTT-Broker bleiben ein externer Signaling-Abhängigkeitspunkt für Code-Räume. Headless-DataChannel-Tests belegen nicht, dass Verbindungen zwischen beliebigen Internetzugängen funktionieren.
