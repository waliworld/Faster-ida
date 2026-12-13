# MGU Styles integration on iDrive 7

## Install once

In MGU Store refresh **waliworld/Faster-ida → main** and update **MGU Maps** while parked. Follow the Store's restart instructions. Use one renderer and one phone service. The normal renderer includes the compact mesh path. No Scene Lab, selector or second renderer is needed.

For the release that adopts verified startup, merge these minimums into the MGU Styles Store requirements. Keep its other dependencies and update the bundled client in the same release.

```json
{
  "cluster-render": "1.9.27",
  "waze-on-cluster": "1.16.25",
  "robertn_waze_cluster": "1.7.29"
}
```

Beem-Net is optional. The Maps app requires both tools and the phone service requires the renderer. MGU Styles has a separate release. Its maintainer must adopt these requirements and confirm how its Store resolves dependencies across sources.

The tools retain the same component IDs, units and sockets as earlier versions. Two repositories can offer the same ID. The Store should install one provider for each ID. Prefer Faster-ida when selecting these updates. If another provider is active or the Store refuses a provider change, leave the working display running and report the conflict. Do not remove the style, kill another service or start a parallel renderer. An old **Use Scene renderer** selector can override the shared renderer at startup. See [upgrade guidance](../store-packages/README.md#upgrading-from-earlier-versions).

## Verify installation and runtime separately

Use the renderer's bundled [client](../native/cluster-render/js/cluster_render_client.js) and [integration module](../native/cluster-render/js/styles_integration.js). Apps which bundle their own client need to refresh their copy. These modules open no connection on import.

```js
const integration = require('./styles_integration');
const result = integration.checkFamily(stylesVersion, installedRows, cr, phoneStatus);
```

- Pass actual installed rows with id, version and optional repository in owner/name format. Never pass the list of available downloads. If inventory is unavailable, pass null. Each required ID is reported as ok, missing, update, conflict, provider or unknown.
- Use the existing renderer connection and current phone service status from the active integration. Pass null on disconnect. The map control socket is single-owner. Do not take it from Maps or Beem-Net for a diagnostic.
- The renderer hello reports implementation, renderer_version and map_ready. The phone status reports service_implementation and service_version. The Maps app logs the phone identity once per connection or change.
- On the 1.9.27 and 1.16.25 pair, the renderer hello supplies provider and build_id (cr.provider and cr.buildId). Phone status and map_source supply service_provider and service_build. Both providers should be faster-ida. Both build strings should match the [source revision](https://github.com/waliworld/Faster-ida/commit/44e68ce17e87f8f17c9c7b0814e68dce012faddc) for this release. The matchedBuild flag checks equal valid revisions on a compatible live pair. Compare with the expected revision separately when identifying a specific release.
- A [Store alias](mgu-maps-install.md) is a separate installation. A per-car release can require its actual ID after checking its owner and version, alongside the same two required tools. Never infer the owner from a suffix. The default inventory check remains conservative and looks for the canonical ID.
- Pass the running Styles package version. The Styles minimum is 3.30.15, the last confirmed release baseline. The existing three-helper check is also available through integration.check. The four-component result requires a supported Styles version, all three installation rows, an approved handshake, both live native versions matching their installed versions and equal build IDs. Missing inventory is unknown. An inactive phone means the full check cannot yet pass. Use this for diagnostics, never as the condition for starting gauges.
- The handshake checks compatibility. The build string is self-reported. Use Store package hash checks during installation.

## Start and reconnect

Register listeners before connecting. On every connection the JS client sends only hello until the renderer matches the bundled pair. A valid connection replays the latest kept state once and emits verified(pair), then ready. Start the gauges on ready without waiting for a phone, inventory read or timer. On mismatch(reason) ask for an update on the head unit and keep the BMW cluster available. Clear old callbacks and requests on disconnected. The C++ client checks the same native release before replay. A rejected phone publisher cannot supply map dimensions. A source conflict or withdrawal invalidates its current placement.

For a rolling upgrade, distribute the Styles client first with explicit adjacent pairs in the optional third ClusterRender constructor argument. Each entry has renderer, phone and build properties copied from verified release metadata. Never learn an allowed build from the peer being checked. Only approved native releases at or above these floors can be added. Without that list the client requires its bundled pair. The phone and renderer must always be updated together. Each Store release of the tools that changes the build ID also needs a refreshed client or preapproval in Styles.

## Switch without guessing the shader queue

Call cr.requestCapacity(false) once before a switch. A positive ticket identifies the response on the capacity event. Zero means unavailable. Save a switch generation and ignore older replies. The latest request replaces earlier requests on this connection. Capacity is a snapshot and other clients may consume it. Preserve refusal handling for “too many layers”.

| Field | Meaning |
|---|---|
| hidden_free | Additional hidden panel effects that fit both client and global limits |
| regular_free | Existing staged layers that could become regular before releasing old ones |
| regular_add | Additional ordinary layers that fit all slot limits |
| total, mine, regular | Global use, this client's total including canvas children, and its regular use |
| pixel_bytes_free | Remaining shared pixel bytes |
| waiting_shaders | This client's layers held by shader pacing, including hidden layers |
| unattached_effects, failed_layers | Effects without a graph attachment and layers with an attachment error, counted separately from pacing |

Stage only what fits. After the last staged write call cr.requestCapacity(true). If waiting_shaders is positive, a second event with the same ticket follows when pacing clears. Keep the old style until replacements are ready. Check layer errors and required assets too. Zero waiting does not prove presentation. If the scene cannot attach, cancel or defer the switch with a bounded recovery path. Never loop on a timer to poll capacity. Keep the startup message first in creation order and keep BC, color and zoom changes in place.

The 16-shader burst and 125 ms refill are shared across clients and targets. Hidden effects on an attached scene can spend tokens. The defaults stay at 64 regular per client, up to 16 extra hidden panel effects, 96 globally and 16 MiB of shared pixel storage.

## Receive the phone size before placing the map

The renderer can relay phone service identity and decoded size changes over the same connection as host requests. Subscribe once at startup, even before connect. The first event is the current snapshot. Existing versions without this capability continue to support the status file.

```js
cr.on('map_source', event => {
    // Use this only as a size hint for the next placement.
    const known = event.available === 1 && event.source_w && event.source_h;
    rememberSource(known ? { width: event.source_w, height: event.source_h,
        large: event.native_large === 1 } : null);
});
cr.on('disconnected', () => rememberSource(null));
if (typeof cr.watchMapSource === 'function') cr.watchMapSource();
```

The theme supplies rememberSource. Register listeners once. On ready, check cr.mapSourceEvents. A missing size means unknown. Never substitute Standard for a missing size, rebuild a style on a hint or treat a hint as a visible frame. Keep 1088 × 480 logical source coordinates and preserve the theme's default fit. Use map_ready for the actual presentation gate. Unsubscribe with cr.watchMapSource(false) on teardown if the client stays open. Remove the listeners too.

The latest event is cr.mapSource. The installer check can use that snapshot for the running service version when the cluster feed is connected. A publisher conflict makes the runtime check fail. The status file remains available for startup, legacy and diagnostic use. An inactive cluster feed, including a media hold, may have no publisher even with the service installed. No extra control connection is needed.

## Switch the center without rebuilding the gauges

Create one gate per renderer client. Choose the placement once per change. Use the currently confirmed source dimensions while the same stream is alive. Clear that cache on a real stream change. Keep the previous compatibility logic for fallback.

```js
const gate = integration.mapGate(cr, (state, box) => {
    if (state === 'ready') revealMapInStyle(box);
    if (state === 'fallback') useExistingReadinessCheck();
    if (state === 'idle') cancelPendingReveal();
});
gate.place('window', { x: 500, y: 62, w: 916, h: 602,
    src_x: 184, src_y: 0, src_w: 720, src_h: 472 });
```

The callback names above belong to the theme. Keep gauges and warning visibility independent of map readiness. A waiting callback means the request is pending. Use `gate.place('hidden')` for music or no map and `gate.place('bmw')` to release the hosted map. Call `gate.shutdown()` on teardown and retain the style's normal unhost cleanup. Reconcile with the active center after reconnect or ownership loss.

The gate adds a new positive placement ID to each visible placement. The renderer issues its own token per live grant. The phone producer echoes the token on the video layer. The renderer confirms the actual rectangle to the requester once the direct hosted video has a matching visible, flushed quad. A map_window status can arrive earlier. A same-size move may reuse the current picture. This acknowledgment cannot prove physical scanout or the freshness of every source pixel.

Fallback runs immediately on older clients or after 350 ms by default for a slow or unsupported producer. The third argument to place can override this within 1–2000 ms. Fallback does not force an early reveal, restart a panel or send another placement. A late matching event can still resolve the same pending request. Composite video and other producers without the echoed token rely on fallback.

## Navigation and optional video

- Subscribe only to the active provider with `await integration.watchLanes(signals, 'guidance', receive, log)` or use `'phone'` for projected guidance. Use `integration.lanes(value)` in an existing currentLaneGuiding subscription if one exists. On a new maneuver, provider change, stale navigation or route end, clear the row and shut down the old subscription. Guard asynchronous starts against a changed route. An empty event clears the row.
- Use `integration.laneGeometry(row, w, h)` only on changes. It returns indexed positions and colors for a single reserved mesh part using the existing scene.js shaders. The theme owns placement and layer budget. Hide on null or stale input. The part geometry update limit is once a second. Hide stale arrows immediately and coalesce rapid replacements. See the [16-lane test](../native/cluster-render/js/test/lane_mesh.js). Restricted lanes never receive a recommendation. Real provider fields, arrow orientation and recommendation indices need on-car validation before enabling this in a theme.
- Keep BMW speed signs visible. `activeLimit(sample, road, now)` is an input validator for a future confirmed adapter. No current-road BMW source has been verified. It requires an explicitly valid, applicable, unconditional bmw-active-road sample with a matching road key, MPH or KM_H and a monotonic timestamp under 3 seconds old. Reevaluate on every road change, withdrawal and expiry. Do not convert camera sightings to this format. See [signal evidence](navigation-probe.md).
- Beem-Net owns playback eligibility, capture and the media hold. Maps releases control only for the existing handoff. The optional media-window event tracks the 320 × 180 peer's fitted rectangle. The renderer accepts that producer's 500 ms expiry and fits video on creation and movement inside the requested area, keeping the bottom 74 panel rows clear on iDrive 7. The player must stop on eligibility loss. No change to playback authorization.

## Bench evidence and remaining checks

A seven-second synthetic replay used 64 layers and the same upload budget on the host display simulator. The table counts sent map updates. A newer frame may replace a queued frame under load. The comparison used the baseline at 404f617 and the new upload code. Timing dependent counts vary between runs.

| Synthetic movement | Video input | Sent before | Sent after | Superseded before → after |
|---|---:|---:|---:|---:|
| Moving grid, fixed 100-row margins | 916 × 602 | 157 | 210 | 52 → 0 |
| Full grid pan | 916 × 602 | 158 | 157 | 51 → 53 |
| Moving stripe | 916 × 602 | 209 | 210 | 1 → 0 |
| Full grid pan | 720 × 472 | 210 | 209 | 0 → 1 |

There were zero reported theme-layer losses in these runs. The full pan on the larger surface still hit a 45 ms map budget wait. Packed rows matched a complete repack byte for byte, including after a refused flush. Existing motion packing can itself lose detail. The change leaves that format and the exact refinement path in place.

Native Large 1632 × 720 is the initial request on new supported CarPlay setups. It can improve detail if the phone delivers it. It supplies 2.25 times as many source pixels and can increase load. The test compares representative output textures and excludes physical phone decoding and cluster scanout. Keep saved choices, including Standard. Use actual decoded dimensions for crop decisions and treat absent dimensions as unknown. Do not change phone mode on a BC press.

Run `node js/test/cadence_replay.js build/host/host_service large bands` under native/cluster-render after a host build. Repeat with large pan, large light and standard pan. For iDrive 8.5, verify BC cycling between Waze, music, BMW and off, same-size moves, color changes and phone reconnect. Check first visible crop, longest gaps, label clarity and uninterrupted gauges on the actual display. Test video handoff and return only while parked.

## Direct notification benchmark

Run `node js/test/map_source.js build/host/host_service --time` under native/cluster-render after a host build. The host test times a synthetic change from the publisher through the renderer to a subscribed client. It excludes phone decode, Styles layout, upload and display latency. Across local runs of 1,000 changes each, every notification arrived. Median delivery took 0.033–0.051 ms. A quiet run peaked at 1.02 ms and a run alongside other tests peaked at 27.42 ms. These timings cannot establish the car's frame rate.

## Previous Store baseline

[Catalog at 224522d](https://github.com/waliworld/Faster-ida/blob/224522d709914675ea0a7368d38b6eb08e6b8102/catalog.json) pins [these original archives](https://github.com/waliworld/Faster-ida/tree/466ae97c48e5c5711d5f27e62f7c4333a259f9db/store-assets) for comparison before direct source notifications. This records the published versions. Confirm installed versions on each car separately.

| Archive | Bytes | SHA-256 |
| --- | ---: | --- |
| [cluster-render@1.9.23.tgz](https://raw.githubusercontent.com/waliworld/Faster-ida/466ae97c48e5c5711d5f27e62f7c4333a259f9db/store-assets/cluster-render@1.9.23.tgz) | 1208467 | `9e544e4ae6348f6ae567fcd7cdeb254f0b2ef5dca59585633733cb326155d4ea` |
| [robertn_waze_cluster@1.7.24.tgz](https://raw.githubusercontent.com/waliworld/Faster-ida/466ae97c48e5c5711d5f27e62f7c4333a259f9db/store-assets/robertn_waze_cluster@1.7.24.tgz) | 1540737 | `3f66f19d76a8e06a205f6eeb98da8e218213c852e2be9edbe4f5569c2ab6c505` |
| [waze-on-cluster@1.16.20.tgz](https://raw.githubusercontent.com/waliworld/Faster-ida/466ae97c48e5c5711d5f27e62f7c4333a259f9db/store-assets/waze-on-cluster@1.16.20.tgz) | 4220834 | `7cc0009790e7a7f38548717e72d237dfee0247dfc282278ff51286f18207f6d3` |
