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

Maps on cluster 1.7.21 and Phone map service 1.16.15 add an optional
**General → CarPlay → Size → 1632 × 720** request. Choose it while parked
and follow any restart prompt. Leave the installed decoder configuration
at its standard 1088 × 480. A change of style or BC view never renegotiates
the phone connection. The default request stays at 1088 × 480.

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
