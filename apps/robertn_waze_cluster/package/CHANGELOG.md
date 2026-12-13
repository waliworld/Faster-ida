# Changelog

## 1.7.30

- Skip parsing repeated diagnostic history on the controls page. Saved logs stay available.
- Wait for the phone service to confirm map control. Retry a silent connection automatically and limit unfinished messages.
- Keep delayed changes from crossing a reconnect, driver change or media handoff. Discard stale status and turn preview timers when the page closes or the service restarts.
- Keep the same renderer, Native Large map settings and optional Beem-Net handoff.

## 1.7.29

- Verify the phone service and its settings connection before sending controls or driver profile changes. Show Update needed for a mixed installation.
- Keep the original app blocked, preserve media handoff and leave the saved map size and position unchanged.

## 1.7.28

- Use MGU Maps for live and saved changes. A second Store installation displays a reminder to close the original Maps on cluster.
- Check for the Faster-ida Phone map service before sending settings, including background driver changes. Update all three Faster-ida components together.

## 1.7.27

- Maps on cluster is now MGU Maps, with a new menu tile, the same app ID and the existing settings. The new artwork comes from the MGU Styles project.
- Give the MGU Maps page first use of live settings on Phone map service 1.16.23. Release control when the page closes. Respect active Beem-Net playback.

## 1.7.26

- Include Phone map service 1.16.22 for Native Large by default on new supported CarPlay installations. Existing setups keep their size. Use General → CarPlay → Size to switch while parked. The green dot shows the received size when the map is live.

## 1.7.25

- Request Cluster renderer 1.9.24 and Phone map service 1.16.21 together so compatible styles can receive map dimensions directly. The controls, saved map size and optional Beem-Net handoff remain unchanged.

## 1.7.24

- Require Cluster renderer 1.9.23 and Phone map service 1.16.20 for a matched Store update.
- Report the connected phone service in the app log. Invalidate stale or unusable media windows on hide and support aspect-fitted placement events. Beem-Net remains optional.
- Keep the selected phone size. Standard uses less upload capacity during full-field motion. Large can show more detail when the phone supplies it.

## 1.7.23

- All options opens an in-app page with centered 70%, 85% and 100% presets. The iDrive settings list is still available there.
- For sizes below 100%, use four arrows to adjust placement or use the original nine anchors. Fit style window resets the hosted view. Full screen follows the actual standalone destination and can retry after a refusal.
- General explains both CarPlay sizes and marks the resolution actually received. Beem-Net Video releases the map control connection and shows the steps in Beem-Net. The player still chooses eligible video and owns playback.
- Keep repeated taps and delayed setting replies from switching views or losing the last choice. Recover after repeated display closes. Improve controller handling on touch-only starts.

## 1.7.22

- Open the full-screen page with touch while the iDrive controller is busy. Maps retries the controller in the background and keeps the selected tab.
- Handle display startup replies in either order. Reuse the page graphics on return visits.
- If the settings list opens instead, the Retry page row gives the reason. Save logs includes the startup result with Phone map service 1.16.17.

## 1.7.21

- General offers a choice of 1088 × 480 or Native Large (1632 × 720) for supported CarPlay configurations. The green dot marks the received picture. A request takes effect at the next normal CarPlay start.
- On iDrive 7 the Maps on cluster tile opens the full-screen page itself. The settings list is no longer shown on the way.
- A new General tab on the page has the CarPlay and Android Auto patch with its state, Own settings for this driver, Restart head unit while a change waits for one, and Logs.
- All options moved from the top of the page to General. It opens the settings list for the HUD's size and position, Android Auto's zoom and turn card, and the capture.
- Where the renderer cannot run the page, the tile opens the settings list, as before.

## 1.7.20

Install Maps on cluster to get the shared Cluster renderer and Phone map service. Save logs includes the stream and picture counters through the service. Existing map settings carry over. Logs shows the comparison controls only on units with the test service installed.

## 1.7.19

- On iDrive 7, Maps on cluster opens on a full-screen page. Choose what the cluster shows in one place: Phone map, Full screen or Off, with the HUD beside it. Map display and Turn card hold the map and turn card settings. Use touch or the controller. All options opens the settings list.
- A Video row shows on the page while a media source has the map.
- The page has a new look, matching MGU Styles: dark panels, a red accent, and a preview that shows where the map sits on the cluster's glass without drawing gauges.
- The earlier Layout preview is removed. Layout preview in the settings list opens the full-screen page. The row is not shown where the page cannot run.

## 1.7.18

Save logs includes map and renderer performance counters. The Maps runtime companion reads both projection services in parallel at shutdown.

## 1.7.17

- In Logs, compare the same eight colored bars using Faster-ida or the optional Cluster Scene Lab. Each selection reports its time to the renderer’s shown acknowledgement. Leaving Logs releases the sample.

## 1.7.16

- Select Standalone map → Upper panel on a compatible iDrive 7 cluster. It covers the stock gauges, preserves the bottom strip, and opens with the complete source at 100% zoom.

## 1.7.15

- Choose map shape, soft edges, size, position and zoom in the iDrive Map controls menu. The layout preview follows the selected shape. The companion dashboard applies zoom on first connection.

## 1.7.14

- Use Zoom out and Zoom in directly in the iDrive menu. Choose soft map edges and adjust turn card size and alignment.
- Preview a sample route with map, off and media handoff states. Changes to the applied map window are available to the local adapter.

## 1.7.13

- Layout preview is next to Show on. Its diagram now shows the zoom crop, window size, position and map status. Open it to load the graphics.
- Reset map view restores the current window and shared zoom to 100%. The menu tells you when a style is hosting or hiding the map and how to move a full-size map.
- Quick changes between menu choices register immediately. The preview accepts closer successive zoom presses.

## 1.7.12

The Maps on cluster tile opens the native iDrive list with the live map controls at the top. Choose Layout preview to open the graphical view. A map output temporarily released for media now reads “Paused for media” and returns to its current status when navigation resumes.

## 1.7.11

The Turn card setting now shows the next turn, distance, road and available arrival time inside a style’s map window. A compact ETA stays visible between turns while the route supplies it. The renderer reuses identical live shader programs while styles load. A local media adapter can temporarily release the map outputs and restore the driver’s settings.

## 1.7.10

Uses the renderer and map service with support for rounded, feathered style windows and a wider input profile.

## 1.7.9

The app opens a GPU-drawn overview when a compatible mgu-render is available. Use Zoom in and Zoom out to adjust the cluster map from 100 to 160 percent. The Settings menu retains size, position, and zoom controls.

## 1.7.8

Map size and position are independent. Choose 50–100% in 5% steps and move the map in nine directions inside its available area. The first screen keeps a stable map status while frame counters change.

## 1.7.7

Cluster layout presets work live both in a style’s map window and on the standalone map, with a separate setting for each.

## 1.7.6

Map display opens with the display choice, cluster layout and HUD controls. The layout row explains when a cluster style controls placement.

## 1.7.5

Choose a live cluster map layout in General. HUD controls appear when the HUD map is on.

## 1.7.4

The Store installs this app with the Faster-ida renderer and map timing update.

## 1.7.3

On the Logs page, a failed QR update cleans up its unused file and can retry the same hotspot address.

## 1.7.2

This local bench catalog installs the Faster-ida renderer and map producer with the Maps on cluster app.

## 0.7.1

While the turn card is on and the navigation guides with the map on the
cluster, the cluster's central display area set to Off or Assisted Driving
View leaves the card without manoeuvres; a line under **Show an example**
then says what to set instead. Needs the waze-on-cluster released with
it to show; with an older one there is no line.

## 0.7.0

**Turn card** (At the top, the default, Below the arrow or Off) draws the
next manoeuvre, the arrival time and the time left over the cluster map,
over Android Auto's only once you choose a place; **Show an example** shows
one for 10 seconds. With CarPlay, Apple Maps, Google Maps, Waze and Yandex
Maps put the car's arrow in the middle of the cluster map.
Requires the waze-on-cluster released with it.

## 0.6.21

Starts sooner and uses less memory once the Store's deploy tool builds it with a fast start: half the code to load, and its first steps run side by side.

## 0.6.20

The app opens faster and uses less background CPU and memory by preparing the Logs QR code only when Logs is opened and backing off driver-profile checks when no user is signed in.

## 0.6.19

The app uses less background CPU and memory, loads translations only for the active language, and generates the Logs QR code faster.

## 0.6.18

The Status rows say Not supported only where the patch cannot be applied,
and why: `Not supported on this head unit`, `Not supported — no cluster
display`, `Not supported — this cluster`, or `Not supported — this
CarPlay version` (`this Android Auto version`). A patch turned off with
Remove patch reads `Removed`, a cluster that shows the map by itself
`Built in`, and a failure `Failed — press Patch to try again` where Patch
can retry it. Neither section offers Patch where it is not supported or
built in.

## 0.6.17

With Own settings for this driver in use, the page loads the current
driver's settings each time it opens and follows a driver change at once,
and a Show on or HUD change is saved only for the driver in use, so it no
longer ends up in another driver's settings and comes back a few seconds
later. If the driver profile can't be read, these settings stay greyed and
the page says `Driver profile can't be read`. Requires the next
waze-on-cluster.

## 0.6.16

Android Auto: Patch, Remove patch, Zoom and Hide phone's turn card can be
changed again while a change waits for the head-unit restart; one restart
applies the last choice. The cluster map row stays on while Android Auto
still runs its patch until that restart.

## 0.6.15

When boot recovery removes the Android Auto patch because Android Auto
crashed with it, Android Auto's Status reads `Removed — Android Auto crashed`.

## 0.6.14

A Patch or Remove patch that fails shows the reason.

## 0.6.13

`Untested version` is gone from CarPlay's and Android Auto's Status: Maps
on cluster patches every software version of the car it can check, and
removes the patch by itself if the head unit then fails to start. Requires
the next waze-on-cluster.

## 0.6.12

The cluster's safe area is back to 504x368 at (286, 72); a smaller area made
Apple Maps show a black or card-only cluster.

## 0.6.11

Apple Maps and Google Maps keep their arrival time, road names and turn
card inside the part of the cluster map you can see, from the next
head-unit start.

## 0.6.10

Waze on cluster is renamed Maps on cluster, with its name translated in
every language, since it shows the map of Waze, Google Maps or Apple Maps.
Your settings stay as they are.

## 0.6.9

CarPlay's Status shows `Update needed` while the CarPlay patch on the car
lacks the arrival time on the cluster map; its Patch button adds it. With
the patch, Apple Maps and Google Maps show your arrival time on the cluster
during a route.

## 0.6.8

A plainer description in the Store: on supported cars the map turns on by
itself after you install the app and restart the head unit.

## 0.6.7

Keep HUD map over BMW's pop-ups, a checkbox in HUD. Unticked, the default,
the HUD map steps aside while BMW's HUD media and list pop-ups show, such
as the media source list, and comes back after they go; it
never steps aside for route guidance. Ticked, it stays shown over them.
Kept for the next start, and per driver profile with Own settings for this
driver.

## 0.6.6

Show on gets **Off**: the map leaves the cluster
and the HUD at once and BMW's own content comes back, with no CarPlay or
Android Auto reconnect and no restart, for a phone that keeps sending its
map after the route ends. Cluster, HUD or both again shows the map with
the phone's next frame. Kept for the next start, and per driver profile
with Own settings for this driver. While Off, the HUD's size and position
and Hide BMW's turn box are greyed.

## 0.6.5

The Store shows the app's icon while it is not installed.

## 0.6.4

Map settings per driver profile, after eroobeeroo's #41. Show on, the HUD
map's size and its position stay shared by every driver profile; Own
settings for this driver, a checkbox under Show on, gives the profile in
use its own copy, which the head unit switches to with the profile.
Unticked, the profile uses the shared settings again. Greyed while no
driver profile is detected.

## 0.6.3

The same app, built by the release that sets its version. Nothing changes
on the car.

## 0.6.2

The app's tile keeps its name in the Apps menu after the app manager stops
the app: the tile shows the name and icon the app manager gives it.

## 0.6.1

Android Auto's Patch is offered on an `Untested version` too, and patches
it; an install leaves such a version as it is. While Android Auto reports
any other conflict, Zoom out, Zoom in and Hide phone's turn card are greyed
and its Status names the conflict (`Changed by another tool`, `Not
supported on this car`, `Unavailable`), also while it is patched.

Remove patch, for CarPlay and Android Auto, is offered whenever something
of the patch is on disk, also while it waits for a restart (`Patched after
restart`). A patch waiting over the original is removed at once and the
Status reads `Not patched`; one waiting over a running patch leaves a
removal that waits too (`Removed after restart`). Requires
waze-on-cluster 0.9.1, which finds Android Auto's edit sites in any aapd
build, undoes the proven builds without their backups, and refuses a
removal of the tool while an edit of its own is left.

## 0.6.0

The map on the HUD, contributed by eroobeeroo and wesleyredhat. Show on, a
drop-down in General, chooses where the map shows: Cluster (the default),
HUD (experimental) or Cluster and HUD (experimental); with both the HUD uses
up to half the upload bandwidth, only what it needs. With the map not on
the cluster, `Cluster map: Off` and the Hide BMW's turn box checkbox is
greyed. A HUD section: `HUD map: …`, the Size slider (5 %
a step from 30 % to 85 %) and `Position: …` with Move left, Move right, Move
up, Move down and Centre, greyed while the HUD is off, and while the
cluster renderer keeps it off after errors (`HUD map: Disabled after
errors`). The settings take effect at once and are kept for the next
start, in a file of their own that waze-on-cluster 0.8 does not read, so
going back to it keeps working. These rows are in the head unit's display language, as is the rest
of the page. Requires waze-on-cluster 0.9.0.

The page's sections: General first, then HUD, CarPlay, Android Auto.
Restart head unit and its Restart row are the page's last rows, so nothing
above them moves when they show.

CarPlay's section shows `CarPlay Wi-Fi: 5 GHz` or `CarPlay Wi-Fi: 2.4 GHz`
while CarPlay runs over Wi-Fi and waze-on-cluster knows the band. On 2.4
GHz a line under it says `Audio may cut out. On your iPhone, turn Wi-Fi off
and on.` Saved logs include CarPlay's Wi-Fi band, the Wi-Fi interfaces'
counters and the kernel's Wi-Fi connection lines.

## 0.5.7

The map's capture starts at boot after the head unit's media bus is up,
ordered after BMW's own media services and never holding any of them up.
Requires waze-on-cluster 0.8.6.

## 0.5.6

When boot recovery removed a patch because the head unit kept restarting
with it, its Status row reads `Removed — head unit kept restarting`, in the
display language, also with part of the patch left, until its Patch button
applies the patch again. On a head unit that refuses the tool, `Not
supported on this car` comes first. Requires waze-on-cluster 0.8.5.

## 0.5.5

On a HIGH F car where waze-on-cluster 0.8.2 removed the patch at boot, the
update puts it back by itself: the app shows `Status: Patched after
restart`, and the map returns at the next head-unit start or drive.
Requires waze-on-cluster 0.8.4.

## 0.5.4

HIGH F head units are supported again, as every variant is; only a head
unit whose variant cannot be read shows `Not supported on this car`.
Requires waze-on-cluster 0.8.3.

## 0.5.3

Every word on both pages, and the tile's name, in the head unit's display
language: each language the iDrive 7 HMI offers, English where a language
has no translation. A change of the display language shows at once. Values
from the tools (reasons, addresses, numbers) are shown as they are.

## 0.5.2

On a head unit that refuses the tool (HIGH F, or a variant it cannot
read), CarPlay and Android Auto both read `Status: Not supported on this
car`, also while a patch from before is on disk or an apply of it waits
for the next start, which boot recovery turns into a restore; Restart head
unit stays offered while one is needed. Neither Patch button, Zoom out,
Zoom in nor the turn card checkbox is offered there; Remove patch stays.
`Cluster map: Unavailable` while the tool reports itself unsupported, and
the Hide BMW's turn box row is greyed. Requires waze-on-cluster 0.8.2.

## 0.5.1

The main page in three sections under header rows. CarPlay and Android Auto
have the same rows with the same words: `Status: …`, Patch and Remove
patch; Android Auto adds Zoom (`Zoom: 170 dpi`), Zoom out, Zoom in and the
Hide phone's turn card checkbox. General: `Cluster map: …` (the map the
shared render draws for either phone), the Hide BMW's turn box checkbox,
Logs, and Restart head unit with its `Restart: …` row. Info rows read
`Name: Value`; on/off settings are `Hide …` checkboxes; `(after restart)`
marks a value that waits for the next head-unit start. Both Status rows
use one set of words (`Patched`, `Not patched`, `Patching…`, `Patched after
restart`, `Failed`, `Not supported on this car`, …). Rows stay in place and
are greyed when they cannot act; while any change runs, every change in
both sections is greyed. Restart head unit, the last row, shows only while
a change waits for a restart; its row says when it failed, why, and when
the 10-minute limit allows the next. The log lines and the setup line are
off the main page; Start capture is on the Logs page. Restart head unit
asks the Node State Manager for a normal restart. Requires
waze-on-cluster 0.8.1.

## 0.5.0

Android Auto next to CarPlay: a line with its state (patched and its
density, off, pending, not supported on this car, untested aapd build),
Enable Android Auto, Disable Android Auto, Zoom out and Zoom in for the
density, and Hide turn card / Show turn card. Restart head unit also
activates a pending Android Auto change. Requires waze-on-cluster 0.8.0.

## 0.4.4

Hide BMW turn box: a checkbox on the main page. Ticked (the default), BMW's
own CarPlay turn-by-turn box on the cluster stays hidden while the Waze map
shows; unticked, it shows. The choice takes effect at once and is kept
across restarts and updates. While the cluster renderer keeps the box shown
(its mapping guard), the checkbox is greyed and labelled unavailable.
Requires waze-on-cluster 0.7.13.

## 0.4.3

A Logs page: Save logs saves an archive of the tools' logs, the journal
lines they keep and their status, and a phone on the car's Wi-Fi hotspot
downloads the saved archives from the address the page shows, as text and as
a QR code. Requires waze-on-cluster 0.7.11.

## 0.4.1

While CarPlay's stream is live but shows no map, the status says why, from
waze-on-cluster 0.7.2 on: "Stream lost — reconnect CarPlay", or "Stream
lost — restarting CarPlay" where the tool restarts CarPlay itself.

## 0.4.0

The page says to set Instrument cluster > Central display area to Map view:
the Waze map replaces the stock map while CarPlay streams it, and the stock
map is back when the stream ends or freezes. A frozen stream shows "Map
frozen — reconnect CarPlay". Requires waze-on-cluster 0.6.0.

## 0.3.1

The page says to set Instrument cluster > Central display area to Off: with
Map view, Route preview or Assisted Driving View there, the cluster shows its
own content in the centre instead of the map.

## 0.3.0

Installing the app from the Store installs the Waze tool and the cluster
renderer too. The tool writes the CarPlay patch as it installs, without
restarting CarPlay; until the next head-unit start the app shows "Patch
pending — reboot to activate". Enable map appears only when the patch is
off, unknown or out of date, Disable map only when it is on. When the install
leaves CarPlay unpatched (an unknown CarPlay build, or another tool starting
CarPlay), the app says why and offers Enable map. The Store can remove the
app and then the Waze tool, which restores CarPlay.

## 0.2.11

When a patch change waits for the next head-unit start, the app says so and
offers a Restart head unit button. A boot recovery service restores the
original CarPlay binary after repeated failed starts with the patch.

## 0.2.10

The map appears on the cluster by itself when CarPlay streams it and goes
away when the stream stops; there is no Show or Stop button. Disable map
turns the feature off.

## 0.2.9

Enable map sets the area where the phone places its guidance, so Waze's
next-turn banner stays visible between the gauges. Units patched with a
full-frame area are prompted to update.

## 0.2.8

The map is drawn in the cluster's native map area (1088x480), under the
gauges. Units patched at another size are prompted to Enable map again.

## 0.2.7

Enable map applies a single patch configuration, including the size the
phone renders the map at. Units on another panel setting are prompted to
update.

## 0.2.6

Enable map uses a single capture path; the capture mode row is removed.
Capture logs has its own button.

## 0.2.5

The status line reads "Patch state unknown — enable the map" until the patch
daemon reports, so the page opens cleanly.

## 0.2.4

After Enable map, the cluster stream starts with the CarPlay session. A patch
waiting for the next head-unit start reads "Patch pending — …".

## 0.2.3

The diagnostic capture window is up to 5 minutes.

## 0.2.2

Capture mode offers a UDP stream sink.

## 0.2.1

Capture logs: a bounded DLT capture, with its status and an early stop.

## 0.2.0

A capture mode choice for Enable map.

## 0.1.0

First release: a page to apply and revert the CarPlay patch, show and stop
the map on the cluster, and read both tools' logs.
