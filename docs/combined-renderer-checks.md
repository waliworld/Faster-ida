# Cluster renderer 1.9.20 bench checks

The Store now supplies the compact rectangle protocol through the shared
renderer. The [client example](../native/cluster-render/PROTOCOL.md#compact-rectangle-geometry)
describes which style elements qualify. A map or an existing style that
uses its original drawing commands keeps its existing path.

## Geometry submission

The same 512 opaque rectangles, in four disjoint parts on one mesh,
were submitted with each version's JavaScript client under Node 8.17.0.
Each measurement started a new local host service. The order alternated
over eight pairs. The times are medians from the call to submit the scene.

| Measurement | 1.9.19 ordinary mesh | 1.9.20 compact |
|---|---:|---:|
| Geometry bytes on the local socket | 63,576 | 5,700 |
| Submit | 7.49 ms | 2.84 ms |
| Status reply | 7.75 ms | 3.12 ms |
| Renderer reported shown | 258.25 ms | 253.67 ms |
| Bytes for 60 subsequent color updates | 7,410 | 7,410 |

The geometry test compared the expanded positions, colors and indices with
the ordinary path for 1, 48, 128, 512 and 2,048 rectangles. Reconnecting
between new, older and new services sent the correct format once each.
Separate software GLES comparisons of spaced and overlapping rectangles
matched RGBA output across the tested palettes and color restoration.

## Existing style commands

Six alternating seven-second runs per version and map condition replayed
48 synthetic layers at 60 ticks per second with uniform and position changes.
The moving map offered a 960 × 472 image every other tick. There were
no command refusals or lost gauge layers in these runs. Times below are
the intervals between **client** ticks on the host, 2,514 per table row.

| Map | Renderer | 99th percentile | Longest | Intervals over 33.33 ms |
|---|---|---:|---:|---:|
| Moving | 1.9.19 | 19.76 ms | 43.27 ms | 1 |
| Moving | 1.9.20 | 19.18 ms | 42.30 ms | 4 |
| Off | 1.9.19 | 18.98 ms | 48.54 ms | 1 |
| Off | 1.9.20 | 18.94 ms | 41.76 ms | 3 |

The worst gaps shortened while the number of long intervals increased.
The shared host and simulated display cannot establish a smoothness gain
for existing styles. The improvement measured here applies to the initial
submission of eligible geometry. No phone feed, artwork, upload budget
or display limit was changed to obtain these results.

## In-car verification

With the car parked, confirm the Store update resolves both dependencies,
then test iDrive 8.5 with a moving navigation preview and with the map off.
Cycle Waze, music and Waze with the BC button, check the first frame's
placement, then change the accent color. Check the gauges, warnings and
lower strip throughout. Capture Save logs and compare video of the actual
display for any stock-screen return, stall or repeated startup animation.
