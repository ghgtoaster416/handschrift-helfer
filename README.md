# Goodnotes Helfer

_Privates Hilfsprogramm – nicht von Goodnotes Ltd. „Goodnotes“ ist eine Marke von Goodnotes Ltd._

Text (z.B. eine Antwort von Claude) einfügen → er wird in **deiner eigenen Handschrift** geschrieben:
als **GoodNotes-Datei mit echter Tinte** (radieren, Lasso, umfärben), als PDF oder als PNG.

**App öffnen:** https://ghgtoaster416.github.io/handschrift-helfer/ – am iPad in Safari (der Kurzbefehl öffnet ebenfalls Safari;
ein Home-Bildschirm-Symbol hätte einen getrennten Speicher ohne deine Handschrift).

- Läuft komplett im Browser (Safari auf dem iPad), auch offline nach dem ersten Besuch.
- Deine Handschrift bleibt auf deinem Gerät (IndexedDB). Sicherung über „Handschrift → Sichern“.
- Mehrere Handschriften pro Gerät (z.B. für Freunde).
- Formeln wie von Hand (Brüche, Wurzeln, Gleichungssysteme, Matrizen, Integrale, `\ce{}`), Tabellen in vier Stilen,
  Mindmaps; „Als Tabelle“ / „Als Mindmap“ baut beides aus normalem Text.

## Zugang (Zugangscodes)

Die App ist privat: Sie öffnet sich nur auf dem **Master-Gerät** und mit einem **Zugangscode** vom Master.
Codes sind mit dem Schlüssel des Master-Geräts signiert (ECDSA P-256, WebCrypto; der private Schlüssel bleibt auf dem Gerät).
Was gilt, steht in [`src/access/config.ts`](src/access/config.ts):

- `masters`: Master-Kennungen. Ein neues Master-Gerät richtet der Besitzer über den versteckten Link
  `…/handschrift-helfer/#besitzer` ein; Freunde sehen auf dem Sperrbildschirm nur das Code-Feld.
- `generation`: um 1 erhöhen = alle bisherigen Codes ungültig
- `revoked`: gesperrte Code-IDs (stehen in der Code-Liste des Masters)

Ehrlicher Hinweis: Das ist eine Sperre für eine statische Seite ohne Server. Sie hält normale Nutzer zuverlässig fern,
aber wer programmieren kann, kann sie im Browser umgehen.

## Entwicklung

```powershell
npm install
npm run dev        # http://localhost:5173
npm test           # Unit-Tests
npm run build      # fertige Version in dist/
npm run phase0     # GoodNotes-Testdateien in phase0/ (zum Prüfen auf dem iPad)
```

Aufbau:

- `src/core/` – reine Logik ohne Browser (Text erkennen, Layout, Papier, Stifte, Export .goodnotes/PDF)
- `src/capture/` – Einrichtung der Handschrift (Apple Pencil)
- `src/ui/` – Oberfläche
- `src/storage/` – Speicher auf dem Gerät
- `tools/` – Entwickler-Skripte (Demo-Schrift, Testdateien, Icons)

## GoodNotes-Format

Das `.goodnotes`-Format ist nicht offiziell dokumentiert. Der Writer in `src/core/export/goodnotes.ts`
folgt öffentlichen Reverse-Engineering-Notizen. Er wird mit den GoodNotes-Versionen geprüft, die wir selbst testen.

## Danke / Lizenzen

- **InkLift** (MIT) – Aufbau des Kugelschreiber-Strichs („tpl“) und des Journals.
- **inkterop** (MIT, Doku CC BY) – Formatbeschreibung.
- **parser-for-goodnotes** von Kaih1825 (MIT) – Beispieldateien zum Abgleich.
- **EMS Readability** aus „hersheytext“ (SIL Open Font License 1.1, siehe `LICENSES/OFL-1.1-demo-font.txt`) – Demo-Schrift, bis die eigene Handschrift eingerichtet ist.
- **pdf-lib** (MIT), **fflate** (MIT), **React** (MIT).

GoodNotes ist eine Marke der Goodnotes Limited. Dieses Projekt ist nicht mit GoodNotes verbunden.
