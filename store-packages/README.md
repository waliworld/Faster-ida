# Faster-ida packages for MGU Store

Follow **waliworld/Faster-ida** on its **main** branch in MGU Store on iDrive 7.
Refresh the source and update **Cluster renderer** to 1.9.17, the background
**Waze on Cluster** service to 1.16.12 and **Maps on cluster** to 1.7.15.
The app declares both required versions.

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
