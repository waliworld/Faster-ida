# Faster-ida packages for MGU Store

Follow the **main** branch of **waliworld/Faster-ida** in the Store. Its
root manifest lists Cluster renderer 1.9.6, Maps on cluster 1.16.3 (tool)
and Maps on cluster 1.7.3 (app) for iDrive 7.

These folders contain the same files as the verified diagnostics archives.
The Store copies the packaged tools and uses the existing head-unit SDK
to build the Maps on cluster app. The diagnostics source and HTTPS
catalog are on the `store-bench` branch.

Run `node store-packages/check.js` to verify the files the branch installer
reads before publishing this folder.

[Release source](https://github.com/waliworld/Faster-ida/tree/1c7c5c2)
· [Archive checksums](https://github.com/waliworld/Faster-ida/blob/8671ec3/catalog.json)
