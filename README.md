<img src="printdash/logo.png" alt="3D-PrintDash" height="72">

# 3D-PrintDash

**English** · [Deutsch](README.de.md)

[![Discord](https://img.shields.io/badge/Discord-Join%20the%20community-5865F2?logo=discord&logoColor=white)](https://discord.gg/kBZ86GXGEA)

A local dashboard for your 3D printers. 3D-PrintDash runs as an app (formerly "add-on") in Home Assistant
or as a Docker container and talks to your printers directly on your network – no cloud and no
Home Assistant integrations required.

> 3D-PrintDash is an independent open-source project and is not affiliated with Bambu Lab, Snapmaker,
> Klipper or Home Assistant. Product names are only used to describe which devices are supported.
>
> Not to be confused with *3dprintdash.com* (a 3D printing service) – that is a different product.
> This project lives only here on GitHub: https://github.com/Freaky-Jay-22/3d-printdash

## Why 3D-PrintDash?

If you run more than one printer, you probably know this: one app for the Bambu printer, a web interface
for the Klipper printer, a spreadsheet or notes for your filament, and Home Assistant for the smart plugs.

3D-PrintDash brings this together in **one local dashboard for your whole print farm**:

- **Bambu Lab and Klipper printers side by side** – different brands, one interface
- **Filament manager built in** – know which spool is where and how much is left, without an extra tool
- **Made for Home Assistant** – runs as an app, opens in the sidebar, uses HA for notifications and smart plugs
- **Fully local** – no cloud account, no data leaves your network

## Features

- **Overview** (compact, detailed or farm, card size adjustable): one card per printer with camera, status, progress, time left and
  estimated finish, layer, temperatures and loaded filaments
- **Detail view** (click a card): all cameras large in four layouts, plus all details, controls and recent
  prints, optionally full screen
- **Cameras:** printer cameras and any external RTSP/MJPEG cameras, which you can assign to a printer
- **Control:** pause, resume, stop, light (for Bambu printers see [Control](#control-of-bambu-printers))
- **Printing:** upload and start files, for Bambu printers with plate selection and AMS mapping
- **History** of all prints with final image, duration, filament usage and cost
- **Filament management:** inventory by storage location, brands, detection of loaded spools, optional
  usage tracking, low-stock warning, dryer timers, optional link to Spoolman
- **Maintenance reminders** for cleaning and lubrication per printer
- **Statistics** per month, printer and material, CSV export
- **Backup** and restore, import from another installation
- **Notifications** with camera image via the Home Assistant app
- **Smart plugs** from Home Assistant, with automatic switch-off after a print
- **Air filter** on a plug or fan in Home Assistant: on when a print starts, off after a run-on time
- **Timelapse** (optional): one image per layer, a video in the history, stored internally or on a NAS
- **Design**: light or dark, accent colour of your choice, brand colours per printer, works on the phone
- **Rooms** (optional): group printers and cameras by room, optionally with temperature, humidity, air quality and sensor battery
- **Print farm**: "plate busy" until cleared, empty-bed check with the camera, location per printer, "Find" button, print again from the history
- **Install as app** on the PC or phone
- **System load** of the Home Assistant machine (CPU, RAM, storage, temperatures) at the bottom of the overview
- **Home Assistant integration** (optional, [separate repository](https://github.com/Freaky-Jay-22/3d-printdash-ha-integration)): your printers as entities and four dashboard cards
- **English and German**, any currency

## Screenshots

**Overview**

![Overview](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/overview.jpg)

**Printer details**

![Printer details](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/detail.jpg)

**Filament**

![Filament](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/filament.png)

**History**

![History](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/history.png)

**On the phone**

<img src="https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/mobile.jpg" alt="On the phone" width="420">

<details>
<summary>More screenshots</summary>

**Overview, compact**

![Overview, compact](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/overview-compact.jpg)

**Cameras**

![Cameras](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/cameras.jpg)

**Settings**

![Settings](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/settings.png)

**Timelapse**

![Timelapse](https://raw.githubusercontent.com/Freaky-Jay-22/3d-printdash/main/docs/screenshots/timelapse.gif)

</details>

## Supported printers

| Printer | Connection | Notes |
|---|---|---|
| **Bambu Lab printers** | LAN (MQTT, FTPS) | Camera: video stream on the X1, P2 and H2 series, still images on P1 and A1. For control see below. |
| **Klipper printers with Moonraker** | HTTP API | e.g. Voron, Sovol, Snapmaker U1, Qidi Q2, Elegoo Centauri Carbon with COSMOS firmware (not the stock firmware). Multiple toolheads, the Qidi Box, the Creality CFS (rooted K1 series) and AFC lanes (e.g. Box Turtle, OpenCreator on the Flashforge Creator 5 Pro – experimental) are supported. |
| **Creality K1 series** | Websocket | Stock firmware, no root needed. Status, temperatures, camera (also WebRTC or via Home Assistant), pause/stop, light and history. No file upload yet. Rooted with Moonraker: use "Klipper". |
| **Elegoo Centauri Carbon 2** | LAN (MQTT) or Home Assistant | Stock firmware in LAN-only mode, or through the Elegoo integration in Home Assistant. Status, temperatures, camera, CANVAS, pause/resume/stop and light. No file upload yet. |

**Tested printers**

| Printer | Firmware / connection | Tested by |
|---|---|---|
| Bambu Lab X1C | Stock, LAN | me |
| Bambu Lab P1S | Stock, LAN | me |
| Bambu Lab P2S | Stock, LAN | a user |
| Bambu Lab X2D | Stock, LAN (developer mode), AMS Pro 2 | a user |
| Snapmaker U1 | Klipper | me |
| Qidi Q2 | Klipper (with Qidi Box) | a user |
| Qidi Max 4 | Klipper (stock firmware) | a user |
| Formbot Troodon 2 Pro (Voron 350 mod) | Klipper | a user |
| Elegoo Centauri Carbon | COSMOS firmware (Klipper) | a user |
| Elegoo Centauri Carbon 2 | Stock, LAN or Home Assistant | a user |
| Creality K1C | Stock, no root | a user |
| Creality K1 Max | Klipper (rooted, with CFS) | a user |
| Flashforge Creator 5 Pro | OpenCreator firmware (Klipper, AFC) | a user |

Other models with the same connection usually work too. Feedback is welcome.

## Installation

### As a Home Assistant app (recommended)

[![Add repository to Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FFreaky-Jay-22%2F3d-printdash)

Or by hand:

1. In Home Assistant open **Settings → Apps → App store** (older versions: "Add-ons" instead of "Apps").
2. Top right **⋮ → Repositories**, add `https://github.com/Freaky-Jay-22/3d-printdash`.
3. Find **3D-PrintDash** in the list, click **Install** and then **Start**.
4. Switch on **Show in sidebar**.

Open 3D-PrintDash from the Home Assistant sidebar.

**Direct access in a browser** (without Home Assistant) is off by default. To switch it on:
1. In Home Assistant open **Settings → Apps → 3D-PrintDash → Configuration**.
2. Under **Network**, enter a port (e.g. `8090`), save and restart the app.
3. Open `http://<your-home-assistant-ip>:8090` and set a password right away under
   **Settings → General**. As long as there is no password, 3D-PrintDash shows a warning. See [Security](#security).

**Updates** appear in Home Assistant like for any other app. Your settings and data are kept.
Do not uninstall the app to update it – that deletes all data.

### With Docker Compose (without Home Assistant)

```bash
docker compose up -d
```

3D-PrintDash is then available at `http://<computer-ip>:8090`. Data is stored in the `./data` folder.
For smart plugs, sensors and notifications from Home Assistant, set `HA_URL` (without `/api`) and
`HA_TOKEN` (long-lived access token) in `docker-compose.yml`.
To store timelapse videos on a NAS or another drive, mount it to `/media` in `docker-compose.yml`
(e.g. `- /mnt/nas/3d-printing:/media`) and choose "Media folder" in the timelapse settings.

### Home Assistant without apps (Container / Core)

If your Home Assistant installation has no apps (e.g. Home Assistant Container or Core), run
3D-PrintDash with Docker Compose as described above. You can still get it into the Home Assistant
sidebar with the HACS integration [hass_ingress](https://github.com/lovelylain/hass_ingress):

1. Install **hass_ingress** via HACS and restart Home Assistant.
2. Add this to your `configuration.yaml` and restart Home Assistant again:

```yaml
ingress:
  printdash:
    title: 3D-PrintDash
    icon: mdi:printer-3d
    require_admin: true
    url: http://127.0.0.1:8090
    index: '#overview'
```

   Use the address where 3D-PrintDash is reachable from Home Assistant. `127.0.0.1` works when both run
   on the same machine and Home Assistant uses the host network.
3. **3D-PrintDash** now appears in the sidebar (for admins only, because of `require_admin: true`).

If you only use it through the sidebar, make the port reachable from the same machine only by changing
the port line in `docker-compose.yml` to `- "127.0.0.1:8090:8090"`. Otherwise set a password in
3D-PrintDash (Settings → General), because the port is open to your whole network.
With the port bound to `127.0.0.1`, you can hide the "no password" warning bar by adding
`PRINTDASH_NO_PASSWORD_WARNING=1` under `environment:` in `docker-compose.yml`. Only do this if the port
is really not reachable from other devices.

*Thanks to Reddit user geo38 for this tip.*

## Security

- In the Home Assistant sidebar, 3D-PrintDash is protected by your Home Assistant login.
- For **direct access** via port 8090, set a password under **Settings → General** (at least
  6 characters). Without a password, any device on your network can stop prints, watch cameras and
  switch smart plugs.
- After 5 wrong passwords within 15 minutes, the device is locked out for 15 minutes.
- **Do not forward the port on your router.** For access on the go, use the Home Assistant app or a
  VPN (e.g. WireGuard, Tailscale).
- Access codes, passwords, serial numbers and IP addresses stay on your device and are only shown masked
  in the browser (e.g. `192.xx.xx.xx`). To change one, simply type the new value.

## Setting up printers

Everything is under **Settings** in 3D-PrintDash; click **Save** afterwards.

### Bambu Lab printers

| Field | Where do I find it? |
|---|---|
| IP address | In the printer's network settings or in your router. Best give the printer a fixed IP in the router. |
| Serial number | In the printer's device information or in Bambu Studio under "Device". |
| LAN access code | In the printer's network settings ("Access Code"). |

**Camera:** switch on **"LAN Only Liveview"** in the printer's network settings, otherwise the image
stays black. X1/H2 deliver a video stream, P1/A1 still images (about 1 per second). The model is detected
from the serial number; if needed, choose it under "Camera type".

**Files to print:** in Bambu Studio or OrcaSlicer choose **"Export plate sliced file"** after slicing.
A normal project file without G-code cannot be printed.

**AMS climate:** choose the source in the printer settings under "AMS climate":
- **Values from the AMS itself:** temperature and humidity straight from the printer (depending on the
  firmware, humidity only as a level 1–5).
- **Own sensor (Home Assistant):** e.g. a separate thermometer inside the AMS. Only its values are shown
  then. Humidity above the limit and battery below 20 % turn red.

#### Camera problems

Each Bambu printer has a **camera connection** setting (Settings → Printers → Camera):

| Setting | When to use |
|---|---|
| **Default** | Works for most printers. |
| **Compatibility mode** | The camera starts slowly or lags behind (e.g. P2S, or a weak computer/VM). Ignores broken timestamps from the printer, starts faster, keeps the connection open for 60 s instead of reconnecting, keeps the delay low and needs less CPU (max. 960 px, 5 images per second). |

The log (Settings → Apps → 3D-PrintDash → Log) shows how long each camera took to show its first image.
For video cameras it also writes a **measurement** line about 30 s after the start, e.g.
`measurement: 1920x1080 h264, received 15.0 images/s, full image every 10.0 s, timestamp jumps: 0, stream ready after 0.6 s, first image after 7.6 s`.
A picture can only be shown once the printer sends a full image, so if full images are rare, the camera
takes that long to start. "Timestamp jumps" means the printer sends broken timing information,
which makes the picture stall or start late; compatibility mode ignores it. Please add this line when reporting camera problems (it contains nothing personal).

#### Control of Bambu printers

Current Bambu firmware only accepts control commands (pause, stop, light, starting a print) from other
programs in **Developer Mode**. 3D-PrintDash therefore offers three modes (Settings → Printers → "Control"):

| Mode | What works |
|---|---|
| **Monitor only** (default) | Status, camera, preview, history, notifications, smart plug, chamber light and file upload. Control via Bambu Handy or Bambu Studio. |
| **Direct** | Full control. Requires **LAN Only mode and Developer Mode** on the printer. The Bambu Handy app and cloud printing no longer work then. |
| **Via Home Assistant** | Uses the buttons of the Bambu Lab integration for Home Assistant (if installed). Only works as far as the firmware allows. |

3D-PrintDash deliberately does not bypass the firmware restriction, e.g. with keys extracted from Bambu
software, and will not do so in the future.

### Klipper printers (Moonraker)

- **Moonraker URL:** `http://<printer-ip>:7125`, if that does not work `http://<printer-ip>`.
- Click **"Test connection"**. The light objects, temperature sensors and cameras found are offered afterwards.
- **Camera:** taken from Moonraker's webcam settings. You can enter another address under "Camera URL".
- **Light:** detected automatically. If your light is switched by a macro, enter the macro name under
  "Light on/off: custom G-code".
- **Chamber temperature:** detected automatically if a sensor is called "chamber" or similar, otherwise choose it.
- **Snapmaker U1:** the stock firmware has no video stream. 3D-PrintDash detects this and shows the
  built-in camera at about 2 frames per second. Leave "Camera URL" empty for this. Filaments per toolhead
  (material, colour, vendor) are shown if the printer knows them.
- **Automatic filament system:** some Klipper printers know which spool is in which slot or toolhead.
  3D-PrintDash detects this by itself (setting "Automatic filament system" = "Detect automatically") and
  treats it like a Bambu AMS: the spools show up on the printer card, are matched with your inventory and
  get their own storage location in the Filament tab (spools in it when the printer is switched off are
  moved there). Supported so far:
  - **Qidi Box** (e.g. Qidi Q2, firmware 01.01.03 or newer), including the box's temperature and humidity
  - **Creality CFS** (rooted K1 series with Moonraker): material, color, remaining filament, active slot, temperature and humidity
  - **Snapmaker U1** (filament per toolhead)

  You can also pick the system by hand or switch it off with "None".

### External cameras

Under **External cameras**, enter an address such as `rtsp://user:password@192.168.1.50:554/stream1`.
If you assign the camera to a printer, it also appears on that printer's card and is used for
notifications. Cameras only run while someone is watching.

#### Rotating and mirroring the image

Cameras that are mounted upside down or turned can be fixed under **Settings → Rotate and mirror
camera image**. This works for every camera, built-in or external: rotate by 90°, 180° or 270°
(clockwise) and/or mirror horizontally or vertically. It also applies to notification images and
timelapses. "Automatic" uses the printer's own setting: for Klipper printers that is the webcam
setting from Fluidd/Mainsail, so the picture is right without doing anything.

### Smart plugs

If a printer is connected to a switchable plug in Home Assistant, you can switch it on and off in 3D-PrintDash:

- Settings → Printers → choose **"Smart plug (Home Assistant)"** (all `switch.`, `light.` and
  `input_boolean.` entities).
- Optionally **"Switch off after the print (min.)"**: the plug is only switched off once the time has passed
  and nozzle and bed are below 50 °C. This only happens after a print.
- During a print, 3D-PrintDash asks before switching off.
- **Electricity cost:** if the plug measures energy (kWh), 3D-PrintDash finds its meter automatically
  ("Energy meter" in the printer settings). Set the price under Settings → Prices → "Electricity price per kWh".
  The usage and cost of each print then show up in the history. If the plug measures power, the current
  watts are shown on the printer card.

### Air filter

An external air filter on a plug (or a fan) in Home Assistant can follow your prints:

- Settings → Printers → More options → **Air filter**: choose the plug or fan. Several printers can share one filter.
- It goes on when a print starts and off after a run-on time: fixed minutes, depending on the filament
  (minutes per material under **Settings → General → Air filter**) or never.
- The button **Air filter** on the printer card switches it by hand and shows the remaining time.
- Optionally its electricity is added to the print cost: measured by the plug, or from the watts you enter.
- Notifications: when it goes off (optional) and when it cannot be switched.
- Optional reminder to change the filter, after running hours and/or days (off by default). A shared filter is counted once.

## Filament

### Storage locations and inventory

- Create **storage locations** freely (e.g. shelf, AMS, cabinet, basement): **+ Storage location**,
  rename, reorder or delete via ⚙. When deleting, you choose where the spools go.
- Optionally per location: Home Assistant sensors for temperature, humidity and battery, with a humidity limit.
- **AMS as a location:** tick **"AMS installed"** for a Bambu printer (Settings → Printers). The location
  "AMS – <printer>" is created automatically. When the printer is switched off (offline or smart plug off),
  the spools detected in the AMS move there – of several identical spools only the loaded number. Each
  parked spool remembers where it came from ("↩ from shelf"); if you take it out while the printer is
  running, it goes back there automatically.
- **External spool as a location:** every Bambu printer (and a Qidi Box with a spool on the external holder)
  also gets the location "<printer> (external)". The spool on the external holder is parked there when the
  printer is switched off, in the same way.
- **Spools** with brand, material, colour, count and condition (new / opened, optionally remaining weight).
  The top row shows count, total amount and value. With **"→ …"** you move spools to another location;
  if an entry has several spools, you choose how many go.
- **Brands** (sub-tab): spool weight, materials and colours per brand. They are offered when you add filament.

### Detecting spools in the printer

At the top, 3D-PrintDash shows which spools are currently loaded in the printers. These spools are
"moved" there from their storage location and return automatically when unloaded. Your saved inventory
does not change.

This is how 3D-PrintDash finds the matching spool in your inventory:

1. **Assigned by hand:** always wins and applies until another spool is loaded.
2. **ID:** if printer and inventory report the same ID (e.g. the spool's RFID chip), the match is unique.
3. **Material and colour:** otherwise the spool with a matching material and the most similar colour is
   used. Variants count as the same base material (e.g. PLA and PLA Matte, PETG and PETG-CF), because many
   printers only report the base material.

Each spool is assigned at most as often as it is in stock. Unknown spools can be added to the inventory
with **"Add"**.

### Usage and low stock

- **Subtract usage** (Settings → Filament, off by default): after each print, the grams according to the
  slicer are subtracted from the spools that were active during the print (proportionally if cancelled).
  A new spool becomes "opened"; of several identical spools one is split off. The history shows what was
  subtracted from which spool.
- **Low stock:** opened spools below a set weight (default 100 g) are marked "low" and you get a
  notification (can be switched off).
- **Check before printing** (on by default): the print dialog shows whether the chosen spool has enough
  filament, including the automatic backup spool of Bambu Lab, Snapmaker U1 and AFC. Only a hint, you can
  always print.

### Spoolman (optional)

Already using [Spoolman](https://github.com/Donkie/Spoolman)? Connect it under Settings → Filament & prices
→ "Keep the filament inventory in" and enter its address (e.g. `http://192.168.1.10:7912`):

- **3D-PrintDash** (default): own inventory, Spoolman is not used.
- **Sync with Spoolman:** both inventories stay equal. Spools from Spoolman appear here, new spools from
  here go to Spoolman, moves and edits too, and the usage after each print is subtracted in Spoolman.
  Spools that only exist here can be transferred to Spoolman once, or replaced by Spoolman's inventory.
  If Moonraker already reports to Spoolman, switch off reporting for Klipper printers to avoid double counting.
- **Spoolman (show only):** the spools come from Spoolman and are only shown. 3D-PrintDash subtracts
  nothing. Your own inventory stays saved for when you switch back.

In both Spoolman modes, brands (with materials, colours and spool weight) are taken over from Spoolman.
Under "Prices" you choose whether the material prices come from Spoolman or are set in 3D-PrintDash.

### Dryers

Up to 4 dryers with a timer: load spools from the inventory, choose duration and optionally temperature
(3D-PrintDash suggests guide values per material; the manufacturer's data takes priority). When the time
is up, you get a notification and the spools return to their location, marked as "dried". The timer keeps
running even when the browser is closed.

## Preview, usage and cost

- **Preview image** of the part on the card and in the history. It comes from the print file; for Bambu
  printers 3D-PrintDash fetches the file from the printer.
- **Filament usage** according to the slicer, per print in grams and metres, proportionally for cancelled prints.
  For Bambu printers you choose where the usage comes from (Settings → Printers → "Get filament usage from"):
  - **Print file on the SD card** (most accurate, per material): only works with an SD card in the printer,
    and for prints sent through the Bambu cloud only if the printer keeps the file there.
  - **Home Assistant:** the "print weight" sensor of the Bambu Lab integration in cloud mode (per AMS slot),
    also for cloud prints.
  - **AMS level:** the drop of the AMS level in percent, turned into grams. Works without SD card and
    integration, but only with Bambu spools and roughly (1 % ≈ 10 g for 1 kg spools).
  - **Automatic** (default): print file, else Home Assistant, else AMS level.

  Klipper printers report the filament really extruded. 3D-PrintDash uses it for cancelled prints and when
  the slicer wrote no weight into the file.
- **Cost:** under Settings → **Prices**, set a price per kg for each material. Variants such as
  "PLA Basic" count as the base material, anything unknown uses the default price. A material you add
  under Filament → Brands appears there automatically (starting with the price used so far);
  "Add from brands" adds the ones of older brands.
- **Firmware versions** in the detail view, as far as the printer reports them.

## Maintenance

Per printer (Settings → Printers → "Maintenance"): **cleaning** and **lubrication** after a number of print
hours and/or days (0 = off; default 100 h / 300 h). The print hours come from the history. The detail view
shows the progress with a **"Done"** button; when a task is due, the card shows a hint and you get a
notification. For the filter inside the printer you can switch on the same reminder.

## History, statistics and CSV

The history lists every print. **📊 Statistics** shows the print time per month (last 12 months) and
tables per printer and material; **⬇ CSV** downloads all prints for Excel or similar. The printer filter
applies to both.

## Backup

Under **Settings → Backup**:
- **Download backup:** settings, filament inventory, maintenance and history including images as a zip
  file. It contains access codes, so keep it safe.
- **Restore backup:** replaces all data; the current state is saved automatically before
  (in `/data/backups`).
- **Import from another installation:** enter the address (e.g. `http://192.168.1.10:8090`) and password
  of a running installation – for example an older version – to fetch all data over the network. Access
  codes are not transferred; you will be told which ones to enter again.

## Timelapse

3D-PrintDash can record a timelapse of every print: one camera image per layer (every 30 s for
printers that don't report layers), turned into an MP4 video when the print ends. Watch or download it
in the **History** with 🎞 (the video window also has buttons to download or delete it). Under
**Settings → Timelapse → "Manage videos"** you see all videos with their size and can play, download or
delete them.

1. Turn it on per printer under **Settings → Printers → "Record timelapse"**. Optionally choose which
   camera to use, e.g. an external camera with a better view. It works in every control mode, also when
   the print was started in Bambu Studio or the Bambu Handy app.
   Without the tick, you can still record single prints: while printing, press **"🎞 Start timelapse"**
   on the printer card (and stop it the same way).
2. Under **Settings → Timelapse**, choose where the videos are saved:
   - **Internal** – inside 3D-PrintDash
   - **Media folder (/media)** – e.g. a NAS or USB drive. In Home Assistant go to **Settings → System →
     Storage → "Add network storage"**, add the share with usage **"Media"** and enter its name as
     sub folder (e.g. `NAS/3d-printing`). The videos then also show up in the Home Assistant media browser.
   - **Share folder (/share)** – same, with usage "Share"
3. Videos older than the set number of days are deleted automatically (0 = keep forever). The settings
   show where videos go and how much space is left.

If the chosen folder is not available (e.g. the NAS is offline), the video is saved internally instead.
Videos inside 3D-PrintDash are not part of the backup.

**Saving to a USB drive:** Home Assistant OS cannot use a USB drive directly as a media folder, only
network storage. Connect the USB drive to your router or NAS instead (most routers and NAS systems share
it on the network), add that share in Home Assistant as network storage with usage "Media" and choose
"Media folder" in 3D-PrintDash. With Docker, simply mount the USB drive to `/media`.

## Design

Under **Settings → General → Design** you can choose light, dark or automatic (like your device) and
an accent colour for buttons and progress bars. The change is previewed right away.

## Rooms and room climate

Under **Settings → General → Rooms and room climate → + Room** you add the rooms your printers stand in.
Choose a room in a printer's settings: the overview, the farm view and the cameras are then grouped by room
(button "Rooms" at the top). Optionally pick sensors from Home Assistant, e.g. an air quality sensor.
Their values appear with the room. Every sensor is optional:

| Sensor | Yellow | Red |
|---|---|---|
| Temperature | – | above your limit (off by default) |
| Humidity | – | above 60 % |
| Air quality: VOC | from 250 ppb | from 2000 ppb |
| Air quality: CO₂ | from 1000 ppm | from 1500 ppm |
| Air quality: fine dust PM2.5 | from 15 µg/m³ | from 35 µg/m³ |
| Air pressure | – | – |
| Battery | – | below 20 % |

You can change all limits under **Limits**. Several rooms are possible.

## Print farm

- **Plate busy:** after each print the card shows "Plate busy – please clear it" until you press "Cleared".
  You can switch this off under **Settings → General**.
- **Empty bed (experimental):** in the printer's detail view under **Farm**, press "Learn the empty bed" with an empty plate
  and the light on. After a print the camera then checks every 30 seconds whether the plate is empty again
  and clears "plate busy" by itself.
- **Location:** in the printer's settings you can enter shelf, level (from the bottom) and slot (from the left).
- **Find:** the "Find" button in the detail view makes the printer's light blink a few times.
- **Print again:** in the history, "Print again" starts a finished print once more – for Klipper printers and
  Bambu Lab printers, as long as the file is still on the printer.

## Install as app

Under **Settings → General → Install as app** you find the steps for Chrome, Edge and Android. 3D-PrintDash
then opens in its own window or from the home screen. This works with the direct address
`http://<ip>:<port>`.

## Home Assistant integration and cards

Optional: the [3D-PrintDash integration](https://github.com/Freaky-Jay-22/3d-printdash-ha-integration) brings your printers into Home Assistant as devices and
entities (status, progress, temperatures, filament, cameras, buttons, print event for automations) and adds
four dashboard cards: **Printer**, **Filament**, **Printer list** and **Farm**. Install it from the Marketplace.
On Home Assistant OS it is found automatically. For Docker or another computer, enter the key from
**Settings → About → Home Assistant integration**.

## Notifications

Under **Settings → Notifications**, choose a Home Assistant notify service (e.g. the companion app on your
phone) and check it with **"Save & send test"**. The camera image is attached.

Available: errors and warnings, print finished, cancelled, paused, dryer done, filament running low,
maintenance due, messages on the printer display (Klipper).

## Language and currency

- **Language:** English or German under Settings → General. "Automatic" uses the browser language.
  Also applies to notifications.
- **Currency:** under Settings → Prices. "Automatic" picks it from your browser's country
  (e.g. United States → USD, Germany → EUR).

## Data

Everything is stored in the app's data folder (`/data`): `config.json` (settings), `filament.json`
(inventory), `maintenance.json` (maintenance), `history.db` (history), `snapshots/` (images) and
`backups/` (automatic copies before a restore).

## Contributing

Bugs and ideas are welcome as an [issue](https://github.com/Freaky-Jay-22/3d-printdash/issues). More
languages can be added in `printdash/app/static/lang/` and `printdash/app/i18n.py`.

Questions, help or want to test new printers? Join the [Discord server](https://discord.gg/kBZ86GXGEA).

## License

[MIT](LICENSE)
