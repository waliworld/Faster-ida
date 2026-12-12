# Faster-ida packages for MGU Store

Follow **waliworld/Faster-ida** on its **main** branch in MGU Store on iDrive 7.
Refresh the source and update **Maps on cluster** to 1.7.13 and
**Cluster renderer** to 1.9.15. The background Waze on Cluster service
stays at 1.16.10. The renderer includes the earlier BC center-view changes.

Open Maps on cluster to adjust map zoom, size and position in the iDrive menu.
Choose **Layout preview** to see how the window moves and how zoom crops the
map. **Reset map view** restores the active layout and sets shared zoom to
100%. The other layout keeps its saved size and position.

Styles can set their own rounded and feathered map windows using the
hosting request. The map service accepts a 1632 × 720 input for wide
windows when configured with a compatible feed. See the
[MGU Styles integration guide](../docs/hosted-wide-maps.md).

Run `node store-packages/check.js` to verify the branch installer inputs.

[Archive checksums](https://github.com/waliworld/Faster-ida/blob/main/catalog.json)
