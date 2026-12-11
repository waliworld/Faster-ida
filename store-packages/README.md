# Faster-ida packages for MGU Store

Follow **waliworld/Faster-ida** on its **main** branch in MGU Store on iDrive 7.
Update **Maps on cluster** to 1.7.10. It uses Waze on Cluster 1.16.9 and
Cluster renderer 1.9.10 from the same source.

The Maps on cluster settings include independent zoom, size and position.
With a compatible `mgu-render` service, its tile opens a GPU overview with
live zoom controls and a layout preview. The BMW settings menu remains
available.

Styles can set their own rounded and feathered map windows using the
hosting request. The map service accepts a 1632 × 720 input for wide
windows when configured with a compatible feed. See the
[MGU Styles integration guide](../docs/hosted-wide-maps.md).

Run `node store-packages/check.js` to verify the branch installer inputs.

[Archive checksums](https://github.com/waliworld/Faster-ida/blob/main/catalog.json)
