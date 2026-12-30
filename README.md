# Quizarena

Quiz-App für Spieleabende: Intro-Show, Vorrundenspiele, Finale mit Vorsprung, Handys als Antwortgeräte und Buzzer,
Spielleiter-Steuerung per Handy.

Online: https://maybastian1012.github.io/quizarena/

## Aufbau

| Datei | Zweck |
|---|---|
| `index.html` | Laptop/TV: Übersicht, Editor, Spielleiter-Bildschirm |
| `play.html` | Handy: Rollenwahl, Mitspielen oder Spielleiter (per QR-Code) |
| `js/model.js` | Datenmodell, Fragetypen, Beispielquizze, Prüfung vor dem Start |
| `js/editor.js` | Editor (Spiele-Liste links, Fragen rechts, Vorschau) |
| `js/excel.js` | Excel-Import und Excel-Vorlage |
| `js/host.js` | Spielablauf, Wertung, Joker, Buzzer, Intro, Statistik (TV) |
| `js/gm.js` | Spielleiter-Ansicht auf dem Handy (Reiter Live/Ablauf/Punkte/Mehr) |
| `js/player.js` | Handy der Mitspieler |
| `js/net.js` | Verbindung über WebRTC (PeerJS) |
| `js/store.js`, `js/media.js` | Speicherung im Browser, Mediendateien |
| `js/sfx.js`, `js/ui.js` | Töne, Hilfsfunktionen |
| `serve.ps1` | Lokaler Testserver |
| `test.html` | Nur lokal: TV + zwei Handys + Spielleiter in einem Fenster (nicht hochladen) |

## Lokal testen

```
powershell -ExecutionPolicy Bypass -File serve.ps1
```

Dann http://localhost:8765 öffnen. Testansicht: http://localhost:8765/test.html?code=CODE&layout=gm

## Ablauf eines Abends

Lobby (QR-Code, Selfie freiwillig) → Intro (Titel, Spieler einzeln vorgestellt) → Generalprobe (alle tippen „Bereit“)
→ Spieltafel → Spiele (Ankündigung, Fragen, Spielende, Zwischenstand) → Finale → Statistik → Siegerehrung

## Spielleiter-Handy

- Denselben QR-Code scannen → „Spielleiter“ → Passwort `12345` (Schutz gegen versehentliches Einloggen, kein echter Zugriffsschutz)
- **Live:** Hauptknopf, aktuelle Frage mit Lösung, Notiz, Antworten, Richtig/Falsch beim Buzzern, Freitext abhaken
- **Ablauf:** alle Spiele und Fragen, zu einer Frage springen (▶) oder eine gewertete wiederholen (↻, ersetzt die alte Wertung), Spiel (neu) starten
- **Punkte:** Punkte, Richtige, Finalwerte korrigieren, Joker zurückgeben, Spieler entfernen
- **Mehr:** Pause, +10 s, Antworten schließen, Überspringen, Rückgängig, Ton, Intro überspringen, QR-Code am TV
- Solange ein Spielleiter-Handy verbunden ist, blendet der TV seine Steuerleiste aus (Maus bewegen oder H)

## Zeit

- Fragen laufen ohne Zeitlimit. „Timer starten“ (Taste T) gibt noch 30 Sekunden, danach sind die Antworten zu; „+10 s“ verlängert
- Jahreszahl: „Zeitstrahl starten“ (Taste S) lässt den Spielraum wachsen, der Timer ist ein eigener Knopf
- Eigene Zeiten haben nur Runden (Timer) und „Bild aufdecken“ (bis das Bild scharf ist); Hinweise erscheinen weiter von selbst

## Gleichstand

- In einem Spiel: jeder Gleichplatzierte bekommt 1 Punkt, ohne Stechfrage; Verdoppeln wirkt nur bei einem Sieg
- Manuelles Spiel: mehrere Sieger antippen = Gleichstand
- Finale und Gesamtwertung: Stechfrage oder Sieger per Knopf festlegen

## Fragetypen

- Multiple Choice, Wahr/Falsch (antippen, dann bestätigen), Schätzfrage (Zahlenstrahl bei der Auflösung)
- Reihenfolge (zählt nur komplett richtig), Buzzer (falsch = −1, Frage vorbei)
- Hinweis-Raten: Hinweise erscheinen nacheinander; per Buzzer oder Freitext (falsch gebuzzert = für diese Frage raus)
- Bild aufdecken: Bild wird von verpixelt zu scharf; per Buzzer oder Freitext
- Freitext: alle tippen, Vorschlag automatisch (Tippfehler-tolerant), Spielleiter hakt ab
- Höher oder tiefer: Startwert bekannt, mehr oder weniger?
- Jahreszahl (Buzzer): erst zählt nur das exakte Jahr, nach „Zeitstrahl starten“ wächst der Spielraum; wer buzzert, hat 20 s zum Eintippen; exakt = 2 Punkte, falsch = für diese Frage raus
- Song erkennen: Interpret und Titel getrennt, je 1 Punkt; Spielleiter hakt beides einzeln ab (Musik läuft extern, z. B. Spotify)
- Runde: für Best-of-Spiele ohne Handy, Spielleiter tippt den Rundensieger an; „Spiel schon entschieden“ beendet vorzeitig
- Fragetyp lässt sich im Editor nachträglich ändern, Bilder lassen sich mit Strg+V einfügen
- Jede Frage: Bild, Video/Audio (mit Start/Ende) oder YouTube-Link, Moderationsnotiz

## Joker (Anzahl pro Abend beim Einrichten)

⚡ Spiel verdoppeln · 🕵 Antwort klauen · 🚫 Gegner sperren · ✌ Frage doppelt · ½ 50:50 · ⏱ Zusatzzeit (+10 s)

- Alle Joker sind verdeckt: nur das eigene Handy und der Spielleiter sehen sie, der TV zeigt sie erst bei der Auflösung (Verdoppeln am Spielende)
- Klauen und Sperren gehen nicht bei Buzzer-Fragen; Klauen, Sperren und Frage doppelt nur in der Vorrunde, je Team höchstens einer pro Frage
- Frage wiederholen, überspringen oder Rückgängig gibt eingesetzte Joker zurück

## Excel

Startseite → „Excel-Vorlage“ herunterladen, ausfüllen, „Aus Excel“ importieren (oder im Editor unter „Allgemein“ ergänzen).
Die Vorlage enthält ein Blatt „Anleitung“ mit allen Spalten.

## Tasten am Laptop

Leertaste/Enter = nächster Schritt · R/X = Buzzer richtig/falsch · Strg+Z = Rückgängig · M = Ton · F = Vollbild · H = Leiste
