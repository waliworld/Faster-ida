# Maps on cluster and parked media

Faster-ida implements the map side of an exclusive source switch. The Maps
on cluster app already owns the map service's local control connection.
Its adapter can call `holdMapOutputs(true)` and wait for the service's
`map_held: 1` status before giving a parked media producer the display.
At that point the map service has closed its cluster and HUD producers,
including the turn card. The phone session may keep decoding reference
frames so navigation can resume. Renew once a second through the same
owner. Device preferences can still be changed during a hold.

After the media renderer clears its last picture and releases its layer,
call `holdMapOutputs(false)`. Losing the control connection also releases
the hold. A missed heartbeat expires after three seconds on the service's
monotonic clock. The adapter should clear the media layer immediately on
loss of parked eligibility, producer disconnect or loss of the owner's
connection. `map_held` reports map output state only. It grants no
permission to play media.

## What the beem-net agent needs to supply

Please supply one sample authorized stream, its transport and codec,
dimensions, pixel format or decoder output, frame timestamps and units,
and the messages for pause, resume, end, and disconnect. Identify the
trusted vehicle-side parked/driver-distraction signal and its freshness
semantics. Supply the user-facing playback controls the source supports
and whether audio remains on the phone or follows the head unit.

The media adapter and video player depend on that interface. For an initial
bench comparison use the style's existing map window and, separately, the
standalone cluster map slot. Keep BMW warning layers and gauges visible.
Fit the picture at its source aspect ratio. Measure decoder-to-display age,
missed frames, and gauge frame gaps with a moving clip, then repeat across
disconnect, exit from park, and map resumption. A media producer should
discard late frames and release its own picture when eligibility expires.

## Observing applied placement

In the local Maps on cluster controller, read `controller.mapWindow()`
and subscribe to `controller.on('map-window', onChange)`. A non-null
value contains x, y, w and h. Save the last valid box before requesting
a hold. The controller clears it on hold, hide or disconnect. Treat the
null notification as invalidation. Check the hold acknowledgement and
vehicle eligibility separately. The menu's Video preview means the map
outputs are held. It cannot confirm playback. The interface is local to the app process.

On iDrive 7, use `controller.mediaWindow(sourceWidth, sourceHeight)` before
the hold when the video's aspect ratio is known. It returns a fitted rectangle
and target. In standalone upper-panel mode it uses the applied size and anchor
and reserves rows 646–719 even for a wider or taller video source. In a style
window it fits within the requested window above the strip. Cache the result
while transferring ownership and discard it when the vehicle loses parked
eligibility or the adapter disconnects. Playback still belongs to the media
producer.
