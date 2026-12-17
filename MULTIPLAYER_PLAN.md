# Multiplayer-Plan

## Ausgangslage (Abgleich vom 09.12.2026)

- **GitHub-Repo `kaeptnzursee1910/HTML-Shooter`:** leer – keine Commits, keine Branches.
  Basis ist damit der lokale Stand (`D:\OneDrive\...\HTML-Shooter`), der selbst noch **kein Git-Repo** ist.
- **Vorhandener Multiplayer (`js/net.js`, ~540 Zeilen):**
  - WebRTC-DataChannels, Stern-Topologie (Host leitet an alle Gäste weiter).
  - Signaling wahlweise über öffentliche MQTT-Broker (4-stelliger Raumcode) oder per Copy-&-Paste (ohne Dritte).
  - Protokoll: `st` Zustand (15 Hz), `sh` Schuss, `hi` Trefferbestätigung, `ping/pong`.
  - Treffer werden **beim Opfer** geprüft (Hitscan gegen Welt und eigenen Körper).
  - Avatare: Gegnermodell, umgefärbt, Nametag = zufällige ID; Respawn nach 3 s.

## Lücken im aktuellen Stand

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

## Bewusst nicht in diesem Plan
**Autoritativer Spielserver** (Node.js + WebSocket, z. B. auf Fly.io/Render/VPS): verhindert Cheats und
trägt mehr Spieler, erfordert aber, dass Bewegung/Treffer serverseitig gerechnet werden – deutlich größerer Umbau.
Sinnvoll erst, wenn Ranglisten öffentlich werden oder mehr als ~6 Spieler pro Runde geplant sind.

Lokale `localStorage`-Persistenz ersetzt diesen Server nicht: Fortschritt ist an den Browser des Host-Spielers gebunden und wird nicht zwischen Host-Instanzen oder Geräten geteilt. WebRTC bleibt browser-/NAT-abhängig; die Headless-DataChannel-Tests belegen Protokollzustände, aber keine reale Verbindung über das Internet.

## Offene Entscheidungen
1. Darf ich Phase 0 ausführen (Git-Init, erster Commit, **Push** auf GitHub)?
2. Phase 3 mit Supabase – ja oder vorerst nur TURN?
3. Team-Deathmatch gleich mit oder später?
