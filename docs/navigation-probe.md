# Speed limits, turn guidance and media on iDrive 7

## Decision for the MGU Styles agent

Keep the BMW speed-limit display visible. A camera sighting alone does not establish the rule for the current road. Verify that this particular car exposes either the instrument cluster's active, unit-qualified limit or a navigation value with current-road and validity information. Treat a camera report as a separate observation. This release has no live speed-limit overlay.

[Cluster-threeads 0.22.16](https://github.com/adivro-hub/Cluster-threeads/tree/231c8244fed7022ae55165e75273f35e1ba992f6) identifies a useful camera event. Thank you to the Cluster-threeads authors and the Redline contributors credited in their navigation module. Faster-ida doesn't import their runtime, player, telemetry, images or fonts.

- [Camera subscription and history](https://github.com/adivro-hub/Cluster-threeads/blob/231c8244fed7022ae55165e75273f35e1ba992f6/apps/threeads_cluster/main.js#L650-L678) identify the service as `de.bmw.environmentalmodel.SignRecognitionFrontCamera`, instance `1`, event `TrafficSignRecognitionFrontCamera`. The authors removed the earlier numeric limit display for reliability reasons.
- [Their decoder](https://github.com/adivro-hub/Cluster-threeads/blob/231c8244fed7022ae55165e75273f35e1ba992f6/apps/threeads_cluster/layout.js#L386-L416) reads up to 20 sign slots and a unit. Its filter uses 20–150, rejects explicit units other than `KM_H`, allows missing units and can retain an earlier reading. It cannot validate a US mph sign.
- [The 0.22.16 journal](https://github.com/adivro-hub/Cluster-threeads/blob/231c8244fed7022ae55165e75273f35e1ba992f6/docs/journal.md#L5-L16) separately disables stop and yield alerts after late reports, often only 4–6 m ahead. Those are different from numeric speed limits.
- [Their navigation code](https://github.com/adivro-hub/Cluster-threeads/blob/231c8244fed7022ae55165e75273f35e1ba992f6/apps/threeads_cluster/nav.js#L134-L145) specifically skips speed-limit route events as turn instructions. Seeing these names in an interface does not prove the current limit is supplied. Faster-ida's CarPlay notes mention a `showSpeedLimit` display preference on one build. It does not deliver a numeric speed-limit stream to MGU Styles.

### An optional, local measurement

[sign_observer.js](../tools/sign_observer.js) is a developer tool outside the Store packages. It has no startup side effects. Run `node tools/test_sign_observer.js` for synthetic tests. If the style's signal adapter supports the same interface and diagnostics are enabled, the other agent can review this example for a temporary, read-only session.

```js
const camera = require('./sign_observer');
const sub = await camera.observe(ctx.signals, summary => {
    // Retain only a bounded local sample. Never feed this to a sign widget.
    samples.push(summary);
    if (samples.length > 60) samples.shift();
}, log);
// During teardown, also on cancellation or a profile switch
if (sub && sub.shutdown) await sub.shutdown();
```

If there is already a camera listener, use `camera.inspect(event)` in it instead. No extra subscription is required. Each summary records the reported unit, unconfirmed values and distances ahead, counts of supplemental restrictions, withdrawals and rejected readings. It omits locations on the road network, vehicle identifiers, images and raw payloads. A count of zero is not an unlimited road. The observer never picks a winner or carries a value forward.

For validation compare the BMW sign, observed limit, reported unit, sign type, validity and time of change on recorded inputs. Check mph and km/h, ramps, parallel roads, school and truck restrictions, multiple signs, withdrawals, missing signals, a cancelled route and cold starts. Do not infer units from the speedometer. Suppress any proposed display when the source becomes stale, disagrees, reports conditions that cannot be assessed, or changes road without a fresh applicable value. No change was made to MGU Styles.

## Turn guidance

[Cluster-threeads reads the BMW route list and lane rows](https://github.com/adivro-hub/Cluster-threeads/blob/231c8244fed7022ae55165e75273f35e1ba992f6/apps/threeads_cluster/nav.js#L7-L44). Its [second turn checks](https://github.com/adivro-hub/Cluster-threeads/blob/231c8244fed7022ae55165e75273f35e1ba992f6/apps/threeads_cluster/nav.js#L282-L324) are especially useful. Faster-ida 1.16.19 uses the CarPlay list that Phone map service already receives. It adds no route queries. An MGU Styles theme that draws its own directions must leave the hosted turn card enabled to use the service's presentation, and should avoid drawing a duplicate.

For lanes the next evidence needed is a validated `currentLaneGuiding` sample from Guidance or ProjectedModeGuiding with the active provider. Check recommended lane, alternate arrows, empty rows and route end. A directional turn is insufficient to infer which lane to take. The reference reports no turns in its Waze test. Actual data availability depends on the app and session. Check Apple Maps or Google Maps as a control.

## Media

The public tree at that commit contains no Netflix playback implementation. Its [video protocol](https://github.com/adivro-hub/Cluster-threeads/blob/231c8244fed7022ae55165e75273f35e1ba992f6/kit/renderd/PROTOCOL.md#L145-L190) lets another player supply frames to the head-unit display. The useful ideas are fitting the image with its aspect ratio intact and taking the newest frame instead of accumulating a queue. It supplies neither a content source nor authorization to mirror protected streams. Keep the [existing Beem-Net handoff](beem-net-media.md) for eligible parked playback.
