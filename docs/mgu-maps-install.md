# Installing MGU Maps on iDrive 7

**One renderer and one phone service serve the car.** Close
the original **Maps on cluster** and use **MGU Maps** only. If your launcher
offers Disable for the original interface, you can use it. Leave the two
shared tools installed. You do not need to change the map output to Off.

With the Faster-ida versions below running, the original app can still open
and read live status. Its map commands are ignored even after you leave
MGU Maps. Saved settings, driver profiles and log controls use separate
endpoints. The service does not terminate another app, disable its launcher
entry or override a Beem-Net media hold. This is protocol compatibility,
not authentication against clients that imitate MGU Maps. The reminder in
the header is based on a second Store ID, so it may remain after removal
of the old entry.

| Installed component | Faster-ida version | Store ID |
|---|---|---|
| MGU Maps | 1.7.30 | `robertn_waze_cluster` on a standard install |
| Phone map service | 1.16.25 | `waze-on-cluster` |
| Cluster renderer | 1.9.27 | `cluster-render` |

## Updating from 1.7.29

If Cluster renderer 1.9.27 and Phone map service 1.16.25 are already installed from Faster-ida, update **MGU Maps only** to 1.7.30. Keep both tools and MGU Styles installed. Open Maps while parked and check that the saved view returns. During a media handoff the player keeps control until it releases the outputs.

## Completing an older or mixed installation

The renderer and phone service check each other's release before showing a map. MGU Maps also checks its settings service, including during driver changes. If a component is missing or out of date, finish all three updates and follow the Store restart prompt while parked. An older app that bundles a renderer client must adopt the new client to get its startup protection. The head-unit settings page remains available independently of cluster output.

## Regular installation or update

While parked, use **Store → Settings → Check now**. Update from the source
that installed your Faster-ida components. On a fresh public installation,
add **waliworld/Faster-ida**, select **main**, then choose **MGU Maps**.
The Store will request the two tools it needs. If your MGU Styles installer
already supplies this set, use that one source. Follow any Store restart prompt.
Beem-Net is optional.

If the Store shows a different provider on an **installed** component,
check the cases below before making changes. Keep MGU Styles installed.
Installing a higher version from a new source can be blocked even when
the version numbers look right.

## Cars with the original public Maps installation

**Bench-tested migration options for Store updater 0.8.83.** Start on a test
car and confirm the result before rolling out to clients. These steps apply
when the original shared tools came from the public GitHub source
`robertnisipeanu/idrive-apps`. The example used Cluster renderer 0.9.7,
Maps on cluster service 0.16.6 and Maps on cluster app 0.7.1.

- Record the installed versions, source and channel. Disconnecting a source
  pauses its other updates and can delete its Store access codes. **Never
  remove a licensed link, account, private source or the Store's own source.**
  Stop if multiple other sources offer the same renderer, the Store is
  managing a pending operation or any source has codes you need.
- While parked with a working Wi-Fi connection, go to **Settings** and
  remove only the old public GitHub **source**. Leave every installed
  app and tool in place. This step lets the Store find a matching update
  by the English title on the installed package.
- Add **one** of the links below as an HTTPS source. The transfer listings
  retain the old titles so the Store can match them. Look for **Faster-ida**
  in the description and check the ID and version. The files and checksums
  are identical to the regular catalog. Do not select an uninstall or a
  downgrade. If a required tool remains blocked, restore the original source
  and check the installed provider before proceeding.

### Keep the original app and add MGU Maps

1. Add [the two shared tools](https://raw.githubusercontent.com/waliworld/Faster-ida/main/move-services.json).
   Choose the **tool** `waze-on-cluster` 1.16.25. The Store should plan the
   renderer 1.9.27 first. Confirm that both updates completed and follow
   any restart instructions. This feed contains no app.
2. Re-add `robertnisipeanu/idrive-apps` on its original **Releases**
   channel. Leave the tools feed in place for future Faster-ida updates.
3. Add **waliworld/Faster-ida → main** as a GitHub branch. Choose **MGU
   Maps**. The Store can build a second app under a free ID such as
   `robertn_waze_cluster2`. A prebuilt HTTPS app alone cannot do that.
   Confirm the install plan adds only the app and leaves the tools on
   the Faster-ida feed.

**MGU Styles compatibility** — A Styles installer requiring the standard
Maps ID at 1.7.24 or higher will still see the original 0.7.1 under that ID.
If you need that installer, use the in-place path below instead unless your
per-car link already requires the actual second MGU Maps ID. The suffix
can vary. The paid catalog is managed separately.

### Upgrade the existing Maps entry for standard MGU Styles dependencies

1. Add [the full upgrade](https://raw.githubusercontent.com/waliworld/Faster-ida/main/move-to-faster.json).
   Choose the **app** `robertn_waze_cluster` 1.7.30. The plan should include
   the renderer, phone service and app in that order. This replaces the
   original Maps interface under its existing ID.
2. Confirm all three versions, follow any restart prompt and re-add the
   old public source for its other apps. Keep the upgrade link in place
   for these three components. Update them from this link before installing
   a newer Styles release that needs them.

## Verify while parked

Open MGU Maps, adjust zoom and check the cluster. With a style hosting the
map, the style controls the window. Test a BC switch from Waze to music
and back. The gauges should stay visible and the chosen zoom should return.
If the original interface is also installed, check the saved zoom again
after leaving and reopening MGU Maps. If the display drops or the app
reports a conflict, save logs and the three installed versions and sources.
Do not force-start a second service.

![MGU Maps settings page with sample map](mgu-maps/preview.png)

When the Store assigns MGU Maps a second app ID, look for this reminder.

![Close the original Maps on cluster reminder](mgu-maps/second.png)

The [Store tests](../store-packages/tests/README.md) run the updater's
resolver and app packer against test inventories. They do not install
software on a vehicle. The [integration guide](styles-integration.md)
explains how to check live service identity separately.
