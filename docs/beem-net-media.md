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

## Using Beem-Net on iDrive 7

Maps on cluster 1.7.23 with Phone map service 1.16.18 works with the
[Beem-Net player](https://github.com/waliworld/Beem-Net/blob/4eff71cffd99df62708814d3a5d59a37784d20bc/docs/cluster-media-handoff.md).
Each app has its own source selector. For a bench or parked vehicle test, use these steps.

1. In Maps, enable Phone map and let its placement settle. Pick a size under
   **All options**. If using MGU Styles, keep its map window open.
2. In **General** or **All options**, choose **Beem-Net Video**. This ends the Maps
   control connection and its reconnect timer. Navigation continues until the player
   has eligible frames. Choose **Phone map** to cancel before opening Beem-Net.
3. Open Beem-Net while stopped in Park. Under **Media & streaming → Cluster**
   choose **Video in the Maps on Cluster layout**. Play an unprotected YouTube
   watch video in fullscreen. Leave the player in front.
4. Pause or choose **Waze / Navigation** in Beem-Net to return the cluster to navigation.
   Leaving Park or the foreground clears Beem-Net's video selection.

Beem-Net owns its parked-state checks, video capture, renderer layer and map
hold. Its current source is a 320 × 180 preview. Maps cannot remotely launch
the player or mirror arbitrary head-unit video. The Maps handoff starts no
player, decoder, socket server or background polling. The Video graphic in
Maps is an illustration. The service changes owners only after the first
connection closes. The player checks placement with the same service, then
takes the hold and sends eligible frames directly to cluster-render.

### Position compatibility

Layout codes 0–95 retain their original meanings. Precise placements use
96 + 441 × size step + 21 × vertical step + horizontal step. Size steps
0–9 mean 50–95%. Each position is 0–20 across the space left over on that
axis. The setting is shared only within its standalone or hosted mode.

The control status carries a precise standalone code in `fine_layout`.
In that case `cluster_layout` is zero for earlier clients. For precise upper
placement `fine_upper` is 1 and the compatibility `upper_panel` field is 0.
This lets the current player fit its source directly inside `map_window`
without doing a second size or anchor calculation. The Maps controller
normalizes those fields for its existing controls. The hosted view continues
to use its applied box and `hosted_layout`.

To repeat the optional socket test, run
`node tools/test_beem_peer.js /path/to/Beem-Net/src` from
`apps/robertn_waze_cluster`. It uses the actual producer code with synthetic
frames, fake Unix services, and no vehicle. Check the car separately.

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
