# Faster-ida Store test branch

Add `waliworld/Faster-ida` with branch `test/live-map-layout` in MGU
Store. The branch packages Maps on cluster 1.7.5 with Waze on Cluster
1.16.5 and Cluster renderer 1.9.7 for iDrive 7.

In Maps on cluster, use **General → Cluster map layout** to choose
Standard, or an 85% view centred, left, right, higher or lower. A theme
that hosts the map sets the placement in its window. Select the HUD in
**Show on** to see its size and position controls.

Layout changes apply live. Initial projection activation can still
require the head unit's next start. Save logs from the app's **Logs**
page after comparing the standard and compact views on your cluster.

`node store-packages/check.js` verifies the inputs the branch installer
reads. The package passed the host and iDrive 7 binary checks. Physical
MGU testing is pending.
