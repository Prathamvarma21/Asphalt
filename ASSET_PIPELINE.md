# ASSET PIPELINE ARCHITECTURE — ASPHALT ECHO

## 1. Architectural Decision: Hybrid Native GLB + Legacy `STR1`/`.bin`

### Evaluation
| Approach | Compatibility with Engine | Material / Texture Fidelity | Runtime Overhead | Verdict |
| --- | --- | --- | --- | --- |
| **A. Native GLB Runtime Loader + Hybrid Pipeline** | Full preservation of `STR1` cars (`0..2`), traffic `.car` LODs, and `.bin` world geometry | Full glTF 2.0 PBR (`map`, `normalMap`, `roughnessMap`, `metalnessMap`, `emissiveMap`, `KHR_materials_clearcoat`) | Requires runtime optimization for raw multi-hundred-thousand-triangle GLBs | **Selected** |
| **B. Offline Conversion of GLB to `STR1`** | Forces quantization (`Int16` positions, 16-material integer finish table) | Discards UV textures, normal maps, roughness maps, and custom clearcoat decals (`MANTHEY`, `Red Bull`) | Low runtime parse cost, severe visual downgrade | Rejected |

We implemented **Approach A (`src/asset-pipeline.js`)**: a single Three.js `WebGLRenderer` and `Scene` seamlessly hosting both Strada's existing `Motor` (`STR1`) and the new `GLBMotor` / `loadGLBAsset` pipeline without introducing a second rendering engine.

---

## 2. Offline & Runtime Modules

### `src/asset-pipeline.js`
- **Unified Binary Fetching**: Uses Strada's `binary(url)` (`src/asset.js`) + `GLTFLoader.parseAsync(...)` (with `DRACOLoader` support configured under `./draco/`) so both Vite dev/dist builds and offline bundled `.glb` files in `public/models/` load identically.
- **Coordinate Normalization (`loadGLBVehicleData`)**:
  - Applies uniform `spec.scale` (e.g., `100` for centimeter-authored `2024_porsche_992_gt3_r.glb`) and `spec.rotateY` (`Math.PI` converting `+Z` Sketchfab assets to Strada's `-Z` forward / `+Y` up / `+X` right).
  - Centers X symmetry (`-(min.x + max.x) * 0.5`) and grounds tire contact patch (`y -= min.y` -> `0.000m`).
- **3 Automated Wheel Rigging Strategies**:
  1. `named` (`Porsche 992 GT3 R`): extracts hierarchical wheel subtrees (`WHEEL_LF_3`, `WHEEL_RF_36`, `WHEEL_LR_14`, `WHEEL_RR_25`), excludes motion-blur duplicates (`RIM_BLUR_*`), and re-centers pivots at true wheel centers.
  2. `splitQuadrant` (`Red Bull RB22`): partitions combined wheel/disc/hub meshes (`sidewall|wheel_hub|discs`) by triangle centroid quadrant (`x < 0` vs `>= 0`, `z < 0` vs `>= 0`) into four independent spinning & steering F1 wheels plus extracts `Steering_Wheel`.
  3. `spatialCluster` (`Aventador SVJ`): clusters sub-meshes near surveyed axle anchors (`wheelAnchors`) within `0.52m` and re-centers wheel pivots.
- **Runtime Optimization Pipeline**:
  - `downscaleTextureInPlace()`: caps albedo/emissive bitmaps at `1024px` and auxiliary normal/roughness/metalness/AO bitmaps at `512px` via offscreen Canvas (`anisotropy = 2`).
  - `deduplicateMaterial()`: collapses redundant exported Sketchfab material copies sharing identical texture UUIDs and surface parameters.
  - `mergeGroupMeshes()` + `decimateClusterGeometry()`: merges geometry by deduplicated material and runs $O(N)$ spatial vertex + quantized UV grid clustering (`0.020m`–`0.026m` body, `0.014m`–`0.020m` wheels) preserving UV decal islands (`MANTHEY`, `Red Bull`).
- **`GLBMotor` Interface**: Implements Strada's `Motor` API (`shell`, `rims[RL, RR, FL, FR]`, `pose()`, `setPaint()`, `setDesign()`, `updateCockpit()`, `dispose()`), including dynamic headlight/DRL/taillight/brake/reverse emissive modulation and interior gauge canvas updates.

---

## 3. CLI Validation & Asset Generation Tools

### `tools/validate-glb.mjs`
Standalone binary GLB 2.0 validator reading header (`magic === 0x46546C67`, `version === 2`), `JSON` and `BIN` chunks, transformed bounding boxes, required attributes (`POSITION`, `NORMAL`, `TEXCOORD_0`), indexed primitives, and `--vehicle` / `--strict` flags.

Validated outputs:
- `public/2024_porsche_992_gt3_r.glb`: 38.12 MB · 490 nodes · 151 meshes · 384,902 verts · 489,304 tris · PASSED
- `public/2026_redbull_rb22.glb`: 29.31 MB · 30 nodes · 26 meshes · 219,938 verts · 280,939 tris · PASSED
- `public/lamborghini_aventador_svj_roadster.glb`: 72.51 MB · 1,095 nodes · 405 meshes · 824,687 verts · 1,274,607 tris · PASSED
- `public/models/dolomites_props.glb`: 0.22 MB (235,860 bytes) · 2 nodes · 2 meshes · 1,752 verts · 588 tris · PASSED

### `tools/glb-writer.mjs` & `tools/build-dolomites-props.mjs`
Self-contained Node GLB 2.0 + `zlib` PNG encoder emitting valid indexed geometry and procedural PBR textures for `public/models/dolomites_props.glb` (dolomitic limestone cliff outcrops & European verge delineators).
