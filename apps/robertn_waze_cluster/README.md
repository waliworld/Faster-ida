# MGU Maps

Faster-ida's version of Maps on cluster by Robert Nisipeanu. The MGU Styles
project supplied the new menu tile. The package keeps its original ID and
licence. See [installation and coexistence](../../docs/mgu-maps-install.md).

Shows your phone's navigation map on the instrument cluster of a BMW with
iDrive 7. It can also show it on the head-up display (experimental).

- **CarPlay:** Waze, Apple Maps, Google Maps or Yandex Maps.
- **Android Auto:** Google Maps.

Whether your car and its software are supported can differ for CarPlay and
Android Auto. The app's **Status** for each tells you.

![The map on the cluster](../../docs/hud/cluster-map.jpg)

## Install

1. In the [mgu Store](https://github.com/robertnisipeanu/mgu-store), install
   **Maps on cluster** from the `waliworld/Faster-ida` source (add the
   source if your Store doesn't list it). The Store installs everything it
   needs with it.
2. Restart the head unit when the Store asks.
3. In the car's settings, set **Instrument cluster > Central display area**
   to **Map view**.
4. Connect your phone and start navigation.

## Adjust the map

On iDrive 7 the **Maps on cluster** tile opens a full-screen page when the head unit offers 1920 × 720, touch routing and foreground control. If the knob is busy, use touch. Maps checks for the knob up to three times while the page is visible and in front. Back and Menu stay with iDrive.

**Cluster** shows the actual destination. With MGU Styles, **Fit style window** restores the entire opening at 100% zoom. The style owns the outer bounds. Without a host, **Full screen** fits the whole picture above the lower strip and can cover BMW gauges. Test that option only while parked. A refused request shows **Unavailable** and can be retried. The lower strip stays visible.

**Cluster → All options** or **General → All options** opens the preset page. Pick 70%, 85% or 100% to center the map and return its zoom to 100%. These shortcuts leave edge softness, shape, phone resolution and turn guidance alone. Open **iDrive · All options** there for the original list, including HUD placement, Android Auto zoom and capture. Choose **Layout preview** in the list to come back.

**Map display** adjusts the window separately from zoom. Below 100% use the arrows to move by one twentieth of the spare space in any direction. The original nine quick positions remain. The app saves the style and standalone layouts separately. **Turn card** controls guidance.

**General** explains the two CarPlay resolutions on compatible installations. Red marks your request and a green dot marks the incoming resolution while the map is visible. The standard input saves work. The larger input has 2.25 times the pixels and can sharpen text in large windows. Coverage depends on the phone app. Follow the restart prompt if present. Placement controls do not renegotiate the feed.

| | |
|---|---|
| Cluster: the phone's map | ![](docs/page-cluster.png) |
| Cluster: Full screen | ![](docs/page-full.png) |
| A media source has the map | ![](docs/page-video.png) |
| Map display | ![](docs/page-map.png) |
| Turn card | ![](docs/page-card.png) |
| General | ![](docs/page-general.png) |
| Presets | ![](docs/page-options.png) |
| Beem-Net handoff | ![](docs/page-beem.png) |

**General → Beem-Net Video** hands off a live placement while parked. The instructions open in Maps. Start the video in Beem-Net as described in the [handoff guide](../../docs/beem-net-media.md). Maps never forwards video frames. A **Paused for media** status indicates released map outputs only.

In the settings list, under **Map display**, choose the destination, map size, position or zoom. Size adjusts the map window. Zoom changes how much of the map you see inside it. Choose **Layout preview** directly below **Show on** to open the full-screen page, where the preview shows how the window fits and how zoom crops the example map. If the full-screen page cannot open, the row changes to **Retry page** with a short reason. Select it while parked to try again without restarting the head unit.

**Logs → Save logs** on Phone map service 1.16.17 includes `maps-page.txt` after a page connection attempt. It records the startup result, initial handshake and graphics preparation time in milliseconds, and number of attempts to regain the knob. The result `touch` means the page opened with touch only. A later controller connection changes this to `ready`. These values do not measure navigation frame timing or physical screen presentation. The report contains no location, device identifiers or raw renderer errors.

**Style window** means a cluster style controls the outer window. Reduce the size below 100% to move the map within it. **Reset map view** restores the current window to full size and the shared map zoom to 100%. Each driver keeps their own settings when that option is enabled.

When the map service has released a selected output for media, the map status reads **Paused for media**. It updates automatically when the service returns to navigation.

### Native Large

New supported iDrive 7 CarPlay installations request **1632 × 720** by default
with Phone map service 1.16.22. Updates preserve the saved request, including
older Standard configurations. To switch an existing car, open
**General → CarPlay → Size** while parked and select **1632 × 720**.
Leave **Map display → Zoom** at **100%** when comparing sizes. The setting is
for the phone connection, so every style can use it. Switching views with the
BC button leaves the connection alone.

The selected size is red. A green dot beside a size identifies the received image
while the phone map is showing. The request takes effect on the next normal
CarPlay start. Follow any head-unit restart prompt while parked. No need to
press **Patch** or **Remove patch**.

A phone can keep sending the smaller image. Larger images also take more work
to decode. If labels are harder to read or the map stutters, select **1088 × 480**
for a lower load. The size controls require Phone map service 1.16.15
or later, the high panel and the standard CarPlay map configuration. Android
Auto and custom display configurations keep their existing settings.

## What happens automatically

- Installing the app turns the map on for CarPlay and for Android Auto,
  each where your car supports it. You don't need to press anything.
- If a **Status** isn't `Patched` after the restart, see
  [If the map doesn't show](#if-the-map-doesnt-show).
- Updates keep it on.
- The map shows whenever your phone sends it. The app doesn't need to be
  open.

### Do I need to press Patch or Remove patch?

No. Leave them alone unless something is wrong.

- Press **Patch** when that phone type's **Status** says `Not patched`,
  `Removed`, `Update needed`, `Removed — head unit kept restarting` or
  `Removed — Android Auto crashed`. For any other Status, see
  [If the map doesn't show](#if-the-map-doesnt-show).
- **Remove patch** turns the map off for that phone type. Use it only if
  you want the map off, or to troubleshoot. It stays off, also after
  updates, until you press **Patch**.
- CarPlay and Android Auto are separate. If you only use CarPlay, leave
  Android Auto's buttons alone, and the other way round. Neither one
  affects the other.

![CarPlay's section: Status: Patched](docs/main-carplay.png)

## Settings

The app is in the head unit's display language.

**Map display**

- **Show on:** where the map shows: **Cluster** (the default), **HUD
  (experimental)**, **Cluster and HUD (experimental)** or **Off**. The
  change is immediate. **Off** shows BMW's own content on both.
- **Size:** scale the cluster map from 50% to 100% in 5% steps.
- **Position:** place smaller maps in the centre, on any side or in any
  corner. Choose 100% to fill the available window. Both settings apply
  live, and hosted maps keep their own settings inside the style's window.
- **Cluster map:** shows the map's current status.

**HUD** appears below Map display when the HUD map is on.

- **HUD map:** what the HUD map is doing.
- **Keep HUD map over BMW's pop-ups:** unticked (the default), the map steps
  aside while BMW's pop-ups and lists show on the HUD (calls, Traffic
  Camera Information, the media source list). Ticked, it
  stays.
- **Size:** how wide the map is on the HUD.
- **Move left / Move right / Move up / Move down** and **Centre:** where the
  map sits on the HUD.

**General**

- **Own settings for this driver:** ticked, the current driver profile
  keeps its own Show on, HUD size and HUD position.
  Show on and the HUD settings are greyed for a moment while the page loads
  the current driver's settings. Once any driver has own settings, they are
  also greyed for a moment after a driver change and while this checkbox's
  change is saved, and if the driver profile can't be read, they stay
  greyed and the page says `Driver profile can't be read`.
- **Hide BMW's turn box:** ticked (the default), BMW's turn-by-turn box on
  the cluster is hidden while the map shows.
- **Turn card:** the next manoeuvre (arrow, distance, road), the arrival
  time and the time left drawn over the cluster map during a route: **At the top** (the
  default), **Below the arrow** or **Off**. With CarPlay, your phone draws no
  turn card or arrival time of its own on the cluster map. Android Auto draws
  its own, so ours shows over it only once you choose a place.
- **Show an example:** an example turn card on the cluster for 10 seconds,
  to see where it sits.
- While the turn card is on and the navigation guides with the map on the
  cluster, the cluster's central display area set to Off or Assisted
  Driving View leaves the card without manoeuvres; a line under these then
  says what to set: `Instrument cluster › Central display area: Map view or
  Route preview`.
- **Logs:** opens the Logs page (see below).

**CarPlay** and **Android Auto**

- **Status:** whether the map is on for that phone type.
- **Patch** and **Remove patch:** see
  [above](#do-i-need-to-press-patch-or-remove-patch).
- **CarPlay Wi-Fi** (CarPlay only): the Wi-Fi band your iPhone uses.
- **Zoom out / Zoom in** (Android Auto only): out shows more map, in shows
  bigger text.
- **Hide phone's turn card** (Android Auto only): hides Google Maps' own
  turn card at the top of the map.

**Restart head unit** shows when a change needs a restart. Press it to
apply the change. Android Auto's changes all wait for it: set what you
want first, then restart once.

## If the map doesn't show

| If you see | Do this |
|---|---|
| `Status: Not patched` | Press **Patch**. |
| `Status: Update needed` | Press **Patch**. |
| `Status: Patched after restart` or `Removed after restart` | Restart the head unit. If **Restart head unit** shows on the app's page, press it. |
| `Status: Removed — head unit kept restarting` | The patch was removed because the head unit kept restarting. Press **Patch** to try again. If it happens again, [report it](#logs-and-reporting-a-problem). |
| `Status: Removed — Android Auto crashed` | The patch was removed because Android Auto crashed with it. Press **Patch** to try again. If it happens again, [report it](#logs-and-reporting-a-problem). |
| `Status: Removed` | You removed the patch. Press **Patch** to apply it again. |
| `Status: Not supported on this head unit` | Your head unit doesn't support the map. |
| `Status: Not supported — no cluster display` | Your car is coded without a cluster display. |
| `Status: Built in` | Your car's cluster shows the CarPlay or Android Auto map by itself. Nothing to patch. |
| `Status: Not supported — this cluster` | The map is made for another cluster than your car's. |
| `Status: Not supported — this CarPlay version` or `this Android Auto version` | The map can't be added to your car's version of CarPlay or Android Auto. A car software update may change that. [Report it](#logs-and-reporting-a-problem) with your logs. |
| `Status: Unavailable` | If it stays once the head unit has fully started, [report it](#logs-and-reporting-a-problem). |
| `Status: Failed — press Patch to try again` | Press **Patch**. If it fails again, [report it](#logs-and-reporting-a-problem). |
| `Status: Failed`, `Partly patched` or `Changed by another tool` | [Report it](#logs-and-reporting-a-problem). |
| `Cluster map: Off` | Check **Show on**: **Off** and **HUD (experimental)** keep the map off the cluster. Check that CarPlay's or Android Auto's Status is `Patched`. |
| `Cluster map: Waiting for the phone` | Connect your phone. |
| `Cluster map: Waiting for the phone's map` | Start navigation on your phone. |
| `Cluster map: Frozen` or `Stream lost` | Reconnect your phone: unplug it, or turn its Wi-Fi off and on. This can happen after you change the cluster's Central display area. |
| The map never shows on the cluster | Set **Instrument cluster > Central display area** to **Map view**. With Route preview or Assisted Driving View the cluster's own content takes the centre. |
| `Cluster map: Error` or `Unavailable` | [Report it](#logs-and-reporting-a-problem). |
| `HUD map: Disabled after errors` | Update **Cluster renderer** in the Store. The cluster map keeps working. |
| CarPlay audio cuts out and `CarPlay Wi-Fi: 2.4 GHz` | On your iPhone, turn Wi-Fi off and on. |

## Logs and reporting a problem

1. Open **Logs** on the app's page.
2. Press **Save logs**.
3. Turn on the car's Wi-Fi hotspot and connect your phone to it.
4. Scan the QR code on the Logs page, or open the **Address** it shows, and
   download the newest file.
5. Open an issue at
   [github.com/robertnisipeanu/idrive-apps/issues](https://github.com/robertnisipeanu/idrive-apps/issues):
   say what you saw, what you expected, your car model, and attach the file.

The file holds the map's logs and the head unit's recent messages. Your
car's VIN, network and device names and addresses are removed from it.

If you are asked for a capture: press **Start capture**, reconnect your
phone, wait until the problem shows, then press **Save logs**. The capture
stops by itself after 5 minutes.

![The Logs page](docs/logs-page.png)

## Remove

In the Store, remove the **Maps on cluster** app, then the **Maps on
cluster** tool. The original CarPlay and Android Auto come back at the next
head-unit restart.

## For developers

The map service and the patches are in
[waze-on-cluster](../../native/waze-on-cluster).

### Languages

The app is in the head unit's display language, every one the iDrive 7 HMI
offers: English (UK, US), German, Dutch (also Flemish), Danish, Swedish,
Norwegian, Finnish, Polish, Czech, Slovak, Slovenian, Hungarian, Romanian,
French (France, Canada), Italian, Turkish, Spanish (Spain, Latin America),
Portuguese (Portugal, Brazil), Greek, Russian, Ukrainian, Indonesian,
Vietnamese, Japanese, Korean, Simplified Chinese (also Cantonese
simplified), Traditional Chinese (also Cantonese traditional), Arabic,
Hebrew and Thai. A word a language has no translation for is English.

A language is one file, `locales/<code>.json`: the HMI's languages it is
for (`CommonTypes.Language`), its RHMI text files (named as the oap-sdk
names those languages) and its words, each keyed by the English (`{0}`,
`{1}` stand for the values):

```json
{ "hmiLanguages": ["DEUTSCH"], "rhmiTexts": ["de_DE"],
  "words": { "Status: {0}": "Status: {0}", "Save logs": "Logs speichern" } }
```

`node tools/build.js` writes them into the app (`src/locales.js`) and into
the RHMI text files, which hold the tile's name and the Logs page's title.
`node tools/test_i18n.js` checks that every language has every word with
the same `{n}`, and every HMI language its text file.

### Screenshots

| | |
|---|---|
| The top of the page: General | ![](docs/main-general.png) |
| Show on: Cluster (the default) | ![](docs/main-show-on-cluster.png) |
| Own settings for this driver, ticked | ![](docs/main-profile-own.png) |
| Show on, open | ![](docs/main-show-on-open.png) |
| Show on: HUD (experimental) | ![](docs/main-show-on-hud.png) |
| Show on: Cluster and HUD (experimental) | ![](docs/main-show-on-both.png) |
| The HUD map's size, the slider turned | ![](docs/main-hud-size.png) |
| Keep HUD map over BMW's pop-ups: unticked (the default) and ticked | ![](docs/main-hud-keep-off.png) ![](docs/main-hud-keep-on.png) |
| HUD disabled after errors | ![](docs/main-hud-disabled.png) |
| CarPlay | ![](docs/main-carplay.png) |
| Android Auto | ![](docs/main-aa-on.png) |
| Android Auto alone patched, the cluster map showing | ![](docs/main-aa-only.png) ![](docs/main-aa-only-map.png) |
| Android Auto not supported | ![](docs/main-aa-unsupported.png) |
| A change waiting for a restart | ![](docs/main-restart-pending-aa.png) ![](docs/main-restart-pending.png) |
| The Logs page | ![](docs/logs-page.png) |

### Build and test

```sh
node tools/test_control.js           # the socket client against fake sockets
node tools/test_page.js              # the page against a fake SDK and HMI
node tools/test_fullpage.js          # the full-screen page: atlases, drawing, renderer, touch, controller
node tools/test_profiles.js          # the driver profiles against fake sockets and SessionManager
node tools/test_i18n.js              # every language: its words, placeholders, RHMI text files
node tools/build.js                  # robertn_waze_cluster@<version>.src.tgz
node tools/build.js --sdk <donor>    # also robertn_waze_cluster@<version>.tgz
```

The app ships as a source package (`mgu-app.json`; `"build": "unit"` in the
catalog). The repository carries no oap-sdk, which is BMW's: the head unit's
deploy tool links the app against the unit's own oap-sdk. To build the OAP
tgz locally, pass a donor bundle with `--sdk` (or `MGU_SDK_DONOR`), for
example the one `mgu-deploy.sh sdk-donor` takes from the unit. The tests
need no donor.

The full-screen page's words are baked, one atlas a language, by
`python3 tools/page_atlas.py` (Pillow with raqm, fontTools) from
`tools/page_words.json` and the locales into `package/config/page/`. Run it
after changing a word the page shows; `tools/test_fullpage.js` fails while an
atlas lacks one. `node tools/page_shot.js <out.png> [state] [tab] [language]`
draws the page to a picture without a head unit.

`node tools/fakes.js <render.sock> <patch.sock>` runs both fakes by hand;
Enter starts or stops a fake CarPlay stream.

| Path | |
|---|---|
| `src/robertn_waze_cluster.js` | the app |
| `src/i18n.js`, `src/locales.js` | the words in the display language; the languages, written from `locales/` |
| `locales/<code>.json` | a language's words (Languages) |
| `src/waze_cluster_control.js` | the render and patch socket clients and the status logic |
| `src/logs_control.js` | the logs socket client |
| `src/profile_sync.js` | the driver profile in use and its own map settings |
| `src/qr.js`, `src/qrcodegen.js` | the QR code PNG; Project Nayuki's generator (MIT, `LICENSE-qrcodegen.txt`) |
| `tools/` | build, fakes, tests, icon |
| `package/` | the package tree (manifest, RHMI UI, config, CHANGELOG) |

### License

GPL-3.0-or-later (`LICENSE`). Third-party files keep their own licenses.

### Custom dashboard preview

Run `node apps/robertn_waze_cluster/tools/dashboard_preview.js` from the
repository root. It serves the browser-rendered control panel on
`127.0.0.1:3000` using simulated map and profile services. The browser
panel and the BMW menu use the same settings controller. The in-car
launcher needs to pass that controller to `createDashboard` and manage
its lifetime with the app's foreground state.

### Standalone upper-panel map on iDrive 7

Under **Map controls → Size and position → Standalone map**, choose **Upper panel
(covers gauges)**. This takes the area above the bottom 74 rows on a 1920 × 720
cluster. BMW's stock speedometer can be covered. Check the layout while parked.
Choose **Standard** to return to BMW's central map slot. An MGU Styles host
takes precedence, including when it hides the map.

Selecting Upper panel resets map size and zoom to 100%. The map uses the entire
incoming picture at its original aspect ratio. With a 1088 × 480 phone feed
the result is 1464 × 646. Size, position, zoom and edges still work live.
A wider source can fill more of the panel. Waze sets the geographic view on
the phone. Enlarging the destination does not request new streets or increase
source detail.
