# Changelog

## Unreleased

## 1.9.27

- Verify the renderer before replay in both clients. Reject mismatched phone producers and clear stale source reports.
- Add on-demand capacity and shader-wait reports for style changes. Check panel effect capacity before compiling and preserve the current layer limits and shader pacing.
- Add a four-component integration check and support pre-approved renderer pairs for staged Styles updates.

## 1.9.26

- Match the build identifier of Phone map service 1.16.24. No drawing or scheduling changes.

## 1.9.25

- Identify the active Faster-ida renderer by provider and source revision in hello. Relay the phone service's own revision and let Styles compare the two without additional polling.

## 1.9.24

- Let a style subscribe to the phone service version and current source size before it opens a map. Send changes and replay the latest snapshot to new subscribers. Invalidate the size on stream loss, publisher loss or conflicting feeds.
- The client supports watchMapSource() and the installer helper can use the direct service identity. Existing map_ready and fallback behavior stay in place.

## 1.9.23

- Confirm requested map placement after a matching picture flushes. Expose renderer identity and version. Supply the MGU Styles install and navigation helpers.
- Skip unchanged top and bottom rows of the destination bank during packed map motion. Retry failed uploads in full.
- Accept Beem-Net's 500 ms timeout, fit its video inside the requested window above the reserved strip and narrow its partial writes.

## 1.9.22

- Keep small changes to hosted maps sharp by sending the changed area before resorting to motion compression. Speed up motion packing on supported CPUs.
- Reduce repeated work on mesh text and colour updates. Show the longest observed wait for map upload capacity in the video layer status.

## 1.9.21

Hosted maps with two extra scan lines such as the 916 × 602 iDrive 8.5 window can use temporary motion packing during fast pans. Keep the whole window and restore exact pixels after motion. Fall back to exact uploads when the extra buffer would exceed the memory budget.

## 1.9.20

The shared renderer accepts compact batches of opaque rectangles from Scene clients. The bundled client negotiates the format on each connection and falls back to ordinary mesh geometry on older services.

## 1.9.19

Keep upload totals when a style replaces a map layer or a composite buffer between samples.

## 1.9.18

Save logs includes renderer upload bytes, frame writes and budget holds in counters.txt. The renderer updates this small RAM file once per active second.

## 1.9.17

- Add square, rounded and capsule map outlines to the existing video mask. A shape change keeps the uploaded map texture and honors the style’s outer boundary.

## 1.9.16

- Complete a visibility swap in the same client read when the replacement is shown before the outgoing layer is hidden at capacity. Skip unchanged visibility messages.
- Support live video edge fades. Add a JavaScript mapWindow helper for wide, custom, hidden and BMW views.

## 1.9.15

- Skip the canvas visibility scan on panels that use only draw-once canvases. Build the layer stack with fewer allocations and check drawn layers in a single pass, retaining the previous order during fades.

## 1.9.14

- Styles can prepare up to 16 hidden replacement panel effects alongside their regular layers during a center change. Showing them uses the existing limit of 64 regular layers per client. All staged effects count toward the service limit of 96.
- When cycling center views with the BC button, keep a hidden phone map assigned to the panel while the style replaces its last drawn layer or opens a new Waze window over the existing gauges. A request to release the map to BMW still takes effect immediately.
- The renderer log records the client, operation, reference and reason when a request is refused, with repeated messages rate-limited per connection.

## 1.9.13

- Avoid requesting the stock map slot while a style replaces the layer framing its center map. The replacement or a competing host takes effect immediately, with a bounded fallback if the anchor never returns.
- A live panel that rebuilds its effect layers can reuse up to 32 recently released shader programs for 1.5 seconds. Gauges and other appearances still receive their own fresh uniform state.

## 1.9.12

- Show a waiting layer as soon as another target finishes fetching the same shader. New shaders still follow the configured pacing.
- Stage and commit only changed shader uniforms on effects and mesh parts. A failed flush keeps the pending values for retry.
- Reuse canvas layer order across frames. Changes to class, depth or membership still update the drawing order.

## 1.9.11

No changes.

## 1.9.10

A style can feather a rounded map window through its existing host request. The map keeps its GPU texture and live zoom.

## 1.9.9

Live map zoom changes video sampling on the GPU without reconfiguring the map feed. Repeated identical effect uniforms skip staging after successful application.

## 1.9.8

Effect layers that move across a stable map window reuse their stack order and still update coverage. A move that changes host overlap runs full arrangement. Repeated positions skip redundant placement and flush work.

## 1.9.7

Saved logs time socket handling, arrangement, staging and flush separately. Position-only effect updates reuse the existing arrangement when no scene or layer host can change it.

## 1.9.6

Saved logs include per-target host flush duration and refusal counts. Map submission skips long gaps in the frame clock in constant time.

## 1.9.5

With `trim_exact_video_rows` enabled, partial exact video updates leave identical rows at the edges of their changed tiles in place, saving upload bandwidth for small changes. The setting is off by default.

## 0.9.4

On iDrive 7, the cluster map no longer stays black after a head-unit restart: when BMW's navigation map fails to load into the map area, which makes the cluster hide that area, the map is mapped again and shows.

## 0.9.3

On iDrive 7, the log keeps RAMSES's own lines (the connections to the instrument cluster, the resources it asks for, warnings), up to 60 a minute naming our scenes and 60 others, and the scenes' states once a minute, so a map the cluster stops drawing while it still lists it as shown can be traced.

## 0.9.2

With a moving map on both the cluster and the HUD, the HUD's frames go as packed blocks while the cluster waits for upload, a third of the bytes, so the cluster map no longer drops to half its frame rate and the HUD keeps its own. Otherwise a HUD video goes exact, alone past the cap too.

## 0.9.1

The log file on the head unit's flash takes at most 512 bytes a second (64 KB in reserve), so no run of repeated lines can wear it; the journal still gets every line. A display that keeps refusing writes or flushes is logged at most once every 10 s, and the RAMSES lines past 30 a minute are counted in one line with the next line kept.

## 0.9.0

On iDrive 7, the instrument cluster gets new app shaders in bursts of up to 16 and the rest a few at a time, so a theme with many shaders, or the cluster coming back after a restart, no longer stalls it into another restart; an app with up to 16 shaders of its own shows at once.
On iDrive 7, an app whose layers keep making the cluster and the HUD restart is kept off them until the next ignition cycle, and the other apps keep drawing; it gets a `quarantine` event with the reason.

## 0.8.25

When the cluster keeps failing to load the map or HUD (as after the cluster restarts with the head unit), the renderer offers the picture again and reconnects to the cluster, instead of asking again forever with nothing on screen.

## 0.8.24

The remembered upload ceiling is kept per head-unit software version only.

On head-unit software without vsomeip 3 (2019 software), the service stays idle and answers every app with Not supported, instead of failing at each start.

## 0.8.23

On iDrive 7, the HUD map steps aside for all of BMW's HUD pop-ups, not only its lists: calls, apps' pop-ups such as Traffic Camera Information, and the xOffroad and M Drift widgets stay on the HUD while they show, and the map comes back 1.5 s after they go. Keep HUD map over BMW's pop-ups keeps the map shown over them, and on the standard HUD `hud_yield_slots = 0x322` in the local conf gives way to the lists alone.

## 0.8.22

On iDrive 7, the map on the cluster steps aside while the cluster shows BMW's assisted driving view (cruise control, Driving Assistant), as BMW's own map does, and comes back 1.5 s after the view goes. `map_yield_slots =` (empty) in the local conf keeps the map shown under the view.

## 0.8.21

On iDrive 7, the HUD map works with the F Series HUD (seen on a 1 Series F40) without any setting. With the new default `hud_slot = auto`, the HUD starts on slot 0x323 and moves to 0x373 (480x240, giving way to 0x371 and 0x372) when the cluster reports 0x373 in use and 0x323 not for 10 s. Cars with the standard HUD stay on 0x323 as before. The move is logged once and shown in the status. The HUD's clients reconnect once and get the new size. The three lines `hud_slot = 0x373`, `hud_size = 480x240` and `hud_yield_slots = 0x371,0x372` in the local conf still force it, and `hud_slot = 0x323` forces the standard HUD.

## 0.8.20

When the cluster's display service goes away while the map or another app's
layers are shown, the log keeps the 30 s before it second by second, as it
does for a removal.

## 0.8.19

Build checks guard against timed-wait clock mismatches on iDrive 7.
On iDrive 7, apps can open windows through every layer on the cluster with the new `cutout` op, so the cluster's own pop-ups (Check Control messages) show through a layout that covers the panel.

## 0.8.18

The cluster keeps every app's layers on screen again on iDrive 7, instead of dropping them about 10 seconds after they appear and showing them again 30 seconds later.

## 0.8.17

Cluster video, text, and scene rendering use less CPU, GPU, and memory while drawing and idling, with smaller installed binaries and fixes for animation cleanup on iDrive 7 and logging/shutdown races.

## 0.8.16

A drive that starts at an upload ceiling remembered from earlier drives writes within that ceiling from the first frame, which keeps the cluster from dropping the map every minute or so.

## 0.8.15

The cluster renderer uses less CPU and memory while drawing and idling, writes logs without stalling frames, and installs a smaller package.

## 0.8.14

A host from layers sent with `hide` and `shown` 0 hides the hosted picture
while its target is on screen with a layer of the app drawn there, rather
than putting it back on its own slot under the app's layers: a cluster
theme on a page without the map widget then has the map shown nowhere,
and Maps on cluster sends no frames for it. Any app's shown host of the
same picture wins over it, on any target. It goes back to its own slot, as
without `hide`, when that target leaves the screen, the app's layers there
all hide, or the host ends. The hello's `host_hide` 1 says the service
takes it.

A video layer's `fresh_ms`: when its target is written again after it was
not, a frame that came before waits up to that long for a newer one, so a
map shown again is drawn with its newest picture first; the target's
other layers are written meanwhile. The hello's
`fresh_ms` 1 says the service takes it.

## 0.8.13

The service runs in the head unit's slice for standard services, level
with the HMI.

## 0.8.12

`--skip` shows a scene file's animation sequence at its end on iDrive 7: at
once in an animation system without a clock of its own, also when nothing
plays in it, and within 250 ms in a real-time one (its last 250 ms play; one
already in its last 250 ms, or ended, is left as it is).

## 0.8.11

Text layers: an app sends a font once (an `r8` atlas and its glyph table)
and then only its strings; the service lays each line out (advances,
kerning, alignment, UTF-8) and draws each glyph as two triangles, so a
line holds up to 256 glyphs (64 by default) instead of 14, a change sends
the string alone, and a frame samples the atlas once for each pixel a
glyph covers. Fonts may be distance fields, sharp at any size. The text
helpers of both clients use them; the hello's `text` 1 says the service
takes them.

## 0.8.10

A scene file's layers can have a band of their own above the file: the
`scene` field `over_order` draws the `overlay` and `alert` layers in passes
from that render order up, while `ambient` and `content` layers stay at
`layers_order`. A file can then draw its own artwork between hosted content
and an overlay. Without the field nothing changes; the hello's `over_order` 1
says the service takes it.

## 0.8.9

On iDrive 7, the service keeps seeing which of its scenes the cluster draws
while the car's DLT logging is off, so a map the cluster stops drawing at a
route's start is asked for again within about 2 seconds instead of staying
black.

A scene file's own animations can be played: the edit line `--play NAME`
starts the animation sequence `NAME` the file was saved with and `--skip
NAME` shows its end at once. In an animation system without a clock of its
own, the service sets its time once a tick, so the play never depends on the
display's clock. These lines are applied once and never kept; the hello's
`scene_anim` 1 says the display can play them.

## 0.8.8

A video layer's frames go to the service through memory both share instead
of through its socket, which takes less CPU for each frame. Clients and
services without it keep sending and taking whole frames on the socket.

With nothing shown, requested or due, the service wakes less often, and on
iDrive 8 it dispatches the cluster's events less often while it offers
nothing. The status file is written only when its text changes.

## 0.8.7

On iDrive 7, a cluster app's finished animations no longer stay in memory
after its session ends: they used to pile up across sessions, a few hundred
KB each, until a later app animated enough to replace them. Once the cluster
has nothing of an app's to show, the service also gives the memory it freed
back to the system, about 1.5 MB after a session.

## 0.8.6

Mesh parts can draw instances on iDrive 7 as shipped: the cluster draws
GLSL ES 3.00 and instanced draws. `instancing = 0` in `cluster-render.conf`
turns them off. On iDrive 8 they stay off unless `id8_instancing = 1`.

## 0.8.5

A text helper for both client libraries: an app sends a font once (from
glyph bitmaps, a monospace grid or a BMFont) and draws strings from it in
effect layers, laid out with the font's advances and kerning, each change
of string under 700 bytes.

Shared values: an app's float or vector that uniforms of several of its
layers and mesh parts follow, set or animated once for all of them, so a
glow, a colour or a level drawn in many places stays in step.

Cube maps: an asset of six square faces that effect layers and mesh parts
sample by direction, for reflections and environment lighting, sent once.

A mesh part can draw lines, a line loop, points or a triangle strip as well
as triangles, and draw its geometry up to 256 times at once (instances),
for gauge ticks, star fields or rows of identical shapes sent once. What
the mesh layers on a target draw is bounded: a part's indices times its
instances, a layer's parts together and every mesh layer on the target.
Effect layers and mesh parts take GLSL ES 3.00 shaders.

Animations can be eased (`ease_in`, `ease_out`, `ease_in_out`) or follow a
smooth curve through their keys, played by the cluster with nothing sent
per frame. A mesh part can follow another part or a pivot that draws
nothing, so one animation moves everything attached to it. On iDrive 7,
replacing or stopping an animation (a needle sent a new value) no longer
makes every animation on the cluster again each time: a replacement sends
its own keys, and only once the replaced and stopped ones' keys outnumber
the live ones' are the live ones made again, a few at a time. Animation keys
go within a share of the upload cap of their own, split between the
targets, so animations and writes never wait on each other, and together
stay within the cap.

## 0.8.4

The cluster map no longer keeps disappearing about 2 seconds after it shows,
which could go on for minutes after a head-unit restart with a cluster theme
installed. The service no longer takes the map down as not drawn while the
car's logging has RAMSES's messages turned off, since it cannot see then
whether the cluster draws it.

The C++ client library sends every repeated map frame to a service without
repeats, also one that comes while the frame before is still being sent;
it used to drop it.

## 0.8.3

Canvases: an app's effect and mesh layers can draw into an off-screen
picture of its own, which its layers on screen then show like an asset.
A canvas can have its own depth and stencil buffer, for masks and depth
tests that never touch the display's, and can be drawn once and kept until
something it shows or samples changes. A canvas drawn every frame is
skipped while nothing shown samples it. The client libraries send canvases
only to a service that takes them.

## 0.8.2

An app that draws the cluster with layers only, such as a cluster theme,
can show another app's picture (Waze's map) inside it with no scene file:
`host` with `into`. The picture is drawn under the app's layers, and goes
back to its own place when the app hides its layers, ends the host
(`unhost`) or exits, or the panel is taken. Of several such apps the one
drawn highest over the picture wins, and an app showing a scene file that
hosts the picture wins over them; the `hosting` event tells each app why it
waits.

## 0.8.1

Effect layers and mesh parts choose how they blend (presets such as
`premultiplied`, `max` and `subtract`, or their own factors and
operations) and which colour channels they write, and a part its depth
test. Assets can be sampled with mipmaps (the service makes the levels of
`rgba8` and `r8` assets; a compressed one brings its own), mirrored, with
each axis wrapped its own way and anisotropically. A shader is at most
64 KB.

## 0.8.0

A layer can ask for upload bandwidth while it is shown (`others_fps`): the
other apps' videos are then written at most that many times a second, 15
at the least, until the layer is hidden or goes or its app exits. The apps
held are told (`fps_cap`).

## 0.7.0

A layer can ask for its target's scene to stay loaded on the cluster while
nothing shows it, so the target appears without loading again when a layer
wants it (`preload`).

