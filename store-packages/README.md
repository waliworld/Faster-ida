# Faster-ida packages for MGU Store

Follow **waliworld/Faster-ida** on its **main** branch in MGU Store on iDrive 7.
Refresh the source and update **Cluster renderer** to 1.9.16, the background
**Waze on Cluster** service to 1.16.11 and **Maps on cluster** to 1.7.14.
The app declares both required versions. The renderer can now complete
a show-before-hide swap at the layer limit within one client read.

Open Maps on cluster to adjust map zoom, size, position and soft edges.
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
