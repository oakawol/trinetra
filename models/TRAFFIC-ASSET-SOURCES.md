# Additional traffic asset candidates

Original GLBs and simulation footprint are unchanged. These assets are publisher originals, not the hero. Review their appearance and benchmark low-end scenes before making them default.

- [tuk-tuk](https://grab3d.com/models/vehicles/tuk-tuk/) by Grab3D, CC0-1.0, vendored as `traffic-tuk-tuk.grab3d.glb`. [Publisher GLB](https://grab3d.com/dl/tuk-tuk/tuk-tuk.glb), [publisher license](https://grab3d.com/dl/tuk-tuk/LICENSE.txt). The publisher describes procedural geometry and baked textures made in Blender with AI-assisted scripts, not AI-generated geometry or textures.
  - 932,836 bytes, SHA-256 `3e8e7c1851179acd8ac6ca2952fac992e24e426c509ec448dcf620ce8ab0469e`; 11,899 triangles, 17 primitives, embedded JPEG dimensions [(2048, 2048), (2048, 2048), (2048, 2048), (64, 256), (64, 256)]; measured source X/Y/Z bounds (1.46, 1.94, 2.7605) m. Y up, +Z forward.
- [1990s-hatchback](https://grab3d.com/models/vehicles/1990s-hatchback/) by Grab3D, CC0-1.0, vendored as `traffic-hatchback.grab3d.glb`. [Publisher GLB](https://grab3d.com/dl/1990s-hatchback/1990s-hatchback.glb), [publisher license](https://grab3d.com/dl/1990s-hatchback/LICENSE.txt). The publisher describes procedural geometry and baked textures made in Blender with AI-assisted scripts, not AI-generated geometry or textures.
  - 1,161,284 bytes, SHA-256 `5cd53b004909ae00192ebdb3d7a297022a63caecc55fa234dc42b1173596177b`; 18,484 triangles, 18 primitives, embedded JPEG dimensions [(2048, 2048), (2048, 2048), (2048, 2048), (64, 256), (64, 256)]; measured source X/Y/Z bounds (1.8559, 1.5342, 4.0637) m. Y up, +Z forward.

## Runtime derivatives
The local `optimize-traffic-textures.py` reproducibly reduces only the three 2048×2048 JPEG maps in each original to 1024×1024; all geometry buffers and scene/material references are preserved. Expected uncompressed mipmapped RGBA texture memory for the three large maps drops from roughly 64 MiB to 16 MiB per asset. Actual GPU allocation depends on the driver. Originals included for attribution and future asset work; the simulator loads only these derivatives plus the original legacy models.

- `traffic-hatchback.runtime.glb`: 979,500 bytes, SHA-256 `d5ca5b3fb54fb8467ec124e9c1f1b622a2ce32bcd36d14b60a1e826fb39c9ebb`.
- `traffic-tuk-tuk.runtime.glb`: 746,088 bytes, SHA-256 `7e1eb777991150d90541ddd93ea67e697e7f8735eb146a0c84f074ec19a23bf4`.

At most four detailed models per traffic class (eight total) are instantiated; lighter variants fill remaining capacity. These are stylized assets, not photogrammetric scans or brand-specific cars, and the imported tuk-tuk resembles a Thai design rather than an exact Indian auto.

## V5 generic Indian-inspired procedural traffic

`indian-traffic-models.js` adds original generic, unbranded stylized geometry authored specifically for this demonstration, not commercial car replicas or photogrammetry. No downloaded meshes or textures were introduced by this addition. The following templates are built from the simulation's existing visual envelope rather than real manufacturer's specifications:

- Regular three-wheel yellow/green auto, boxier e-rickshaw with open passenger compartment and blue/teal canopy.
- Motorcycle and scooter with different wheelbase/body profiles, riders, helmets and bars/mirrors.
- Hatchback, sedan, SUV/utility vehicle and van, each with body/roof silhouettes, wheel hubs, glass, interior driver silhouette, bumpers, lamps and generic fictional plate graphics.
- Decorated cargo truck, route-style bus and shorter/lower mini-bus. Bus destination and plate markings are decorative, not actual operator names or registration numbers.

High-detail versions batch opaque geometry into a shared vertex-colored mesh, use separate glass/lamp batches and independently animatable wheel pivots. Low LOD uses one merged mesh, opaque dark window shapes and static wheels. No image maps are allocated for these additions. Models are cached by variant, color and simulation-envelope dimensions. `factory.dispose()` releases shared templates and materials once at simulator teardown; consumers must not dispose cloned actor resources on individual removal.

### Existing assets, audit limits

Both Grab3D publisher-source CC0 notices remain present in this folder, and the original/runtime GLB SHA-256 values above were verified against the files in the V4.3 package. The legacy Mint and Quaternius mesh provenance/CC0 declarations are recorded in `README.md`; individual per-file license receipts for legacy assets are not present in this ZIP and were not independently reacquired for V5. The hero model's origin is also undocumented per README. It is unchanged; owner confirmation of its redistribution license is still recommended before any public release. The V5 procedural module does not reuse any of these legacy meshes, nor does it add new third-party assets requiring separate license clearance.

## Phase02 additional vendored sources
See `../phase02-assets/SOURCES.md` and `../phase02-assets/asset-manifest.json` for three individually verified CC0 Tevy vehicles (six original local GLB LOD files), SHA-256, measured dimensions/triangles, local texture decoder licenses, attribution and source terms. The earlier procedural silhouettes are original project geometry, not downloaded branded replicas.
