# Wide hosted maps for MGU Styles

MGU Styles owns the map window and chooses the part of the feed to show.
Use the same client and `cr.host('panel', options)` call already used for
hosted maps. In a style that wants a wide map, pass a window, its logical
source rectangle, and optional mask dimensions.

```js
const placement = {
    target: 'map',
    x: 144, y: 78, w: 1632, h: 540,
    src_x: 0, src_y: 52, src_w: 1088, src_h: 360,
    shown: true
};

if (cr.hostMask === true) {
    placement.mask_radius = 72;
    placement.mask_feather = 36;
}

mapHost.want(placement);
```

This is an example for a 1920 × 720 cluster. Choose each style’s window
and crop after checking clearance for the dials, warnings and phone labels.
The source coordinates refer to the renderer’s logical map target, which
is 1088 × 480 on supported iDrive 7 cars. On a 1632 × 720 source atlas,
this example copies rows 78–617 at full width before upload. On the
standard input, the same request still gives a working, larger window.

Update the style’s copy of `cluster_render_client.js`. Its map placement
wrapper must forward `mask_radius` and `mask_feather`, and remember them when
checking whether a request changed. Keep the call in the existing layout
change path. It only needs to run when the window, crop, mask or visibility
changes. The driver’s live zoom controls keep using the current map texture.

## Comparing map quality and cadence

Maps on cluster 1.7.26 with Phone map service 1.16.22 requests **1632 × 720**
on a fresh supported iDrive 7 CarPlay setup. Existing installations keep their
saved size. To switch, use **General → CarPlay → Size** while parked and follow
any restart prompt. The green dot marks the size received during live playback.
Choose **1088 × 480** for a lower load. Leave the decoder configuration at its
standard 1088 × 480. A change of style or BC view never renegotiates the phone
connection. Android Auto settings are unchanged.

For a live map, read `source_w` and `source_h` from `status.json`. They
report the usable decoded pixels before the style crop, capped by the
retained canvas. When missing, use the normal 1088 × 480 placement rules.
`native_large` is 1 only with a genuine 1632 × 720 source and canvas. An
enlarged texture alone cannot supply more detail. The stock slot is still
limited to 1088 × 480.

For example, the iDrive 8.5 window below always uses the same logical
720 × 472 crop. The decoder scales its coordinates with the actual source.

| Phone map | Pixels in crop | Window | Scaling |
|---|---|---|---|
| 1088 × 480 | 720 × 472 | 916 × 602 | Enlarge |
| 1632 × 720 | 1080 × 708 | 916 × 602 | Reduce |

The service can crop and resize the large map on the GPU before upload.
It keeps the full frame for simultaneous HUD output or if the GPU declines
the crop. The existing worker can then resize it. The upload budget and
style mask are unchanged. The phone app determines label scale and geographic
coverage. More source pixels alone do not guarantee a wider view.

On iDrive 8.5, use the same route with the map off, the current map window,
and the wide window at 100% zoom. Compare labels on the same stretch of
road, record visible long frame gaps on the cluster, and save the map and
renderer logs. Compare frame age, scale time, and upload holds with the same
packing settings for each run.

## Native Large handoff and moving maps

With Phone map service 1.16.16, changes to the usable source and hosted
window can reach `status.json` without waiting for the one-second diagnostic
update. Bursts are coalesced over 50 ms. Read at the existing status cadence.
Do not read files in the frame loop or reissue an unchanged host command.

For Waze → music, send `shown: false, hide: true` on the same frame as the
centre change. Restore the placement on the frame back. Keep the panel and
gauges up. The hidden map releases its layer, but the service can keep the
last accepted Native Large hardware crop at the unseen rate. A different
crop or output size discards that picture. HUD sharing and software fallback
still work from the full frame.

Renderer 1.9.21 can use temporary motion compression for a hosted map
916 × 602 pixels in size. The two final rows share one final four-row block.
No visible row is trimmed or stretched. This uses 276,632 bytes per packed
picture, within the existing upload policy. The first picture is exact.
If many tiles change together, compressed updates can soften labels until
the exact picture returns when motion settles. The map stays on the exact
path if motion packing is off or there is no room for the extra scratch
buffer at admission. Use 100% zoom for the most detail in the supplied crop.

### Native Large as the initial request

With Cluster renderer 1.9.24, the seven-second synthetic iDrive 8.5 replay
kept all 64 theme layers and reported no refused map updates. The moving
stripe and band cases each sent 210 map updates at both sizes. Two full-field
pan runs in opposite order gave these results.

| Source | Updates sent per run | Longest map budget wait | Longest client interval |
| --- | --- | --- | --- |
| 1088 × 480 | 208, 209 | No holds | 68.88 ms |
| 1632 × 720 | 157, 157 | 47 ms | 32.78 ms |

In each Large pan, 53 unsent updates were replaced by newer pictures. The
map reached the shared upload limit even though the theme stayed active.
The other Large runs included a 56.48 ms client interval in the stripe case.
Client timing includes host scheduling. These counters do not measure the
physical display or phone decoder. Keep the existing upload limit and
compare actual source dimensions, map waits and gauge gaps in the car.

### Reproducing the host test

Build `build/host/host_service` under `native/cluster-render` for the two
versions. Run the same current test script with each service binary.

```sh
node js/test/cadence_replay.js build/host/host_service large
node js/test/cadence_replay.js build/host/host_service large pan
```

Use `standard` to compare the same window with a smaller source, or `off`
for the gauges alone. The fake display uses 64 synthetic layers and a
30 Hz map in a 60 Hz client loop. The map inputs are already cropped.
Four seven-second runs per case alternated the two versions. Counts are
updates sent by the renderer out of 840 changes. One repeated initial
picture per run is excluded.

| Native Large replay | 1.9.20 | 1.9.21 |
|---|---:|---:|
| Moving stripe | 840 | 840 |
| Moving grid across all tiles | 286 | 625 |
| Longest client interval, stripe | 36.70 ms | 39.02 ms |
| Longest client interval, grid | 48.88 ms | 29.58 ms |

No synthetic gauge layer dropped out and no writes were refused. Each
version had one stripe interval above 33.33 ms. The grid still exceeded
the link budget and 215 updates were superseded with 1.9.21. These client
intervals include host scheduling. They cannot tell when the instrument
cluster presented a frame.

Separately, alternating the 1.16.15 and 1.16.16 CPU filters on 16 generated
frames per batch gave median times of 1.343 and 0.600 ms per 1080 × 708 to
916 × 602 resize across 20 batches each. All 52,937,472 output bytes for
that crop matched over four rounding settings. This measures the software
filter alone. It excludes phone decoding, hardware scaling and display time.

### Renderer 1.9.22 with synthetic text

The hosted map can now leave unchanged rows and four-byte column groups
at the edges of partial writes in place. It compares against the last
successful upload before deciding whether the frame needs compression.
This keeps the existing map dimensions, crop, zoom, noise threshold and
upload cap. The first and recovery pictures still go whole. In a sparse
test, 75 isolated one-byte marks needed 300 bytes of exact writes together.
The test also checks the final chroma byte, a refused flush and recovery.

Run the current replay script with each host service as above.

```sh
node js/test/cadence_replay.js build/host/host_service large light mesh
node js/test/cadence_replay.js build/host/host_service large pan mesh
node js/test/cadence_replay.js build/host/host_service large light grouped
node js/test/cadence_replay.js build/host/host_service large light effects
```

Each scene has 37 gauge effects and 27 synthetic twelve-slot labels with
a shared atlas. The client changes glyphs ten times per second and all
label colours twice in seven seconds. The mesh versions assert exactly 27
geometry uploads including startup. Four runs per row and version
alternated service order, with 840 map changes offered per case.

| Map and 27 separate mesh views | 1.9.21 | 1.9.22 |
|---|---:|---:|
| Stripe updates sent | 836 | 837 |
| Stripe upload, total KiB | 84,952 | 48,606 |
| Stripe, longest client interval | 83.79 ms | 76.51 ms |
| Stripe, client intervals over 33.33 ms | 3 | 6 |
| Grid updates sent | 626 | 630 |
| Grid upload, total KiB | 162,496 | 162,326 |
| Grid, longest client interval | 57.27 ms | 49.34 ms |
| Grid, client intervals over 33.33 ms | 5 | 4 |

The stripe used 42.9% fewer bytes per sent update with zero budget holds
in either version. Timing varied between runs. The full grid still hit
the cap, with a longest observed map budget wait of 46 ms on 1.9.22.
The layer status measures this from the first blocked stage attempt until
the next allowed attempt, including scheduling between checks. It applies
to the current map layer. Save the status before switching the map away.

The alternative stripe runs on 1.9.22 used three nine-part views (40 total
layers) or 27 effect labels (64 total). Both sent 840 updates. No style
layer disappeared and no write was refused across these 24 runs. This
replay uses the host fake display, synthetic inputs and the normal host
compiler flags. It measures client timing and renderer work. It cannot
establish a GPU advantage for either layout or measure what the driver
sees. Compare on the same car before changing the style.

In a separate CPU test with SSE4.2 enabled, motion packing produced the
same bytes as 1.9.21 for 48 generated 916 × 602 pictures. Across 16
alternating batches per version with three threads, median packing time
went from 0.792 to 0.757 ms for the grid and from 0.737 to 0.702 ms for
the street pattern. The slowest batches varied, particularly on random
noise. These are host CPU measurements.

## Turns and arrival time

With an active route, Maps on cluster can draw the next arrow, distance,
road name, arrival time and time remaining inside the hosted map. The car
must supply a valid arrival time for the ETA segment to appear. Between instructions an active route with a validated ETA shows a compact arrival-time and time-remaining card. Choose
**Turn card** in Maps on cluster for top, bottom or off. Existing styles
get the driver's choice automatically. A style that draws its own guidance
can pass `turn_card: 0` in its layer-host request using the updated client.
Forward and compare that field wherever the style caches its placement.

The card is a separate image. Its placement is independent of map zoom. It uses its native 360-pixel width when that fits, shrinks uniformly
in a narrower window and hides below 240 × 96. Changes in guidance update
only the changed rectangle of the image. A new video frame does not redraw
the text.

## Checking a slow style start

Save the renderer status before and after opening iDrive 8.5. Subtract the
two `shader programs since service start` readings within the same renderer
session. The counts distinguish newly compiled programs from requests that
reused a live program. Compare the style's **Last start** wait, make and
show times, plus the time from pressing start to the first moving gauges
on the same unit. A renderer flush can precede visible presentation.

## Fast switches and wide layouts

A style using the 1.9.16 JavaScript client can call
`cr.mapWindow('wide', {turn_card: 1})` for the 1632 × 540 layout above
with a 180 px corner radius and 52 px fade. Only use it when the style
reserves that space. Pass `mask_radius: 0, mask_feather: 0` to leave the
edge choice to Maps on cluster. Use `cr.mapWindow('window', placement)`
for a custom rectangle. Use `'hidden'` when switching to music or an empty
center and `'bmw'` to return control to BMW. Retry on the ready event
when the call returns false. A true result means the client accepted the
request. Check the renderer response for actual placement.

The helper skips identical requests. Keep the same renderer connection
and gauge layers. For a color change, set the existing shader uniform.
Prepare replacements hidden, then hide the old effects and show the new
ones in the same socket batch. The renderer can retry a visibility-only
reveal at capacity within one read, but separate writes can cross that
boundary. Keep client-side cache invalidation on reconnect and refusal.

Map edge choices are automatic, 36, 52, 84 and 160 display pixels, capped
at a quarter of the short side. Standard follows the style’s mask. With a
selected shape, the style’s radius and fade are minimums. Turn cards
offer 80, 100, 110 and 125 percent size and left, center or right at top
or bottom, constrained by the available area. These new preferences are
shared on the head unit. The preview illustrates placement using a sample
route. Zoom out returns to the supplied crop at 100 percent. More streets
need a wider source crop or a phone-side camera change.
