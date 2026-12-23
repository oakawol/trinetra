# Phase 02 candidate vehicle assets — not yet integrated

These are **actual** local, downloadable, textured glTF binary vehicle models. They are generic original candidate assets, not models of particular Indian manufacturers and not photographs or survey geometry. Their visual fit was reviewed in Chromium: the bus has the left-side doors common to left-hand traffic systems, the compact microvan resembles small urban delivery vehicles, and the commuter scooter has bodywork, wheels, mirrors, seat and a rear box. All six files are unmodified publisher binaries. No account, scraping of viewer meshes, or restricted download bypass was used.

## Public publisher and model-specific rights

Publisher/creator credited in embedded data: **tevy.dev**. The publisher's individual model pages grant [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) and its [docs](https://tevy.dev/docs) expressly allow hosting downloaded assets yourself. Source metadata says meters, +Y up, +Z forward; version 1 pinned paths verified. Original publisher metadata is retained as `*.source.json`; `verify-source-assets.py` checks every original SHA-256, size, GLB magic/format, embedded CC0 marker, KTX2 headers and scene triangle count. All six checks passed. No third-party model attribution required under CC0; retain creator and links as provenance. Modification and redistribution permitted. No identifiable branding claims.

| Asset | Pinned version | Near (LOD1) | Far (LOD2) | Actual measured bounds (near) |
|---|---|---|---|---|
| [Non-step City Bus](https://tevy.dev/models/non-step-city-bus) | 1 | [278,332 B / 13,102 tris](https://tevy.dev/models/non-step-city-bus/v1/lod1.glb) | [113,620 B / 4,534 tris](https://tevy.dev/models/non-step-city-bus/v1/lod2.glb) | 2.800 × 3.049 × 11.390 m |
| [Kei Van](https://tevy.dev/models/kei-van) | 1 | [282,528 B / 12,800 tris](https://tevy.dev/models/kei-van/v1/lod1.glb) | [111,884 B / 4,050 tris](https://tevy.dev/models/kei-van/v1/lod2.glb) | 1.780 × 2.034 × 3.395 m |
| [Motor Scooter](https://tevy.dev/models/motor-scooter) | 1 | [957,120 B / 12,072 tris](https://tevy.dev/models/motor-scooter/v1/lod1.glb) | [217,064 B / 5,174 tris](https://tevy.dev/models/motor-scooter/v1/lod2.glb) | 0.712 × 1.299 × 1.848 m |

Exact bytes, SHA-256, KTX2 dimensions/mips, primitives, published bounds, rotations/parts and required extensions are in `asset-manifest.json`. Actual installed local GLB browser geometry and loaded texture sizes are in `asset-measurements.json` (not just descriptions). Bus measured width is smaller than source metadata full-quality bound; keep a conservative 3.052m wide clearance when considering model fit. Models include separate wheel nodes. Scooter includes front fork and side stand; do not drive with stand visually down. No Indian manufacturer geometry, real Indian licence plates or Transit operator identity is claimed. We did not acquire a brand-specific car or a new India-accurate autorickshaw; those Sketchfab candidates required a signed-in download or were too heavy/stylized to verify under this task. Existing V4 traffic assets can remain in service.

## Loader compatibility

All GLBs require `EXT_meshopt_compression`, `KHR_mesh_quantization` and `KHR_texture_basisu` with embedded KTX2 textures. Three r160 already supplies `GLTFLoader.js` and `meshopt_decoder.module.js` in the existing TRINETRA vendor. We downloaded the matched official release dependencies below, unmodified, into `three-r160-support` for testing. Do not use random plugins/CDNs or load an unmatched release. Future integration should install these within the existing `vendor/three-0.160.0` tree, only once, and use the local renderer:

```js
const ktx2 = new KTX2Loader()
  .setTranscoderPath('./vendor/three-0.160.0/examples/jsm/libs/basis/')
  .detectSupport(renderer);
const loader = new GLTFLoader()
  .setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
```

Keep `KTX2Loader` alive across loads and dispose on teardown. Import matched KTX2Loader and MeshoptDecoder from official local modules. Host .wasm as application/wasm, JavaScript modules as text/javascript; local files should run via localhost or HTTPS, not file://. Keep older asset loader fallback for users lacking the required support.

Official release source [Three.js r160](https://github.com/mrdoob/three.js/tree/r160): `examples/jsm/loaders/KTX2Loader.js`, `examples/jsm/utils/WorkerPool.js`, `examples/jsm/libs/ktx-parse.module.js`, `examples/jsm/libs/zstddec.module.js`, and `examples/jsm/libs/basis/{basis_transcoder.js,basis_transcoder.wasm}`. All downloaded using corresponding raw URLs at pinned r160. Original Three.js MIT license included at `three-r160-support/LICENSE`. KTX-Parse MIT, zstddec MIT and Zstandard BSD-3-Clause, Basis Universal Apache-2.0 notices retained under `three-r160-support/licenses` from their authors' repositories ([KTX-Parse](https://github.com/donmccurdy/KTX-Parse), [zstddec](https://github.com/donmccurdy/zstddec-wasm), [Zstandard](https://github.com/facebook/zstd), [Basis Universal](https://github.com/BinomialLLC/basis_universal)). Additional dependency notices are needed if later dependencies are added; these files are not CC0 and their own license terms apply.

## Actual browser evidence

`preview.html` uses local assets, local Three.js r160, the existing meshopt decoder and staged KTX2 support. All six models loaded in actual Chrome WebGL software rendering (SwiftShader) without page errors or model errors. All textures loaded at expected dimensions as compressed textures. The saved screenshot `asset-preview.png` shows the three LOD1 candidates at real-world relative scale and proper orientation. It is a fixture only; physical-phone frame rates were not measured.

Caution: bus and van have 69 meshes/primitives each at near LOD and 58/64 respectively at far LOD, so importing dozens could cause excessive draw calls even with moderate triangles. Scooter has 17 primitives at both LODs. Merge compatible static mesh materials (not moving wheels/door nodes) for future LOD batching; leave motion pivots separate. Cap near assets, use far assets conservatively and benchmark on actual lower-end phones. Do not stretch bus to an existing truck's footprint; create a distinct bus class with compatible locomotion dimensions before enabling traffic. Texture and geometry compression reduce transfer size, not a guarantee of low GPU usage.

No Phase 01 files or live site were changed.
