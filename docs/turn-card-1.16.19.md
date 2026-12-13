# Phone map service 1.16.19

In **Maps on cluster → Turn card → At the top**, the first instruction, street and arrival time keep their space. With enough room, a second arrow shows what follows a nearby turn, or a numbered exit appears beside a roundabout. The compact card can show the exit number. The last example shows the compact card giving the road and ETA priority.

![Existing card, two nearby turns, numbered exit and compact view](turn-card-1.16.19.png)

The examples use the service's rasterizer and sample directions. For the blue “then” cue the phone must provide both maneuvers in order with explicit short distances, up to 300 m, 300 yd or 900 ft each. The cue expires after three seconds without a distance update. The label is currently English. Providers that only send pictures cannot supply these instructions. See [navigation sources and speed-limit checks](navigation-probe.md).

## Redraw cost

The service now reuses two primary arrow images, with 18 KiB of pixel storage per rendering thread. Every change to distance, street and ETA still draws fresh text. This uses the same card size, layer, map resolution and upload budget, with no extra phone queries.

Times below are **microseconds per card redraw** on an x86-64 Linux host. The baseline is [1.16.18](https://github.com/waliworld/Faster-ida/commit/04155b0dac50cb908c7c937876c03a0f313b0fa4). Both versions ran on one pinned CPU, five runs each in alternating order, with 300 warmups and 2,000 measured redraws per case per run. Columns give the median of each run's 50th or 95th percentile. The final row adds work to the new version to measure the cost of a second cue. These timings cover drawing only.

| Changing distance | Old median | New median | Old p95 | New p95 |
|---|---:|---:|---:|---:|
| Right turn | 270.38 | 52.53 | 416.95 | 81.10 |
| Roundabout, same angle | 215.17 | 52.85 | 314.18 | 87.56 |
| Compact right turn | 103.58 | 45.50 | 162.35 | 73.95 |
| Left and right alternating | 269.83 | 52.84 | 384.98 | 96.08 |
| Primary only before, two turns after | 268.67 | 128.69 | 398.03 | 192.74 |

All 864 existing card renders matched byte for byte across 18 primary symbols, 12 angles, two sizes and two successive draws. The 55,987,200 raw bytes in each run have SHA-256 `20056b5df701102249634f759ecb8522b093d13733470fafe77a674cb2cadfc6`. Tests for the new cues separately check placement, expiry, route changes and malformed data.

To reproduce, use the current [benchmark](../tools/turn_card_bench.cpp) for both checkouts. Set BENCH to its absolute path and OUT to a different executable path for each build. From each checkout's native/waze-on-cluster directory, set FLAGS to `-DLEGACY_CARD` for the baseline and leave it empty for 1.16.19.

```sh
g++ -std=c++14 -Wall -Wextra -Werror -O3 -msse4.2 -mpopcnt -mtune=intel \
    -Isrc -I../cluster-render/src $FLAGS -o "$OUT" "$BENCH" \
    src/turn_card.cpp src/card_font.cpp src/card_font_data.cpp src/card_pack.cpp \
    ../cluster-render/src/log.cpp -lpthread
"$OUT" > "$OUT.rgba"
sha256sum "$OUT.rgba"
"$OUT" time
```

Compare the two .rgba files with `cmp`. Timing output gives case number (0–4 in table order), median, p95 and p99.

## Renderer stress and remaining checks

Renderer 1.9.22 ran eight seven-second synthetic replays with 64 layers and an iDrive 8.5-sized opening on its fake display. No layers were lost and no video submissions were refused. Each row combines two runs. This separate test measures command scheduling on the host and excludes turn-card generation. The physical panel's presentation time remains unknown.

| Map motion | Client intervals over 33.33 ms | Longest interval | Superseded map updates |
|---|---:|---:|---:|
| Off | 0 / 838 | 30.59 ms | 0 |
| Standard, light | 7 / 838 | 74.59 ms | 2 |
| Large, light | 4 / 838 | 73.23 ms | 0 |
| Large, full-field pan | 3 / 838 | 40.76 ms | 105 |

The full-field test changes every tile faster than the configured upload rate allows. The longest recorded wait for map budget was 44 ms. Newer pictures replaced some pending ones. The replay still shows scheduling gaps. To repeat from the repository root, build with `make -C native/cluster-render test`, then run the following command with `off`, `standard light`, `large light` or `large pan`.

```sh
node native/cluster-render/js/test/cadence_replay.js native/cluster-render/build/host/host_service large pan
```

Host and x86 renderer and map suites, service and app checks, rollback fixtures, profile and control tests, Scene Lab and simulated Beem-Net handoffs ran locally. The guidance and drawing checks also ran under AddressSanitizer and UndefinedBehaviorSanitizer. A simulated restart in the recovery test needed a fixture repair. All 23 recovery tests then passed. The installed recovery code is unchanged. Firmware-specific tests requiring unavailable binaries were skipped.

On the target car, check supported guidance, roundabout exits, cancellation, route changes and ETA visibility. While parked, cycle Waze, music and the empty center with the BC button and check that the theme stays visible and the map returns at its saved size. Compare logs and a recording with the same style and feed before drawing conclusions about real frame gaps.
