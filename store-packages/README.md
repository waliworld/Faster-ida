# Faster-ida packages for MGU Store

Follow **waliworld/Faster-ida** on its **main** branch in MGU Store on iDrive 7.
Refresh the source and update **Cluster renderer** to 1.9.14 for the BC
center-view changes. This update works with the existing Maps on cluster
app (1.7.12) and Waze on Cluster service (1.16.10).

Open Maps on cluster to adjust map zoom, size and position in the iDrive menu.
Choose **Layout preview** to open the graphical view.

Styles can set their own rounded and feathered map windows using the
hosting request. The map service accepts a 1632 × 720 input for wide
windows when configured with a compatible feed. See the
[MGU Styles integration guide](../docs/hosted-wide-maps.md).

Run `node store-packages/check.js` to verify the branch installer inputs.

[Archive checksums](https://github.com/waliworld/Faster-ida/blob/main/catalog.json)
