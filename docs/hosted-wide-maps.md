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

The Waze on Cluster service defaults to `tex_size = 1088x480`. Its decode
configuration also accepts `tex_size = 1632x720` for comparison with a
compatible wide stream. This setting selects the decoder’s output canvas.
Confirm the phone’s input dimensions in the decoder sequence log before
judging picture quality. A 1088 × 480 phone stream enlarged into the wide
canvas has no additional detail. The stock map slot uses a 1088 × 480
atlas even in wide mode.

On iDrive 8.5, use the same route with the map off, the current map window,
and the wide window at 100% zoom. Compare labels on the same stretch of
road, record visible long frame gaps on the cluster, and save the map and
renderer logs. Compare frame age, scale time, and upload holds with the same
packing settings for each run.
