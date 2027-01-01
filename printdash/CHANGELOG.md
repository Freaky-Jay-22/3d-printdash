# Changelog

## 0.4.5

**English**
- New: filament check – the print dialog shows whether the chosen spool has enough filament (can be switched off)
- New: optional reminder to change the air filter, by running hours or days. Also available for the filter inside the printer
- New: messages from the printer display as notification (Klipper, optional)
- Fixed: unsaved settings were lost when switching apps, and "Set password" now opens the right place

**Deutsch**
- Neu: Filament-Check – der Druckdialog zeigt, ob das Filament auf der gewählten Spule reicht (abschaltbar)
- Neu: Erinnerung an den Filterwechsel nach Betriebsstunden oder Tagen (freiwillig), auch für den Filter im Drucker
- Neu: Meldungen vom Druckerdisplay als Benachrichtigung (Klipper, optional)
- Behoben: Nicht gespeicherte Einstellungen gingen beim App-Wechsel verloren, und «Passwort setzen» öffnet jetzt die richtige Stelle

## 0.4.4

**English**
- Fixed: P2S and X2D no longer show a false error after switching on

**Deutsch**
- Behoben: P2S und X2D zeigen nach dem Einschalten keinen falschen Fehler mehr

## 0.4.3

**English**
- New: air filter – switches a plug or fan in Home Assistant on when a print starts and off after a run-on time, fixed or depending on the filament
- New: Creality CFS on rooted K1 printers (Klipper / Moonraker)
- Improved: names like "Hyper PLA" now use the PLA price
- Fixed: a Klipper printer could stay offline after switching it on until the app was restarted

**Deutsch**
- Neu: Luftfilter – schaltet eine Steckdose oder einen Lüfter in Home Assistant beim Druckstart ein und nach einem Nachlauf aus, fest oder je nach Filament
- Neu: Creality CFS bei gerooteten K1-Druckern (Klipper / Moonraker)
- Verbessert: Namen wie «Hyper PLA» nehmen jetzt den PLA-Preis
- Behoben: Ein Klipper-Drucker konnte nach dem Einschalten offline bleiben, bis die App neu gestartet wurde

## 0.4.2

**English**
- New: rooms – group the overview, farm view and cameras by room (sensors now optional)
- New: "plate busy" after each print until you press "Cleared"
- New (experimental): learn the empty bed – the camera notices by itself when the plate has been cleared
- New: print again from the history (Klipper, Bambu Lab if the file is still on the printer)
- New: location per printer (shelf, level, slot) and a "Find" button that makes the light blink
- New: install 3D-PrintDash as an app on the PC or phone

**Deutsch**
- Neu: Räume – Übersicht, Farm-Ansicht und Kameras nach Raum gruppieren (Sensoren jetzt optional)
- Neu: «Platte belegt» nach jedem Druck, bis du «Geräumt» drückst
- Neu (experimentell): Leeres Bett einlernen – die Kamera erkennt selbst, wann die Platte geräumt ist
- Neu: Erneut drucken aus der Historie (Klipper, Bambu Lab solange die Datei noch auf dem Drucker liegt)
- Neu: Standort pro Drucker (Regal, Ebene, Platz) und Knopf «Finden», der das Licht blinken lässt
- Neu: 3D-PrintDash als App auf PC oder Handy installieren

## 0.4.1

**English**
- Fixed: the page could freeze when switching off a printer or adding a storage location (own dialogs instead of the browser's)
- Fixed: AFC lane names shown as ['T0']
- New tested printers: Bambu Lab X2D, Qidi Max 4, Formbot Troodon 2 Pro (Voron 350)

**Deutsch**
- Behoben: Die Seite konnte beim Ausschalten eines Druckers oder beim Anlegen eines Lagerorts einfrieren (eigene Fenster statt der des Browsers)
- Behoben: AFC-Fachnamen wurden als ['T0'] angezeigt
- Neu getestete Drucker: Bambu Lab X2D, Qidi Max 4, Formbot Troodon 2 Pro (Voron 350)

## 0.4.0

**English**
- New: **Home Assistant integration** (separate repository *3d-printdash-ha-integration*) – your printers as devices and entities for automations, plus four dashboard cards (printer, filament, printer list, farm); on Home Assistant OS it is found automatically
- New: Settings → About → key for the integration (for Docker or another computer)
- Improved: README with a table of tested printers

**Deutsch**
- Neu: **Home-Assistant-Integration** (eigenes Repository *3d-printdash-ha-integration*) – deine Drucker als Geräte und Entitäten für Automationen, dazu vier Dashboard-Karten (Drucker, Filament, Druckerliste, Farm); unter Home Assistant OS wird sie automatisch gefunden
- Neu: Einstellungen → Über → Schlüssel für die Integration (für Docker oder einen anderen Rechner)
- Verbessert: README mit einer Tabelle der getesteten Drucker

## 0.3.19

**English**
- New (Klipper, experimental): Flashforge VDS filament dryer with OpenCreator – status per chamber, start, pause and stop
- New: cancelled prints are counted separately in the history
- Improved: energy use is now also recorded for short prints (from the plug's power readings)
- Improved: file names are shown without .gcode / .3mf
- Improved: Creality K1 and Elegoo Centauri Carbon 2 are no longer experimental
- Fix: long file names no longer push the status out of the history entry

**Deutsch**
- Neu (Klipper, experimentell): Flashforge VDS-Filamenttrockner mit OpenCreator – Zustand pro Kammer, Start, Pause und Stopp
- Neu: Abgebrochene Drucke werden in der Historie separat gezählt
- Verbessert: Der Stromverbrauch wird jetzt auch bei kurzen Drucken erfasst (aus der Leistung der Steckdose)
- Verbessert: Dateinamen werden ohne .gcode / .3mf angezeigt
- Verbessert: Creality K1 und Elegoo Centauri Carbon 2 sind nicht mehr experimentell
- Behoben: Lange Dateinamen schieben den Status nicht mehr aus dem Historien-Eintrag

## 0.3.18

**English**
- Fix: printer details were empty since 0.3.17 (camera, temperatures and buttons missing)
- Fix (Klipper): switching the printer on or restarting Klipper no longer adds an unknown print to the history
- Fix (Klipper): time left no longer drops to 0 when a print takes longer than the slicer estimate

**Deutsch**
- Behoben: Druckerdetails waren seit 0.3.17 leer (Kamera, Temperaturen und Knöpfe fehlten)
- Behoben (Klipper): Einschalten oder Neustart von Klipper erzeugt keinen unbekannten Druck mehr in der Historie
- Behoben (Klipper): Die Restzeit fällt nicht mehr auf 0, wenn ein Druck länger dauert als vom Slicer geschätzt

## 0.3.17

**English**
- Fix (Elegoo Centauri Carbon 2): filament usage and costs are now recorded and subtracted from the spool
- New (Elegoo Centauri Carbon 2): preview image of the current print (direct connection)
- New: card size in the overview (large, medium, small), medium and small use the full screen width
- New: overview layout Farm with many narrow cards, camera, progress and finish time large, everything else small

**Deutsch**
- Behoben (Elegoo Centauri Carbon 2): Filamentverbrauch und Kosten werden jetzt erfasst und von der Spule abgezogen
- Neu (Elegoo Centauri Carbon 2): Vorschaubild des laufenden Drucks (direkte Verbindung)
- Neu: Kartengrösse in der Übersicht (gross, mittel, klein), mittel und klein nutzen die ganze Bildschirmbreite
- Neu: Übersicht Farm mit vielen schmalen Karten, Kamera, Fortschritt und Fertigzeit gross, alles andere klein

## 0.3.16

**English**
- Fix (Elegoo Centauri Carbon 2): finished prints are now also saved correctly when the data comes from Home Assistant or the printer stops counting before 100 %

**Deutsch**
- Behoben (Elegoo Centauri Carbon 2): fertige Drucke werden jetzt auch richtig gespeichert, wenn die Daten von Home Assistant kommen oder der Drucker vor 100 % aufhört zu zählen

## 0.3.15

**English**
- Fix (Elegoo Centauri Carbon 2): finished prints are no longer saved as "unknown" in the history

**Deutsch**
- Behoben (Elegoo Centauri Carbon 2): fertige Drucke werden in der Historie nicht mehr als «unbekannt» gespeichert

## 0.3.14

**English**
- New: link to the printer's own web interface (Fluidd, Mainsail, Bambuddy …) as an icon on the printer card – filled in automatically for Klipper printers
- New (AFC): send a spool from the inventory to an AFC lane (material, colour, remaining weight)
- Fix (AFC): after switching the printer off, the fill level no longer jumps back to the value before the print
- New (experimental): Elegoo Centauri Carbon 2 with stock firmware – directly in LAN-only mode or through the Elegoo integration in Home Assistant: status, temperatures, camera, CANVAS, pause, resume, stop and light

**Deutsch**
- Neu: Link zur Weboberfläche des Druckers (Fluidd, Mainsail, Bambuddy …) als Symbol auf der Druckerkarte – bei Klipper-Druckern automatisch
- Neu (AFC): eine Spule aus dem Bestand an ein AFC-Fach senden (Material, Farbe, Restgewicht)
- Behoben (AFC): nach dem Ausschalten springt der Füllstand nicht mehr auf den Wert vor dem Druck zurück
- Neu (experimentell): Elegoo Centauri Carbon 2 mit normaler Firmware – direkt im LAN-Modus oder über die Elegoo-Integration in Home Assistant: Status, Temperaturen, Kamera, CANVAS, Pause, Weiter, Stopp und Licht

## 0.3.13

**English**
- Fix: spools that a printer recognises in its AMS no longer seem to disappear from their storage location – they stay listed, dimmed, with the printer and slot
- Fix: long colour names and notes are no longer cut off
- New: a new spool takes its colour from the typed colour name (e.g. "Army Blue", "Dark Red")
- New (experimental): filament from AFC lanes for Klipper printers (e.g. Box Turtle, OpenCreator on the Flashforge Creator 5 Pro) – material, colour and fill level per lane

**Deutsch**
- Behoben: Spulen, die ein Drucker im AMS erkennt, scheinen nicht mehr aus ihrem Lagerort zu verschwinden – sie bleiben abgeblendet aufgeführt, mit Drucker und Fach
- Behoben: lange Farbnamen und Notizen werden nicht mehr abgeschnitten
- Neu: eine neue Spule übernimmt die Farbe aus dem eingetippten Farbnamen (z. B. «Army Blue», «Dunkelrot»)
- Neu (experimentell): Filament aus AFC-Fächern bei Klipper-Druckern (z. B. Box Turtle, OpenCreator auf dem Flashforge Creator 5 Pro) – Material, Farbe und Füllstand pro Fach

## 0.3.12

**English**
- New: **Spoolman** integration (Settings → Filament & prices) with three modes:
  - **3D-PrintDash** – own inventory as before, no Spoolman
  - **Sync with Spoolman** – both inventories are kept the same; usage after each print is subtracted in Spoolman too
  - **Spoolman (show only)** – the spools come from Spoolman, 3D-PrintDash subtracts nothing
  - Brands are taken over from Spoolman; prices come from Spoolman or are set here (your choice)
- Minor adjustments to the new UI
- Fix: Bambu – instructions and status messages (e.g. loading the external spool, drying, calibration) are no longer reported as errors
- Tested: Elegoo Centauri Carbon with COSMOS firmware (via Klipper/Moonraker)

**Deutsch**
- Neu: **Spoolman**-Anbindung (Einstellungen → Filament & Preise) mit drei Modi:
  - **3D-PrintDash** – eigener Bestand wie bisher, ohne Spoolman
  - **Abgleich mit Spoolman** – beide Bestände bleiben gleich; der Verbrauch nach jedem Druck wird auch in Spoolman abgezogen
  - **Spoolman (nur anzeigen)** – die Spulen kommen aus Spoolman, 3D-PrintDash zieht nichts ab
  - Marken werden aus Spoolman übernommen; Preise kommen wahlweise aus Spoolman oder werden hier festgelegt
- Kleine Anpassungen an der neuen Oberfläche
- Behoben: Bambu – Anweisungen und Statusmeldungen (z. B. Laden der externen Spule, Trocknen, Kalibrieren) gelten nicht mehr als Fehler
- Getestet: Elegoo Centauri Carbon mit COSMOS-Firmware (über Klipper/Moonraker)

## 0.3.11

**English**
- New look: own symbols instead of emojis, new menu, brand colours per printer (cards, cameras, history, settings)
- Overview: **compact or detailed**, extra cameras as picture in picture
- Settings in tabs, printers grouped by brand, new "About" tab
- Printer details simpler, history with a tab per printer, much better on the phone
- Dark design: classic or neutral
- Camera: one choice for the source, Klipper camera can also come from Home Assistant
- Creality: unknown states during a print no longer split the print in two

**Deutsch**
- Neues Aussehen: eigene Symbole statt Emojis, neues Menü, Markenfarben pro Drucker (Karten, Kameras, Historie, Einstellungen)
- Übersicht: **kompakt oder ausführlich**, weitere Kameras als Bild im Bild
- Einstellungen in Tabs, Drucker nach Marke gruppiert, neuer Tab «Über»
- Druckerdetails einfacher, Historie mit einem Tab pro Drucker, viel besser auf dem Handy
- Dunkles Design: klassisch oder neutral
- Kamera: Quelle als eine Auswahl, Klipper-Kamera auch über Home Assistant
- Creality: unbekannte Zustände während eines Drucks teilen den Druck nicht mehr in zwei

## 0.3.10

**English**
- Creality: camera can optionally come from Home Assistant (for cameras that allow only one connection)
- Creality: firmware and hardware version shown clearly
- 3D-PrintDash logo in the top bar (follows the design colour), on the login page and as browser icon

**Deutsch**
- Creality: Kamera wahlweise über Home Assistant (für Kameras, die nur eine Verbindung erlauben)
- Creality: Firmware- und Hardware-Version übersichtlich angezeigt
- 3D-PrintDash-Logo oben links (passt sich der Designfarbe an), auf der Anmeldeseite und als Browser-Symbol

## 0.3.9

**English**
- New (experimental): **Creality K1 series** with the stock firmware, no root needed. Feedback and logs are welcome.

**Deutsch**
- Neu (experimentell): **Creality K1-Serie** mit der normalen Firmware, ohne Root. Rückmeldungen und Logs sind willkommen.

## 0.3.8

**English**
- Printer details: four layouts to choose from (classic as before, stacked, large camera with picture in picture, side by side), one can be saved as default.

**Deutsch**
- Druckerdetails: vier Ansichten zur Wahl (klassisch wie bisher, übereinander, grosse Kamera mit Bild im Bild, nebeneinander), eine lässt sich als Standard speichern.

## 0.3.7

**English**
- New: **electricity cost per print** and the current power (W) of the smart plug (Home Assistant).
- Qidi Box: the slot in use no longer shows as "empty" while printing.

**Deutsch**
- Neu: **Stromkosten pro Druck** und die aktuelle Leistung (W) der Steckdose (Home Assistant).
- Qidi Box: Das Fach, das gerade druckt, erscheint während des Drucks nicht mehr als «leer».

## 0.3.6

**English**
- New: **automatic filament system** for Klipper printers (Settings → Printers): spools in the slots or
  toolheads are shown on the printer card and matched with your inventory, like a Bambu AMS. Supported:
  **Qidi Box** (e.g. Qidi Q2, incl. box temperature and humidity) and **Snapmaker U1**.
- Bambu: new setting **"Get filament usage from"** (SD card / Home Assistant / AMS level), so cloud prints
  and printers without SD card show their usage too.
- Filament tab: printer locations first, no big gaps, own location for the external spool, spools with
  colour dots when assigning by hand.
- Bug fixes: filament usage and cost, messages on the Bambu screen (e.g. loading filament, first layer
  inspection) no longer reported as errors, small UI fixes.

**Deutsch**
- Neu: **automatisches Filamentsystem** für Klipper-Drucker (Einstellungen → Drucker): Spulen in den
  Fächern oder Werkzeugköpfen erscheinen auf der Druckerkarte und werden mit dem Bestand abgeglichen, wie
  bei einem Bambu-AMS. Unterstützt: **Qidi Box** (z. B. Qidi Q2, inkl. Temperatur und Feuchtigkeit der Box)
  und **Snapmaker U1**.
- Bambu: neue Einstellung **«Filamentverbrauch ermitteln über»** (SD-Karte / Home Assistant /
  AMS-Füllstand), damit auch Cloud-Drucke und Drucker ohne SD-Karte ihren Verbrauch zeigen.
- Filament-Tab: Drucker-Lagerorte zuoberst, keine grossen Lücken, eigener Lagerort für die externe Spule,
  Spulen mit Farbpunkt beim Zuordnen von Hand.
- Fehlerbehebungen: Filamentverbrauch und Kosten, Meldungen am Bambu-Display (z. B. Filament laden,
  Prüfung der ersten Schicht) gelten nicht mehr als Fehler, kleine Korrekturen an der Oberfläche.

## 0.3.5

**English**
- New: **rotate and mirror the camera image** (Settings → Rotate and mirror camera image) for every camera,
  built-in or external: 90°, 180°, 270° and/or mirrored horizontally or vertically. Also applies to
  notification images and timelapses. "Automatic" uses the printer's own setting; for Klipper printers
  the webcam setting from Fluidd/Mainsail is taken over automatically.

**Deutsch**
- Neu: **Kamerabild drehen und spiegeln** (Einstellungen → Kamerabild drehen und spiegeln) für jede Kamera,
  eingebaut oder extern: 90°, 180°, 270° und/oder horizontal bzw. vertikal gespiegelt. Gilt auch für
  Benachrichtigungsbilder und Zeitraffer. «Automatisch» übernimmt die Einstellung des Druckers; bei
  Klipper-Druckern wird die Webcam-Einstellung aus Fluidd/Mainsail automatisch übernommen.

## 0.3.4

**English**
- Docker: new option `PRINTDASH_NO_PASSWORD_WARNING=1` hides the "no password" warning bar, for
  installations where the port is only reachable from the same machine (e.g. behind hass_ingress).

**Deutsch**
- Docker: Neue Option `PRINTDASH_NO_PASSWORD_WARNING=1` blendet den Warnbalken «ohne Passwort» aus, für
  Installationen, deren Port nur vom eigenen Rechner erreichbar ist (z. B. hinter hass_ingress).

## 0.3.3

**English**
- The log now contains a **camera measurement** about 30 s after a video camera starts: image size,
  images per second sent by the printer, how often a full image arrives and how long the start took.
  Helps to find the cause of slow cameras (e.g. P2S). Costs almost no CPU, nothing personal is logged.
- Camera compatibility mode now ignores the printer's timestamps and uses the arrival time instead. Some
  printers (e.g. P2S) send broken timestamps, which made the picture start late, stall or update slowly.

**Deutsch**
- Im Log steht jetzt etwa 30 s nach dem Start einer Video-Kamera eine **Kamera-Messung**: Bildgrösse,
  Bilder pro Sekunde vom Drucker, wie oft ein vollständiges Bild kommt und wie lange der Start gedauert
  hat. Hilft, die Ursache langsamer Kameras zu finden (z. B. P2S). Kostet kaum Rechenleistung, es wird
  nichts Persönliches protokolliert.
- Der Kamera-Kompatibilitätsmodus ignoriert jetzt die Zeitangaben des Druckers und nimmt die Ankunftszeit
  der Bilder. Manche Drucker (z. B. P2S) schicken fehlerhafte Zeitangaben, dadurch startete das Bild spät,
  blieb hängen oder aktualisierte sich nur langsam.

## 0.3.2

**English**
- Fix: after an update the browser sometimes kept showing the old interface from its cache (e.g. new
  settings were missing). The interface files now carry a version mark, so every update loads right away.

**Deutsch**
- Behoben: Nach einem Update zeigte der Browser manchmal noch die alte Oberfläche aus dem Cache (z. B.
  fehlten neue Einstellungen). Die Dateien der Oberfläche tragen jetzt eine Versionsmarke, jedes Update
  wird sofort geladen.

## 0.3.1

**English**
- New: **compatibility mode** for the camera of Bambu printers (Settings → Printers → Camera →
  Camera connection) for cameras that start slowly or lag behind (e.g. P2S, weak VM): faster start,
  connection stays open for 60 s, low delay, less CPU load (max. 960 px, 5 images/s). Default is unchanged.
- The log shows how long each camera took to show its first image (helps with camera problems).
- Newer Bambu printers (e.g. P2S) are recognised by the model name they report, no serial number needed.

**Deutsch**
- Neu: **Kompatibilitätsmodus** für die Kamera von Bambu-Druckern (Einstellungen → Drucker → Kamera →
  Kamera-Verbindung) für Kameras, die langsam starten oder nachhängen (z. B. P2S, schwache VM): schnellerer
  Start, Verbindung bleibt 60 s offen, geringe Verzögerung, weniger Rechenlast (max. 960 px, 5 Bilder/s).
  Der Standard bleibt unverändert.
- Im Log steht, wie lange jede Kamera bis zum ersten Bild gebraucht hat (hilft bei Kamera-Problemen).
- Neuere Bambu-Drucker (z. B. P2S) werden am gemeldeten Modellnamen erkannt, ohne Seriennummer.

## 0.3.0

**English**
- New: **Timelapse** (optional, per printer). One camera image per layer, an MP4 video when the print
  ends, watch or download it in the history. Camera selectable. Videos can be stored internally, in the
  Home Assistant media folder (e.g. a NAS added as network storage) or the share folder; old videos are
  deleted after a set number of days. The settings show the storage path and free space.
  Works in every control mode (also prints started in Bambu Studio / Handy). Single prints can be
  recorded with a "Start timelapse" button on the printer card. Videos can be downloaded and deleted in
  the video window and under Settings → Timelapse → "Manage videos". README explains how to use a USB drive.
- New: **Design**. Light, dark or automatic, plus an accent colour of your choice (Settings → General).
- The app now also has access to the Home Assistant share folder (for timelapse videos).

**Deutsch**
- Neu: **Zeitraffer** (optional, pro Drucker). Ein Kamerabild pro Schicht, am Ende ein MP4-Video,
  ansehen oder herunterladen in der Historie. Kamera wählbar. Speicherort intern, im Medien-Ordner von
  Home Assistant (z. B. eine als Netzwerkspeicher eingebundene NAS) oder im Freigabe-Ordner; alte Videos
  werden nach einstellbaren Tagen gelöscht. Die Einstellungen zeigen Speicherort und freien Platz.
  Funktioniert in jedem Steuerungsmodus (auch bei Drucken aus Bambu Studio / Handy). Einzelne Drucke
  lassen sich mit dem Knopf „Zeitraffer starten“ auf der Druckerkarte aufnehmen. Videos lassen sich im
  Video-Fenster und unter Einstellungen → Zeitraffer → „Videos verwalten“ herunterladen und löschen. Das README erklärt,
  wie eine USB-Festplatte genutzt werden kann.
- Neu: **Design**. Hell, dunkel oder automatisch, dazu eine Akzentfarbe nach Wahl (Einstellungen → Allgemein).
- Die App hat jetzt auch Zugriff auf den Freigabe-Ordner von Home Assistant (für Zeitraffer-Videos).

## 0.2.1

- **English:** A material added under Filament → Brands (e.g. PETG-GF) now appears under Settings →
  Filament prices automatically, starting with the price used so far. The new button "Add from brands"
  adds the materials of existing brands.
- **Deutsch:** Ein Material, das unter Filament → Marken neu erfasst wird (z. B. PETG-GF), erscheint jetzt
  automatisch unter Einstellungen → Filamentpreise, mit dem bisher verwendeten Preis. Der neue Knopf
  „Aus Marken übernehmen“ ergänzt die Materialien bestehender Marken.

## 0.2.0

**English**
- New: **Room climate** (optional). Shows Home Assistant sensors of your print room at the top of the
  overview: temperature, humidity, air quality (VOC, CO₂, fine dust PM2.5), air pressure and battery.
  Values turn yellow or red when it gets too humid or the air is bad; limits can be changed.
  Set up under Settings → Room climate.

**Deutsch**
- Neu: **Raumklima** (optional). Zeigt Sensoren deines Druckraums aus Home Assistant oben in der
  Übersicht: Temperatur, Luftfeuchtigkeit, Luftqualität (VOC, CO₂, Feinstaub PM2.5), Luftdruck und
  Batterie. Die Werte werden gelb bzw. rot, wenn es zu feucht wird oder die Luft schlecht ist; die
  Grenzwerte sind einstellbar. Einrichten unter Einstellungen → Raumklima.

## 0.1.1

- **English:** Bambu printers: the chamber light can now also be switched in the "Monitor only" mode.
  The firmware accepts this command without Developer Mode.
- **Deutsch:** Bambu-Drucker: Das Kammerlicht lässt sich jetzt auch im Modus „Nur überwachen“ schalten.
  Die Firmware nimmt diesen Befehl auch ohne Developer Mode an.

## 0.1.0 – First release

**English**

First public version of 3D-PrintDash.

- Overview of all printers with camera, status, progress, estimated finish, temperatures and
  loaded filaments, plus a detail view with all cameras and controls
- Bambu Lab printers over LAN (MQTT, FTPS): camera on the X1 and H2 series (video) and on P1 and A1
  (still images, not yet tested on a real printer), print upload with plate selection and AMS mapping
- Klipper printers with Moonraker, including multiple toolheads (e.g. Snapmaker U1)
- External RTSP/MJPEG cameras that can be assigned to a printer
- Filament management: storage locations you can name and sort yourself, AMS as its own location,
  detection of loaded spools, optional usage tracking, low-stock warning, dryer timers
- Print history with final image, filament usage and cost, statistics and CSV export
- Maintenance reminders for cleaning and lubrication
- Notifications with camera image through Home Assistant, smart plugs with automatic switch-off
- System load of the Home Assistant machine (CPU, RAM, storage, temperatures)
- Backup, restore and import from another installation
- English and German, any currency
- Security: direct access in a browser is off by default; optional password with protection against
  password guessing; serial numbers, IP addresses and access codes are hidden in the settings

**Deutsch**

Erste öffentliche Version von 3D-PrintDash.

- Übersicht aller Drucker mit Kamera, Status, Fortschritt, Fertig-Zeit, Temperaturen und geladenem
  Filament, dazu eine Detailansicht mit allen Kameras und der Steuerung
- Bambu-Lab-Drucker über LAN (MQTT, FTPS): Kamera bei X1 und H2 (Video) sowie P1 und A1
  (Einzelbilder, noch nicht an einem echten Drucker getestet), Druck hochladen mit Plattenwahl und
  AMS-Zuordnung
- Klipper-Drucker mit Moonraker, auch mit mehreren Werkzeugköpfen (z. B. Snapmaker U1)
- Externe RTSP/MJPEG-Kameras, die einem Drucker zugewiesen werden können
- Filamentverwaltung: frei benennbare und sortierbare Lagerorte, AMS als eigener Lagerort, Erkennung
  der geladenen Spulen, Verbrauch abziehen (optional), Warnung bei knappem Filament, Trockner-Timer
- Historie mit Abschlussbild, Filamentverbrauch und Kosten, Statistik und CSV-Export
- Wartungserinnerungen fürs Reinigen und Schmieren
- Benachrichtigungen mit Kamerabild über Home Assistant, Steckdosen mit automatischem Ausschalten
- Auslastung des Home-Assistant-Rechners (CPU, RAM, Speicher, Temperaturen)
- Datensicherung, Wiederherstellung und Übernahme von einer anderen Installation
- Deutsch und Englisch, beliebige Währung
- Sicherheit: direkter Zugriff im Browser ist anfangs ausgeschaltet, optionales Passwort mit Schutz
  gegen Passwort-Raten, Seriennummern, IP-Adressen und Zugangscodes werden in den Einstellungen verdeckt
