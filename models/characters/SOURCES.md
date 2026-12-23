# Phase 04 staged pedestrian character candidates

Three generic original textured humanoids from **tevy.dev**, each supplied as near (LOD1) and far (LOD2) rigged GLB. The publisher's individual model pages grant [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) and its [documentation](https://tevy.dev/docs) explicitly permits the downloaded assets to be reused and hosted. All six files contain the publisher's embedded CC0 copyright notice, match exact pinned v1 metadata SHA-256, and are unmodified publisher originals. No Mixamo or viewer extraction/download bypass, no copied real people, no unsupported India-specific phenotype or clothing claim.

| Model | Near version 1 | Far version 1 | Visible role |
|---|---:|---:|---|
| [Casual Walker](https://tevy.dev/models/casual-walker) | [671,280 bytes · 8,999 tris](https://tevy.dev/models/casual-walker/v1/lod1.glb) | [250,212 bytes · 1,799 tris](https://tevy.dev/models/casual-walker/v1/lod2.glb) | Young adult in hoodie, jeans and trainers |
| [Hiker](https://tevy.dev/models/hiker) | [614,708 bytes · 8,999 tris](https://tevy.dev/models/hiker/v1/lod1.glb) | [251,732 bytes · 1,800 tris](https://tevy.dev/models/hiker/v1/lod2.glb) | Adult woman with jacket, trousers, backpack |
| [Road Worker](https://tevy.dev/models/road-worker) | [628,044 bytes · 8,999 tris](https://tevy.dev/models/road-worker/v1/lod1.glb) | [253,596 bytes · 1,799 tris](https://tevy.dev/models/road-worker/v1/lod2.glb) | Hi-vis vest, hard hat and workwear, appropriate at construction scenes |

All models use meters, +Y up and +Z facing forward. Publisher metadata is retained separately as `*.source.json`. `verify-character-assets.py` verifies all six original hashes, byte lengths, GLB magic, embedded CC0 markers, texture dimensions/mips, triangle counts, JOINTS_0/WEIGHTS_0 and animation clips. `character-manifest.json` records those verified facts. These are generic, realistic-ish traffic-scale models rather than photoreal scanned humans; existing Quaternius person remains valuable as lightweight fallback, no replacement was forced.

## Rig and actual local browser verification

All 6 candidates successfully loaded using original local Three.js r160 meshopt and KTX2 decoder dependencies staged in Phase02. Actual Chromium WebGL/SwiftShader tests reported zero model errors and zero page errors. Each GLB has one skinned mesh primitive with 55 skeleton joints; four real clips (all 165 tracks, idle/looks 5.0333s, walk 1.0333s, wave 3.6333s). The fixture cloned each through SkeletonUtils.clone, verified independent skeleton/bone instances, animated the first clone's walk and proved the idle clone's bones did not change. Real animated pose bounds and distinct bone transforms recorded in `character-measurements.json`. Loaded near textures are 1024², 512² and 256² compressed images. Far textures are 512² and 128².

Near geometry recorded in real WebGL/T-pose, plus one sampled walking position:
- Casual: 1.367 × 1.788 × .381m T-pose; .557 × 1.762 × .565m in sampled walk.
- Hiker: 1.251 × 1.703 × .568m T-pose; .498 × 1.678 × .716m in sampled walk.
- Worker: 1.413 × 1.840 × .397m T-pose; .578 × 1.814 × .588m in sampled walk.

The wide bind pose is the outstretched arms, not a standing/locomoting body footprint. Do not blindly size simulated collision from bind geometry or reduce existing pedestrian safety envelope based on one sampled pose. Measure full clip range if a separate render picking envelope is needed. Do not use these assets as a real-world pedestrian model.

`preview.html` shows the near and far models side by side walking in place, and `character-preview.png` was rendered/captured then inspected visually. Near models include faces, hair, fingers, clothes and recognizable construction gear; far variants retain recognizability with some expected low-poly simplification. Real-device performance and long-running crowd load still unverified.

## Integration advice (for Phase04 only)

- The same local Three r160 vendor KTX2 support and meshopt decoder as prior Phase02 assets can load these compressed GLBs; reuse the single loader. See Phase02 SOURCES.md for exact source + decoder licenses/URLs.
- Use one shared geometry/material/texture template per LOD/role and independent skeleton clones via SkeletonUtils.clone. Dispose shared resources only once, never when one pedestrian is removed.
- Drive the walk mixer speed from measured simulation speed relative to publisher-spec 1.3m/s (`action.timeScale = speed / 1.3` for moving pedestrians) and blend to idle at rest. Avoid altering route/collision behavior; visual clip is in place and scene entity translation is separate.
- Cap near characters and update mixer budget (55 joints per skeleton) independently of simulation. Benchmark LOD switches on device; 8,999-mesh triangles are not a performance guarantee.
- Do not recolor skin or outfit through simplistic whole-texture tint (clothing shares one baked material/atlas); use role variants or genuinely localized clothing texture edits with permission. No existing Phase03 or live web files modified.
