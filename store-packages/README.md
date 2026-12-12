# Faster-ida packages for MGU Store

Follow **waliworld/Faster-ida** on its **main** branch in MGU Store on iDrive 7.
Refresh the source and update **Cluster renderer** to 1.9.18 and **Maps on cluster** to 1.7.18.
The app uses the installed **Waze on Cluster** service 1.16.13 and pulls in
**Maps runtime diagnostics** 1.0.1. The receiver picks up the extra counters
at its next normal start. Open **Maps on cluster → Save logs** to export them.

For the optional renderer comparison, install **Cluster Scene Lab 0.1.0**.
Show a standard standalone cluster map, then open **Maps on cluster → Logs →
Renderer comparison**. Both choices draw the same sample on the installed
Cluster renderer. Scene Lab can be uninstalled separately.

### Test the preview with Maps and MGU Styles

From this same Faster-ida Store source, install **Scene renderer preview
0.1.1** alongside **Cluster renderer 1.9.18** or later. Installing the preview
alone leaves the usual renderer selected.

1. While parked, install **Use Scene renderer 0.1.0**. At the next normal
   renderer service start, the preview takes over the existing service and socket.
2. Use Maps and MGU Styles as usual. In the saved renderer log, look for
   `active renderer: faster-apps-scene 0.1.1` to confirm which engine ran.
3. To restore the usual renderer, uninstall **Use Scene renderer**. The change
   takes effect on the next renderer start. You can keep both engines installed.

The Maps **Logs → Renderer comparison** control selects how the sample is drawn
on the active renderer. Engine selection happens through the Store.

The preview packages come from development revision `4fca11f`. Their
[source patch](../store-assets/source/faster-scene-render-0.1.0.patch)
applies to Faster-ida revision `6d8f98c` in a separate checkout. This reproduces
the renderer and selector source used by the two Store packages.

### Future MGU Styles bundle

Today's Faster-ida Maps app and background service use the upstream Store IDs
`robertn_waze_cluster` and `waze-on-cluster`. The Store treats each ID as one
installed component. Side-by-side installation of the two Maps versions needs
distinct app and service IDs and separate settings. Before bundling, test that
selecting Faster-ida releases the original service's phone feed and display
resources before ours starts. Switching back, uninstalling, or recovering from
a failed start must restore the previous selection and its settings for other apps.

Open **Maps on cluster → Map controls** in iDrive. **Map shape** groups
the square, rounded and capsule outlines with the soft-edge settings.
Standard follows the style. **Size and position** offers 50–100% width
and height in 5% steps, plus nine placements at sizes below 100%.
A hosted map fits inside the area reserved by the active cluster style.
Choose turn card size and alignment when the card is enabled.
Choose **Layout preview** to see how the window moves and how zoom crops the
map. **Reset map view** restores the active layout and sets shared zoom to
100%. The other layout keeps its saved size and position.

Styles can set their own rounded and feathered map windows using the
hosting request. The map service accepts a 1632 × 720 input for wide
windows when configured with a compatible feed. See the
[MGU Styles integration guide](../docs/hosted-wide-maps.md).

Run `node store-packages/check.js` to verify the branch installer inputs.

[Archive checksums](https://github.com/waliworld/Faster-ida/blob/main/catalog.json)
