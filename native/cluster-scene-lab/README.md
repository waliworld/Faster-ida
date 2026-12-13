# Cluster Scene Lab

An optional developer tool introduced with Maps on cluster 1.7.17 can compare two ways to draw the same eight colored bars on the installed Faster-ida cluster-render service. The ordinary path sends eight effect layers. Scene Lab compiles the rectangles into one indexed mesh. Both paths use the same 96 × 32 area, palette, target and stacking order.

## Run the comparison

1. Use a test unit with **Cluster Scene Lab** already installed from the [previous test catalog](https://raw.githubusercontent.com/waliworld/Faster-ida/41ee4ff52deec4d54ec119853f59435bc51640e0/catalog.json). Update Maps from main. The production catalog omits the sample.
2. With the car parked, show a phone map in the standard standalone cluster map slot. A hosted map, an upper-panel map, a media hold or an inactive map makes the test unavailable.
3. Open **Maps on cluster → Logs → Renderer comparison**. Select **Faster-ida · 8 layers** and wait for its time to appear. Select **Scene Lab · 1 layer** and wait for its time. A photo of the results includes both measurements. Repeat in reverse order to check whether the first run costs more.
4. Select **Off**, leave Logs, or wait 20 seconds to clear the sample. The Store can uninstall **Cluster Scene Lab** independently. Maps and MGU Styles continue to use the installed Cluster renderer.

The time starts at scene construction after the renderer's socket handshake and ends when every sample layer has reported `shown`. The app log also records the time to build and submit the commands. Neither interval measures physical display presentation or map FPS.

The socket starts one unprivileged test service on demand. Leaving the page closes its control connection. A window or host change cancels the current sample. Each run owns its own renderer connection, and disconnecting removes its layers. The service also enforces an independent deadline and exits after the last controller leaves.

## Host test

With the cluster-render host test executable built, run `node native/cluster-scene-lab/test/comparison.js` from the repository root. An optional argument selects a different host test executable.
