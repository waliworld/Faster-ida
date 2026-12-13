# Faster-ida packages for MGU Store

If the original app or services are already installed, read the [migration guide](../docs/mgu-maps-install.md) first.

Follow **waliworld/Faster-ida** on its **main** branch in MGU Store on iDrive 7.
Refresh the source and choose **MGU Maps** to install or update.
The Store resolves the two dependencies below. Keep MGU Styles installed.
Follow the Store's restart prompt while parked.

| Component | Version | Function |
|---|---|---|
| MGU Maps | 1.7.27 | The app you open for the map, turn card, settings and logs |
| Phone map service | 1.16.23 | Receives phone navigation and provides the counters for Save logs |
| Cluster renderer | 1.9.25 | Shares one display service between Maps, MGU Styles and other cluster apps |

The service keeps the ID `waze-on-cluster`. Both background components
retain their original IDs so other apps can depend on them independently.
MGU Styles has its own installer. The [integration guide](../docs/styles-integration.md)
lists the three minimum versions for the new handoff. Beem-Net is optional.
If multiple repositories supply the same ID, verify the selected provider and
versions before updating. Use the Faster-ida source. Keep one active renderer.
Do not uninstall MGU Styles or force a second service to start.

### Upgrading from earlier versions

- If you installed **Use Scene renderer**, uninstall that selector in the
  Store while parked. At the next normal service start the shared renderer
  takes over. Installing **Scene renderer preview** alone never switched engines.
- Update Maps and its dependencies before removing **Maps runtime diagnostics**.
  The old diagnostics launcher automatically defers to the updated service.
  You can leave the old component installed or remove it after the upgrade.
- **Cluster Scene Lab** is a sample for developers. On cars with the sample
  installed, its comparison remains available under Logs. The
  [previous test catalog](https://raw.githubusercontent.com/waliworld/Faster-ida/41ee4ff52deec4d54ec119853f59435bc51640e0/catalog.json)
  is preserved for reference. Use main for current client installs.

### Drawing and map settings

The [compact rectangle format](../native/cluster-render/PROTOCOL.md#compact-rectangle-geometry)
from the Scene preview is built into the shared renderer. A client has to
submit eligible shapes as a group to use it. Ordinary map textures, text
and shader layers keep their existing rendering paths.

On compatible 1920 × 720 head units, the Maps tile opens **Cluster**, **Map display**,
**Turn card** and **General** on a full-screen page. Choose **General → All options**
for the full settings list. Other units open that list directly.

To try Native Large on a supported CarPlay setup, choose **General → CarPlay → Size → 1632 × 720**
while parked. Follow any restart prompt. A green dot beside a size shows what the phone
is delivering while the map is visible. Choose **1088 × 480** to return to the default.
See the [size controls and screenshots](../apps/robertn_waze_cluster/README.md#native-large).

**Map shape** groups
the square, rounded and capsule outlines with the soft-edge settings.
Standard follows the style. **Size and position** offers 50–100% width
and height in 5% steps, plus nine placements at sizes below 100%.
A hosted map fits inside the area reserved by the active cluster style.
Choose turn card size and alignment when the card is enabled.
Where the full-screen interface is supported, **Layout preview** reopens it from the settings list. **Reset map view** restores the active layout and sets shared zoom to
100%. The other layout keeps its saved size and position.

Styles can set their own rounded and feathered map windows using the
hosting request. The map service accepts a 1632 × 720 input for wide
windows when configured with a compatible feed. See the
[MGU Styles integration guide](../docs/hosted-wide-maps.md).

Run `node store-packages/check.js` to verify the branch installer inputs.

[Archive checksums](https://github.com/waliworld/Faster-ida/blob/main/catalog.json)

For releases, run `node store-packages/check.js --catalog` after pinning
the archives. This checks the component list, versions, dependencies, file
sizes and SHA-256 checksums across both installation methods.
