# Faster-ida packages for MGU Store

Follow **waliworld/Faster-ida** on its **main** branch in MGU Store on iDrive 7.
Update **Maps on cluster** to 1.7.9. The app needs Waze on Cluster 1.16.8
and Cluster renderer 1.9.9 from the same source.

On an iDrive with a compatible `mgu-render` service, the app tile opens a
GPU-drawn overview with live zoom buttons and a layout preview. The car's
controller and native buttons handle navigation. If the graphics service is
unavailable, the tile opens the BMW settings menu.

The settings menu has independent controls for map zoom, map size and map
position. Map zoom ranges from 100% to 160% in 10% steps and works with
standalone maps and maps hosted inside a cluster style. Size ranges from
50% to 100% in 5% steps. Zoom changes apply live. Initial phone projection
activation can still require the head unit's next start.

Run `node store-packages/check.js` to verify the branch installer inputs.

[Archive checksums](https://github.com/waliworld/Faster-ida/blob/main/catalog.json)
