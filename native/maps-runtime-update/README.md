# Maps runtime diagnostics

Starting with Maps on cluster 1.7.20, the Phone map service 1.16.14 includes the counters and parallel shutdown checks directly. This directory retains the old component for compatibility testing. See the [upgrade guide](../../store-packages/README.md).

Earlier versions installed this component with the Faster-ida Waze service. On the next normal service start, a small native launcher checks the installed receiver's SHA-256 and selects the matching instrumented receiver. A different base build or an unavailable diagnostics executable runs the base receiver with the same arguments. Only one receiver runs. Its log identifies this build as `1.16.13+metrics.1`.

**Save logs** includes the receiver counters under `run-waze-on-cluster-probe.txt`. Incoming bytes include RTP headers. Largest frame counts encoded NAL payload bytes between reports. Wait measures the current oldest queued packet. Cluster and HUD picture counts measure offers to connected layers. Renderer 1.9.18 also supplies a RAM snapshot, `run-cluster-render-counters.txt`, with sampled upload bytes, writes and budget holds. These counts describe different stages and cannot measure physical presentation. No audio tracing or external reporting is enabled.

The shutdown drop-in prepares the installed reader’s two status queries in parallel. Each gets the full three seconds. The original reader writes the recovery records and the original journal step still runs. Cached replies live under a private directory in `/run` and are consumed once. A different base marker uses its own status queries. This component installs files in its own Store directory. Removing it restores the base receiver at the next normal service start.

The shutdown and stream-counter changes derive from upstream Maps on cluster, developed by Robert Nisipeanu and contributors. [Parallel shutdown checks](https://github.com/robertnisipeanu/idrive-apps/pull/382) · [Stream diagnostics](https://github.com/robertnisipeanu/idrive-apps/pull/383)
