# Faster-ida packages for MGU Store

Follow the **main** branch of **waliworld/Faster-ida** in the Store. Its
root manifest lists Cluster renderer 1.9.8, Maps on cluster 1.16.4 (tool)
and Maps on cluster 1.7.4 (app) for iDrive 7.

The Store copies the packaged tools and uses the existing head-unit SDK
to build the Maps on cluster app. The branch tools repack to the same
archives as the HTTPS catalog.

Run `node store-packages/check.js` to verify the files the branch installer
reads before publishing this folder.

[Release source](https://github.com/waliworld/Faster-ida/tree/13e2968b0ce58bf0b93ac3acf1c0c4d074b5c9d8)
· [Archive checksums](https://github.com/waliworld/Faster-ida/blob/main/catalog.json)
