<img src="printdash/logo.png" alt="3D-PrintDash" height="72">

# 3D-PrintDash

[English](README.md) · **Deutsch**

[![Discord](https://img.shields.io/badge/Discord-Zur%20Community-5865F2?logo=discord&logoColor=white)](https://discord.gg/kBZ86GXGEA)

Ein lokales Dashboard für deine 3D-Drucker. 3D-PrintDash läuft als App (früher „Add-on“) in Home Assistant
oder als Docker-Container und spricht die Drucker direkt in deinem Netzwerk an, ohne Cloud und ohne
Home-Assistant-Integrationen.

> 3D-PrintDash ist ein unabhängiges Open-Source-Projekt und steht in keiner Verbindung zu Bambu Lab,
> Snapmaker, Klipper oder Home Assistant. Produktnamen werden nur verwendet, um zu beschreiben,
> welche Geräte unterstützt werden.
>
> Nicht zu verwechseln mit *3dprintdash.com* (ein 3D-Druck-Service) – das ist ein anderes Produkt.
> Dieses Projekt gibt es nur hier auf GitHub: https://github.com/Freaky-Jay-22/3d-printdash

## Warum 3D-PrintDash?

Wer mehr als einen Drucker hat, kennt das: eine App für den Bambu-Drucker, eine Weboberfläche für den
Klipper-Drucker, eine Tabelle oder Notizen fürs Filament und Home Assistant für die Steckdosen.

3D-PrintDash bringt das zusammen in **einem lokalen Dashboard für deine ganze Druckfarm**:

- **Bambu-Lab- und Klipper-Drucker nebeneinander** – verschiedene Marken, eine Oberfläche
- **Filamentverwaltung eingebaut** – du weisst, welche Spule wo ist und wie viel noch drauf ist, ohne Zusatz-Tool
- **Für Home Assistant gemacht** – läuft als App, öffnet sich in der Seitenleiste, nutzt HA für Benachrichtigungen und Steckdosen
- **Komplett lokal** – kein Cloud-Konto, keine Daten verlassen dein Netzwerk

## Funktionen

- **Übersicht** (kompakt, ausführlich oder Farm, Kartengrösse einstellbar): eine Karte pro Drucker mit Kamera, Status, Fortschritt, Restzeit
  und voraussichtlichem Ende, Schicht, Temperaturen und geladenen Filamenten
- **Detailansicht** (Karte anklicken): alle Kameras gross in vier Ansichten, dazu alle Infos, Steuerung und
  die letzten Drucke, auf Wunsch im Vollbild
- **Kameras:** Druckerkameras und beliebige externe RTSP-/MJPEG-Kameras, die du einem Drucker zuordnen kannst
- **Steuerung:** Pause, Fortsetzen, Stopp, Licht (bei Bambu-Druckern siehe [Steuerung](#steuerung-bei-bambu-druckern))
- **Drucken:** Datei hochladen und starten, bei Bambu-Druckern mit Plattenwahl und AMS-Zuordnung
- **Historie** aller Drucke mit Endbild, Dauer, Filamentverbrauch und Kosten
- **Filament-Verwaltung:** Bestand nach Lagerorten, Marken, Erkennung der geladenen Spulen, optional
  Verbrauch abziehen, Warnung bei knappem Filament, Trockner-Timer, optional mit Spoolman verbunden
- **Wartungserinnerungen** fürs Reinigen und Schmieren pro Drucker
- **Statistik** pro Monat, Drucker und Material, CSV-Export
- **Datensicherung** und Wiederherstellung, Übernahme von einer anderen Installation
- **Benachrichtigungen** mit Kamerabild über die Home-Assistant-App
- **Steckdosen** aus Home Assistant schalten, mit automatischem Ausschalten nach dem Druck
- **Luftfilter** an einer Steckdose oder als Lüfter in Home Assistant: beim Druckstart ein, nach einem Nachlauf aus
- **Zeitraffer** (optional): ein Bild pro Schicht, ein Video in der Historie, intern oder auf einer NAS gespeichert
- **Design**: hell oder dunkel, Akzentfarbe nach Wahl, Markenfarben pro Drucker, auch fürs Handy
- **Räume** (optional): Drucker und Kameras nach Raum gruppieren, auf Wunsch mit Temperatur, Luftfeuchtigkeit, Luftqualität und Sensor-Batterie
- **Druckfarm**: «Platte belegt» bis geräumt, Prüfung des leeren Betts per Kamera, Standort pro Drucker, Knopf «Finden», erneut drucken aus der Historie
- **Als App installieren** auf PC oder Handy
- **Systemauslastung** des Home-Assistant-Rechners (CPU, RAM, Speicher, Temperaturen) unten in der Übersicht
- **Home-Assistant-Integration** (optional, [eigenes Repository](https://github.com/Freaky-Jay-22/3d-printdash-ha-integration)): deine Drucker als Entitäten und vier Dashboard-Karten
- **Deutsch und Englisch**, Währung frei wählbar

## Screenshots

**Übersicht**

![Übersicht](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/overview.jpg)

**Druckerdetails**

![Druckerdetails](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/detail.jpg)

**Filament**

![Filament](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/filament.png)

**Historie**

![Historie](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/history.png)

**Auf dem Handy**

<img src="https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/mobile.jpg" alt="Auf dem Handy" width="420">

<details>
<summary>Weitere Screenshots</summary>

**Übersicht, kompakt**

![Übersicht, kompakt](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/overview-compact.jpg)

**Kameras**

![Kameras](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/cameras.jpg)

**Einstellungen**

![Einstellungen](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/settings.png)

**Zeitraffer**

![Zeitraffer](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/timelapse.gif)

</details>

## Unterstützte Drucker

| Drucker | Verbindung | Hinweise |
|---|---|---|
| **Bambu-Lab-Drucker** | LAN (MQTT, FTPS) | Kamera: Video-Stream bei der X1-, P2- und H2-Serie, Einzelbilder bei P1 und A1. Steuerung siehe unten. |
| **Klipper-Drucker mit Moonraker** | HTTP-API | z. B. Voron, Sovol, Snapmaker U1, Qidi Q2, Elegoo Centauri Carbon mit COSMOS-Firmware (nicht die Original-Firmware). Mehrere Werkzeugköpfe, die Qidi Box, das Creality CFS (gerootete K1-Serie) und AFC-Fächer (z. B. Box Turtle, OpenCreator auf dem Flashforge Creator 5 Pro – experimentell) werden unterstützt. |
| **Creality K1-Serie** | Websocket | Normale Firmware, ohne Root. Status, Temperaturen, Kamera (auch WebRTC oder über Home Assistant), Pause/Stopp, Licht und Historie. Noch kein Datei-Upload. Gerootet mit Moonraker: «Klipper» wählen. |
| **Elegoo Centauri Carbon 2** | LAN (MQTT) oder Home Assistant | Normale Firmware im LAN-Modus oder über die Elegoo-Integration in Home Assistant. Status, Temperaturen, Kamera, CANVAS, Pause/Weiter/Stopp und Licht. Noch kein Datei-Upload. |

**Getestete Drucker**

| Drucker | Firmware / Verbindung | Getestet von |
|---|---|---|
| Bambu Lab X1C | Original, LAN | mir |
| Bambu Lab P1S | Original, LAN | mir |
| Bambu Lab P2S | Original, LAN | einem Nutzer |
| Bambu Lab X2D | Original, LAN (Entwicklermodus), AMS Pro 2 | einem Nutzer |
| Snapmaker U1 | Klipper | mir |
| Qidi Q2 | Klipper (mit Qidi Box) | einem Nutzer |
| Qidi Max 4 | Klipper (Original-Firmware) | einem Nutzer |
| Formbot Troodon 2 Pro (Voron-350-Umbau) | Klipper | einem Nutzer |
| Elegoo Centauri Carbon | COSMOS-Firmware (Klipper) | einem Nutzer |
| Elegoo Centauri Carbon 2 | Original, LAN oder Home Assistant | einem Nutzer |
| Creality K1C | Original, ohne Root | einem Nutzer |
| Creality K1 Max | Klipper (gerootet, mit CFS) | einem Nutzer |
| Flashforge Creator 5 Pro | OpenCreator-Firmware (Klipper, AFC) | einem Nutzer |

Andere Modelle mit derselben Verbindung laufen meist auch. Rückmeldungen sind willkommen.

## Installation

### Als Home-Assistant-App (empfohlen)

[![Repository zu Home Assistant hinzufügen](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FFreaky-Jay-22%2F3d-printdash)

Oder von Hand:

1. In Home Assistant **Einstellungen → Apps → App-Store** öffnen (ältere Versionen: „Add-ons“ statt „Apps“).
2. Oben rechts **⋮ → Repositories** wählen und `https://github.com/Freaky-Jay-22/3d-printdash` hinzufügen.
3. **3D-PrintDash** in der Liste suchen, **Installieren** und danach **Starten**.
4. **In Seitenleiste anzeigen** einschalten.

Geöffnet wird 3D-PrintDash über die Seitenleiste von Home Assistant.

**Direkter Zugriff im Browser** (ohne Home Assistant) ist anfangs ausgeschaltet. So schaltest du ihn ein:
1. In Home Assistant **Einstellungen → Apps → 3D-PrintDash → Konfiguration** öffnen.
2. Unter **Netzwerk** einen Port eintragen (z. B. `8090`), speichern und die App neu starten.
3. `http://<ip-deines-home-assistant>:8090` öffnen und sofort unter **Einstellungen → Allgemein** ein
   Passwort setzen. Solange keines gesetzt ist, zeigt 3D-PrintDash eine Warnung. Siehe [Sicherheit](#sicherheit).

**Updates** zeigt Home Assistant wie bei jeder anderen App an. Deine Einstellungen und Daten bleiben
dabei erhalten. Deinstalliere die App nicht, um sie zu aktualisieren, denn das löscht alle Daten.

### Mit Docker Compose (ohne Home Assistant)

```bash
docker compose up -d
```

Danach ist 3D-PrintDash unter `http://<rechner-ip>:8090` erreichbar. Die Daten liegen im Ordner `./data`.
Für Steckdosen, Sensoren und Benachrichtigungen aus Home Assistant in der `docker-compose.yml`
`HA_URL` (ohne `/api`) und `HA_TOKEN` (langlebiges Zugriffstoken) eintragen.
Um Zeitraffer-Videos auf einer NAS oder einem anderen Laufwerk zu speichern, dieses in der
`docker-compose.yml` unter `/media` einbinden (z. B. `- /mnt/nas/3d-druck:/media`) und in den
Zeitraffer-Einstellungen „Medien-Ordner“ wählen.

### Home Assistant ohne Apps (Container / Core)

Hat deine Home-Assistant-Installation keine Apps (z. B. Home Assistant Container oder Core), startest du
3D-PrintDash wie oben beschrieben mit Docker Compose. In die Seitenleiste von Home Assistant bekommst du
es trotzdem, mit der HACS-Integration [hass_ingress](https://github.com/lovelylain/hass_ingress):

1. **hass_ingress** über HACS installieren und Home Assistant neu starten.
2. Das hier in die `configuration.yaml` eintragen und Home Assistant nochmals neu starten:

```yaml
ingress:
  printdash:
    title: 3D-PrintDash
    icon: mdi:printer-3d
    require_admin: true
    url: http://127.0.0.1:8090
    index: '#overview'
```

   Als Adresse die nehmen, unter der Home Assistant 3D-PrintDash erreicht. `127.0.0.1` passt, wenn beide
   auf demselben Rechner laufen und Home Assistant das Host-Netzwerk nutzt.
3. **3D-PrintDash** erscheint jetzt in der Seitenleiste (wegen `require_admin: true` nur für Admins).

Nutzt du es nur über die Seitenleiste, mach den Port nur auf dem eigenen Rechner erreichbar: In der
`docker-compose.yml` die Port-Zeile auf `- "127.0.0.1:8090:8090"` ändern. Sonst unbedingt in
3D-PrintDash ein Passwort setzen (Einstellungen → Allgemein), denn der Port ist im ganzen Netzwerk offen.
Ist der Port auf `127.0.0.1` beschränkt, lässt sich der Warnbalken «ohne Passwort» ausblenden: in der
`docker-compose.yml` unter `environment:` die Zeile `PRINTDASH_NO_PASSWORD_WARNING=1` ergänzen. Nur machen,
wenn der Port wirklich von keinem anderen Gerät erreichbar ist.

*Danke an den Reddit-Nutzer geo38 für den Tipp.*

## Sicherheit

- Über die Seitenleiste von Home Assistant ist 3D-PrintDash durch deinen Home-Assistant-Login geschützt.
- Für den **direkten Zugriff** über Port 8090 unter **Einstellungen → Allgemein** ein Passwort setzen
  (mindestens 6 Zeichen). Ohne Passwort kann jedes Gerät in deinem Netzwerk Drucke stoppen, Kameras
  ansehen und Steckdosen schalten.
- Nach 5 falschen Passwörtern innert 15 Minuten wird das Gerät für 15 Minuten gesperrt.
- **Den Port nicht im Router nach aussen freigeben.** Für Zugriff von unterwegs eignen sich die
  Home-Assistant-App oder ein VPN (z. B. WireGuard, Tailscale).
- Zugangscodes, Passwörter, Seriennummern und IP-Adressen bleiben auf deinem Gerät und werden im Browser
  nur verdeckt angezeigt (z. B. `192.xx.xx.xx`). Zum Ändern einfach den neuen Wert eintippen.

## Drucker einrichten

Alles unter **Einstellungen** in 3D-PrintDash, danach **Speichern**.

### Bambu-Lab-Drucker

| Feld | Wo finde ich das? |
|---|---|
| IP-Adresse | Am Drucker in den Netzwerk-Einstellungen oder im Router. Am besten im Router eine feste IP vergeben. |
| Seriennummer | Am Drucker in den Geräteinformationen oder in Bambu Studio unter „Gerät“. |
| LAN-Zugangscode | Am Drucker in den Netzwerk-Einstellungen („Access Code“). |

**Kamera:** Am Drucker in den Netzwerk-Einstellungen **„LAN Only Liveview“** einschalten, sonst bleibt
das Bild schwarz. X1/H2 liefern einen Video-Stream, P1/A1 Einzelbilder (etwa 1 pro Sekunde). Das Modell
wird an der Seriennummer erkannt; falls nötig unter „Kamera-Art“ von Hand wählen.

**Dateien zum Drucken:** In Bambu Studio oder OrcaSlicer nach dem Slicen **„Druckplatte geslict
exportieren“** wählen. Eine normale Projektdatei ohne G-Code kann nicht gedruckt werden.

**AMS-Klima:** In den Drucker-Einstellungen unter „AMS-Klima“ die Quelle wählen:
- **Werte vom AMS selbst:** Temperatur und Feuchte direkt vom Drucker (je nach Firmware Feuchte nur als Stufe 1–5).
- **Eigener Sensor (Home Assistant):** z. B. ein separates Thermometer im AMS. Dann werden nur dessen
  Werte angezeigt. Feuchte über dem Grenzwert und Batterie unter 20 % werden rot.

#### Probleme mit der Kamera

Jeder Bambu-Drucker hat die Einstellung **Kamera-Verbindung** (Einstellungen → Drucker → Kamera):

| Einstellung | Wann verwenden |
|---|---|
| **Standard** | Funktioniert bei den meisten Druckern. |
| **Kompatibilitätsmodus** | Die Kamera startet langsam oder hängt nach (z. B. P2S oder ein schwacher Rechner/VM). Ignoriert fehlerhafte Zeitangaben des Druckers, startet schneller, hält die Verbindung 60 s offen statt neu zu verbinden, hält die Verzögerung klein und braucht weniger Rechenleistung (max. 960 px, 5 Bilder pro Sekunde). |

Im Log (Einstellungen → Apps → 3D-PrintDash → Log) steht, wie lange jede Kamera bis zum ersten Bild gebraucht hat.
Bei Video-Kameras folgt nach etwa 30 s zusätzlich eine **Messzeile** (measurement), z. B.
`measurement: 1920x1080 h264, received 15.0 images/s, full image every 10.0 s, timestamp jumps: 0, stream ready after 0.6 s, first image after 7.6 s`.
Ein Bild lässt sich erst anzeigen, wenn der Drucker ein vollständiges Bild schickt. Kommen vollständige
Bilder nur selten, dauert der Kamerastart entsprechend lange. «Timestamp jumps» heisst, dass der Drucker fehlerhafte
Zeitangaben schickt. Dann bleibt das Bild hängen oder startet spät; der Kompatibilitätsmodus ignoriert sie. Bitte diese Zeile bei Kamera-Problemen
mitschicken (sie enthält nichts Persönliches).

#### Steuerung bei Bambu-Druckern

Aktuelle Bambu-Firmware nimmt Steuerbefehle (Pause, Stopp, Licht, Druckstart) von anderen Programmen
nur im **Developer Mode** an. 3D-PrintDash bietet deshalb drei Modi (Einstellungen → Drucker → „Steuerung“):

| Modus | Was geht |
|---|---|
| **Nur überwachen** (Standard) | Status, Kamera, Vorschau, Historie, Benachrichtigungen, Steckdose, Kammerlicht und Datei-Upload. Steuern über Bambu Handy oder Bambu Studio. |
| **Direkt** | Volle Steuerung. Braucht am Drucker **LAN-Only-Modus und Developer Mode**. Die Bambu Handy App und Cloud-Druck funktionieren dann nicht mehr. |
| **Über Home Assistant** | Nutzt die Knöpfe der Bambu-Lab-Integration für Home Assistant (falls installiert). Funktioniert nur, soweit die Firmware das zulässt. |

3D-PrintDash umgeht die Sperre der Firmware bewusst nicht, z. B. durch ausgelesene Schlüssel aus
Bambu-Programmen. Das bleibt auch so.

### Klipper-Drucker (Moonraker)

- **Moonraker-URL:** `http://<ip-des-druckers>:7125`, falls das nicht geht `http://<ip-des-druckers>`.
- **„Verbindung testen“** klicken. Danach werden die gefundenen Licht-Objekte, Temperatursensoren und
  Kameras angeboten.
- **Kamera:** wird aus den Webcam-Einstellungen von Moonraker übernommen. Eine andere Adresse kannst du
  bei „Kamera-URL“ eintragen.
- **Licht:** wird automatisch erkannt. Wird dein Licht über ein Makro geschaltet, bei „Licht an/aus:
  eigener G-Code“ den Makronamen eintragen.
- **Kammertemperatur:** wird automatisch erkannt, wenn ein Sensor „chamber“ o. Ä. heisst, sonst auswählen.
- **Snapmaker U1:** Die Original-Firmware hat keinen Video-Stream. 3D-PrintDash erkennt das und zeigt die
  eingebaute Kamera mit etwa 2 Bildern pro Sekunde. „Kamera-URL“ dafür leer lassen. Filamente pro
  Werkzeugkopf (Material, Farbe, Hersteller) werden angezeigt, sofern der Drucker sie kennt.
- **Automatisches Filamentsystem:** Manche Klipper-Drucker wissen, welche Spule in welchem Fach oder
  Werkzeugkopf steckt. 3D-PrintDash erkennt das selbst (Einstellung «Automatisches Filamentsystem» =
  «Automatisch erkennen») und behandelt es wie ein Bambu-AMS: Die Spulen erscheinen auf der Druckerkarte,
  werden mit dem Bestand abgeglichen und bekommen im Filament-Tab einen eigenen Lagerort (Spulen, die beim
  Ausschalten darin stecken, werden dorthin verschoben). Bisher unterstützt:
  - **Qidi Box** (z. B. Qidi Q2, Firmware 01.01.03 oder neuer), inkl. Temperatur und Feuchtigkeit der Box
  - **Creality CFS** (gerootete K1-Serie mit Moonraker): Material, Farbe, Restmenge, aktives Fach, Temperatur und Feuchtigkeit
  - **Snapmaker U1** (Filament pro Werkzeugkopf)

  Das System lässt sich auch von Hand wählen oder mit «Keines» ausschalten.

### Externe Kameras

Unter **Externe Kameras** eine Adresse eintragen, z. B. `rtsp://benutzer:passwort@192.168.1.50:554/stream1`.
Ordnest du die Kamera einem Drucker zu, erscheint sie zusätzlich auf dessen Karte und wird für
Benachrichtigungen genutzt. Kameras laufen nur, solange jemand zuschaut.

#### Bild drehen und spiegeln

Kameras, die kopfüber oder gedreht montiert sind, lassen sich unter **Einstellungen → Kamerabild drehen
und spiegeln** korrigieren. Das geht für jede Kamera, eingebaut oder extern: um 90°, 180° oder 270°
drehen (im Uhrzeigersinn) und/oder horizontal bzw. vertikal spiegeln. Es gilt auch für
Benachrichtigungsbilder und Zeitraffer. «Automatisch» übernimmt die Einstellung des Druckers: Bei
Klipper-Druckern ist das die Webcam-Einstellung aus Fluidd/Mainsail, das Bild stimmt also ohne Zutun.

### Steckdosen

Hängt ein Drucker an einer schaltbaren Steckdose in Home Assistant, kannst du ihn in 3D-PrintDash ein-
und ausschalten:

- Einstellungen → Drucker → **„Steckdose (Home Assistant)“** wählen (alle `switch.`-, `light.`- und
  `input_boolean.`-Entitäten).
- Optional **„Nach Druckende ausschalten (Min.)“**: Ausgeschaltet wird erst nach Ablauf der Zeit und wenn
  Düse und Bett unter 50 °C sind. Das passiert nur nach einem Druck.
- Während eines Drucks fragt 3D-PrintDash vor dem Ausschalten nach.
- **Stromkosten:** Misst die Steckdose die Energie (kWh), findet 3D-PrintDash ihren Zähler selbst
  («Energiezähler» in den Druckereinstellungen). Den Preis stellst du unter Einstellungen → Preise →
  «Strompreis pro kWh» ein. Verbrauch und Kosten jedes Drucks erscheinen dann in der Historie. Misst die
  Steckdose die Leistung, steht die aktuelle Wattzahl auf der Druckerkarte.

### Luftfilter

Ein externer Luftfilter an einer Steckdose (oder ein Lüfter) in Home Assistant kann den Drucken folgen:

- Einstellungen → Drucker → Weitere Optionen → **Luftfilter**: Steckdose oder Lüfter wählen. Mehrere Drucker können sich einen Filter teilen.
- Er geht beim Druckstart an und nach einem Nachlauf aus: nach festen Minuten, je nach Filament
  (Minuten pro Material unter **Einstellungen → Allgemein → Luftfilter**) oder nie.
- Der Knopf **Luftfilter** auf der Druckerkarte schaltet ihn von Hand und zeigt die Restzeit.
- Auf Wunsch wird sein Strom zu den Druckkosten gerechnet: von der Steckdose gemessen oder aus den eingegebenen Watt.
- Benachrichtigungen: wenn er ausgeht (optional) und wenn er sich nicht schalten lässt.
- Auf Wunsch eine Erinnerung an den Filterwechsel, nach Betriebsstunden und/oder Tagen (ab Werk aus). Ein gemeinsamer Filter wird einmal gezählt.

## Filament

### Lagerorte und Bestand

- **Lagerorte** frei anlegen (z. B. Regal, AMS, Schrank, Keller): **+ Lagerort**, über ⚙ umbenennen,
  sortieren oder löschen. Beim Löschen wählst du, wohin die Spulen kommen.
- Pro Lagerort optional Sensoren aus Home Assistant für Temperatur, Feuchte und Batterie, mit
  Feuchte-Grenzwert.
- **AMS als Lagerort:** Bei einem Bambu-Drucker **„AMS vorhanden“** ankreuzen (Einstellungen → Drucker).
  Der Lagerort „AMS – <Drucker>“ entsteht automatisch. Beim Ausschalten des Druckers (offline oder
  Steckdose aus) wandern die im AMS erkannten Spulen dorthin, von mehreren gleichen Spulen nur die
  geladene Anzahl. Jede geparkte Spule merkt sich ihre Herkunft („↩ aus Lager“). Nimmst du sie bei
  laufendem Drucker heraus, kommt sie automatisch dorthin zurück.
- **Externe Spule als Lagerort:** Jeder Bambu-Drucker (und eine Qidi Box mit Spule am externen Halter)
  bekommt zusätzlich den Lagerort „<Drucker> (extern)“. Die Spule am externen Halter wird beim Ausschalten
  des Druckers genauso dorthin geparkt.
- **Spulen** mit Marke, Material, Farbe, Anzahl und Zustand (neu / angefangen, optional Restgewicht).
  Oben stehen Anzahl, Gesamtmenge und Warenwert. Mit **„→ …“** verschiebst du Spulen an einen anderen Ort;
  hat ein Eintrag mehrere Spulen, wählst du, wie viele mitgehen.
- **Marken** (Unter-Reiter): Spulengewicht, Materialien und Farben pro Marke. Beim Erfassen von Filament
  stehen sie dann als Auswahl bereit.

### Erkennung der Spulen im Drucker

Ganz oben zeigt 3D-PrintDash, welche Spulen gerade in den Druckern stecken. Diese Spulen werden aus ihrem
Lagerort dorthin „verschoben“ und kommen beim Entladen automatisch zurück. Dein gespeicherter Bestand
ändert sich dabei nicht.

So findet 3D-PrintDash die passende Spule aus deinem Bestand:

1. **Von Hand zugeordnet:** hat immer Vorrang und gilt, bis eine andere Spule eingelegt wird.
2. **Kennung:** Melden Drucker und Bestand dieselbe Kennung (z. B. RFID-Chip der Spule), ist die Zuordnung eindeutig.
3. **Material und Farbe:** Sonst wird die Spule mit passendem Material und der ähnlichsten Farbe genommen.
   Varianten zählen zur selben Grundsorte (z. B. PLA und PLA Matte, PETG und PETG-CF), weil viele Drucker
   nur die Grundsorte melden.

Jede Spule wird höchstens so oft zugeordnet, wie sie im Bestand vorhanden ist. Unbekannte Spulen
übernimmst du mit **„Erfassen“** in den Bestand.

### Verbrauch und knappes Filament

- **Verbrauch abziehen** (Einstellungen → Filament, standardmässig aus): Nach jedem Druck werden die
  Gramm laut Slicer von den Spulen abgezogen, die während des Drucks aktiv waren (bei Abbruch anteilig).
  Eine neue Spule wird zu „angefangen“, von mehreren gleichen wird eine abgespalten. In der Historie
  steht, wovon wie viel abgezogen wurde.
- **Knappes Filament:** Angefangene Spulen unter einem einstellbaren Gewicht (Standard 100 g) werden als
  „knapp“ markiert, dazu kommt eine Benachrichtigung (abschaltbar).
- **Prüfung vor dem Druck** (standardmässig an): Der Druckdialog zeigt, ob das Filament auf der gewählten
  Spule reicht, samt automatischer Ersatzspule bei Bambu Lab, Snapmaker U1 und AFC. Nur ein Hinweis, drucken
  kannst du immer.

### Spoolman (optional)

Nutzt du schon [Spoolman](https://github.com/Donkie/Spoolman)? Verbinde es unter Einstellungen → Filament &
Preise → „Filamentbestand führen in“ und trag die Adresse ein (z. B. `http://192.168.1.10:7912`):

- **3D-PrintDash** (Standard): eigener Bestand, Spoolman wird nicht genutzt.
- **Abgleich mit Spoolman:** Beide Bestände bleiben gleich. Spulen aus Spoolman erscheinen hier, neue
  Spulen von hier kommen nach Spoolman, ebenso Verschieben und Ändern, und der Verbrauch nach jedem Druck
  wird in Spoolman abgezogen. Spulen, die es nur hier gibt, kannst du einmalig nach Spoolman übertragen
  oder durch den Bestand aus Spoolman ersetzen. Meldet Moonraker schon an Spoolman, schalte die Meldung
  für Klipper-Drucker aus, sonst wird doppelt abgezogen.
- **Spoolman (nur anzeigen):** Die Spulen kommen aus Spoolman und werden nur angezeigt. 3D-PrintDash zieht
  nichts ab. Dein eigener Bestand bleibt gespeichert, falls du zurückwechselst.

In beiden Spoolman-Modi werden die Marken (mit Materialien, Farben und Spulengewicht) aus Spoolman übernommen.
Unter „Preise“ wählst du, ob die Materialpreise aus Spoolman kommen oder in 3D-PrintDash festgelegt werden.

### Trockner

Bis zu 4 Trockner mit Timer: Spulen aus dem Bestand einlegen, Dauer und optional Temperatur wählen
(3D-PrintDash schlägt Richtwerte je Material vor, die Angaben des Herstellers haben Vorrang). Ist die Zeit
um, kommt eine Benachrichtigung, und die Spulen kehren als „getrocknet“ markiert an ihren Ort zurück.
Der Timer läuft auch weiter, wenn der Browser geschlossen ist.

## Vorschau, Verbrauch und Kosten

- **Vorschaubild** des Teils auf der Karte und in der Historie. Es kommt aus der Druckdatei, bei
  Bambu-Druckern holt 3D-PrintDash die Datei dafür vom Drucker.
- **Filamentverbrauch** laut Slicer pro Druck in Gramm und Metern, bei abgebrochenen Drucken anteilig.
  Bei Bambu-Druckern wählst du, woher der Verbrauch kommt (Einstellungen → Drucker → «Filamentverbrauch
  ermitteln über»):
  - **Druckdatei auf der SD-Karte** (am genauesten, pro Material): geht nur mit SD-Karte im Drucker, bei
    Drucken über die Bambu-Cloud nur, wenn der Drucker die Datei dort ablegt.
  - **Home Assistant:** Sensor «Gewicht des Drucks» der Bambu-Lab-Integration im Cloud-Modus (pro AMS-Fach),
    auch für Cloud-Drucke.
  - **AMS-Füllstand:** die Abnahme des AMS-Füllstands in Prozent, umgerechnet in Gramm. Geht ohne SD-Karte
    und Integration, aber nur mit Bambu-Spulen und grob (1 % ≈ 10 g bei 1-kg-Spulen).
  - **Automatisch** (Standard): Druckdatei, sonst Home Assistant, sonst AMS-Füllstand.

  Klipper-Drucker melden das tatsächlich extrudierte Filament. 3D-PrintDash verwendet es bei abgebrochenen
  Drucken und wenn der Slicer kein Gewicht in die Datei geschrieben hat.
- **Kosten:** unter Einstellungen → **Preise** einen Preis pro kg je Material. Varianten wie
  „PLA Basic“ zählen zum Grundmaterial, alles Unbekannte zum Standardpreis. Ein Material, das du unter
  Filament → Marken neu erfasst, erscheint dort automatisch (mit dem bisher verwendeten Preis);
  „Aus Marken übernehmen“ ergänzt die Materialien älterer Marken.
- **Firmware-Versionen** in der Detailansicht, soweit der Drucker sie meldet.

## Wartung

Pro Drucker (Einstellungen → Drucker → „Wartung“): **Reinigen** und **Schmieren** nach Druckstunden
und/oder Tagen (0 = aus; Vorgabe 100 h bzw. 300 h). Die Druckstunden kommen aus der Historie. Die
Detailansicht zeigt den Fortschritt mit einem Knopf **„Erledigt“**; ist etwas fällig, erscheint ein
Hinweis auf der Karte und eine Benachrichtigung. Für den Filter im Drucker lässt sich die gleiche Erinnerung einschalten.

## Historie, Statistik und CSV

Die Historie listet jeden Druck. **📊 Statistik** zeigt die Druckzeit pro Monat (letzte 12 Monate) und
Tabellen pro Drucker und Material; **⬇ CSV** lädt alle Drucke für Excel o. Ä. herunter. Der
Drucker-Filter gilt für beides.

## Datensicherung

Unter **Einstellungen → Datensicherung**:
- **Backup herunterladen:** Einstellungen, Filamentbestand, Wartung und Historie mit Bildern als
  Zip-Datei. Sie enthält Zugangscodes, also sicher aufbewahren.
- **Backup wiederherstellen:** ersetzt alle Daten; der aktuelle Stand wird vorher automatisch gesichert
  (in `/data/backups`).
- **Von anderer Installation übernehmen:** Adresse (z. B. `http://192.168.1.10:8090`) und Passwort einer
  laufenden Installation eingeben, z. B. einer älteren Version, und alle Daten übers Netzwerk holen.
  Zugangscodes werden nicht übertragen; du bekommst eine Liste, was neu einzutragen ist.

## Zeitraffer

3D-PrintDash kann von jedem Druck einen Zeitraffer aufnehmen: ein Kamerabild pro Schicht (alle 30 s bei
Druckern, die keine Schichten melden), am Ende als MP4-Video. Ansehen oder herunterladen in der
**Historie** mit 🎞 (im Video-Fenster gibt es auch Knöpfe zum Herunterladen und Löschen). Unter
**Einstellungen → Zeitraffer → „Videos verwalten“** siehst du alle Videos mit Grösse und kannst sie
abspielen, herunterladen oder löschen.

1. Pro Drucker einschalten unter **Einstellungen → Drucker → „Zeitraffer aufnehmen“**. Optional wählen,
   welche Kamera verwendet wird, z. B. eine externe Kamera mit besserem Blickwinkel. Das funktioniert in
   jedem Steuerungsmodus, auch wenn der Druck in Bambu Studio oder der Bambu Handy App gestartet wurde.
   Ohne Häkchen kannst du trotzdem einzelne Drucke aufnehmen: während des Drucks auf der Druckerkarte
   **„🎞 Zeitraffer starten“** drücken (und genauso wieder stoppen).
2. Unter **Einstellungen → Zeitraffer** festlegen, wo die Videos gespeichert werden:
   - **Intern** – bei 3D-PrintDash
   - **Medien-Ordner (/media)** – z. B. eine NAS oder USB-Festplatte. In Home Assistant unter
     **Einstellungen → System → Speicher → „Netzwerkspeicher hinzufügen“** die Freigabe mit der Verwendung
     **„Medien“** einbinden und ihren Namen als Unterordner eintragen (z. B. `NAS/3d-druck`). Die Videos
     erscheinen dann auch im Medienbrowser von Home Assistant.
   - **Freigabe-Ordner (/share)** – gleich, mit der Verwendung „Freigabe“
3. Videos, die älter als die eingestellte Anzahl Tage sind, werden automatisch gelöscht (0 = nie). In den
   Einstellungen siehst du, wohin die Videos gehen und wie viel Platz noch frei ist.

Ist der gewählte Ordner nicht erreichbar (z. B. NAS ausgeschaltet), wird das Video intern gespeichert.
Videos bei 3D-PrintDash sind nicht Teil der Datensicherung.

**Auf einer USB-Festplatte speichern:** Home Assistant OS kann eine USB-Festplatte nicht direkt als
Medien-Ordner verwenden, nur Netzwerkspeicher. Schliesse die USB-Festplatte darum am Router oder an der
NAS an (die meisten Router und NAS geben sie im Netzwerk frei), binde diese Freigabe in Home Assistant als
Netzwerkspeicher mit der Verwendung „Medien“ ein und wähle in 3D-PrintDash „Medien-Ordner“. Bei Docker
die USB-Festplatte einfach unter `/media` einhängen.

## Design

Unter **Einstellungen → Allgemein → Design** wählst du hell, dunkel oder automatisch (wie das Gerät) und
eine Akzentfarbe für Knöpfe und Fortschrittsbalken. Die Änderung siehst du sofort als Vorschau.

## Räume und Raumklima

Unter **Einstellungen → Allgemein → Räume und Raumklima → + Raum** legst du die Räume an, in denen deine Drucker stehen.
Beim Drucker wählst du den Raum: Übersicht, Farm-Ansicht und Kameras werden dann nach Raum gruppiert
(Knopf «Räume» oben). Auf Wunsch wählst du Sensoren aus Home Assistant, z. B. einen Luftqualitäts-Sensor.
Die Werte erscheinen beim Raum. Jeder Sensor ist optional:

| Sensor | Gelb | Rot |
|---|---|---|
| Temperatur | – | über deinem Grenzwert (standardmässig aus) |
| Luftfeuchtigkeit | – | über 60 % |
| Luftqualität: VOC | ab 250 ppb | ab 2000 ppb |
| Luftqualität: CO₂ | ab 1000 ppm | ab 1500 ppm |
| Luftqualität: Feinstaub PM2.5 | ab 15 µg/m³ | ab 35 µg/m³ |
| Luftdruck | – | – |
| Batterie | – | unter 20 % |

Alle Grenzwerte lassen sich unter **Grenzwerte** ändern. Mehrere Räume sind möglich.

## Druckfarm

- **Platte belegt:** Nach jedem Druck zeigt die Karte «Platte belegt – bitte räumen», bis du «Geräumt» drückst.
  Abschalten unter **Einstellungen → Allgemein**.
- **Leeres Bett (experimentell):** In der Detailansicht des Druckers unter **Farm** mit leerer Platte und eingeschaltetem Licht
  «Leeres Bett einlernen» drücken. Nach einem Druck prüft die Kamera dann alle 30 Sekunden, ob die Platte
  wieder leer ist, und setzt «Platte belegt» selbst zurück.
- **Standort:** In den Einstellungen des Druckers lassen sich Regal, Ebene (von unten) und Platz (von links) eintragen.
- **Finden:** Der Knopf «Finden» in der Detailansicht lässt das Licht des Druckers einige Male blinken.
- **Erneut drucken:** In der Historie startet «Erneut drucken» einen fertigen Druck noch einmal – bei
  Klipper-Druckern und bei Bambu-Lab-Druckern, solange die Datei noch auf dem Drucker liegt.

## Als App installieren

Unter **Einstellungen → Allgemein → Als App installieren** stehen die Schritte für Chrome, Edge und Android.
3D-PrintDash öffnet sich dann im eigenen Fenster oder vom Startbildschirm. Das geht über die direkte Adresse
`http://<ip>:<port>`.

## Home-Assistant-Integration und Karten

Optional: Die [3D-PrintDash-Integration](https://github.com/Freaky-Jay-22/3d-printdash-ha-integration) bringt deine Drucker als Geräte und Entitäten in Home Assistant
(Status, Fortschritt, Temperaturen, Filament, Kameras, Knöpfe, Ereignis «Druck» für Automationen) und liefert
vier Dashboard-Karten: **Drucker**, **Filament**, **Druckerliste** und **Farm**. Installation über den Marketplace.
Unter Home Assistant OS wird sie automatisch gefunden. Für Docker oder einen anderen Rechner den Schlüssel aus
**Einstellungen → Über → Home-Assistant-Integration** eintragen.

## Benachrichtigungen

Unter **Einstellungen → Benachrichtigungen** einen notify-Dienst von Home Assistant wählen (z. B. die
Companion-App auf dem Handy) und mit **„Speichern & Test senden“** prüfen. Das Kamerabild wird mitgeschickt.

Auswählbar: Fehler und Warnungen, Druck fertig, abgebrochen, pausiert, Trockner fertig, Filament knapp,
Wartung fällig, Meldungen am Druckerdisplay (Klipper).

## Sprache und Währung

- **Sprache:** Deutsch oder Englisch unter Einstellungen → Allgemein. „Automatisch“ nimmt die
  Browsersprache. Gilt auch für Benachrichtigungen.
- **Währung:** unter Einstellungen → Preise. „Automatisch“ wählt sie nach dem Land deines
  Browsers (z. B. Schweiz → CHF, Deutschland → EUR).

## Daten

Alles liegt im Datenordner der App (`/data`): `config.json` (Einstellungen), `filament.json` (Bestand),
`maintenance.json` (Wartung), `history.db` (Historie), `snapshots/` (Bilder) und `backups/` (automatische
Sicherungen vor einer Wiederherstellung).

## Mitmachen

Fehler und Ideen gerne als [Issue](https://github.com/Freaky-Jay-22/3d-printdash/issues). Weitere Sprachen
lassen sich über `printdash/app/static/lang/` und `printdash/app/i18n.py` ergänzen.

Fragen, Hilfe oder Lust, neue Drucker zu testen? Komm auf den [Discord-Server](https://discord.gg/kBZ86GXGEA).

## Lizenz

[MIT](LICENSE)
