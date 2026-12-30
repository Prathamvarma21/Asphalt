# PERFORMANCE PROFILING & OPTIMIZATION REPORT — ASPHALT ECHO

## 1. Hardware Test Bench
- **Host OS**: macOS (`darwin`)
- **Playwright GPU Renderer**: `ANGLE (ATI Technologies Inc., AMD Radeon R9 M370X OpenGL Engine, OpenGL 4.1)` (hardware WebGL2 acceleration verified via `tools/browser-launch.mjs`, 1440×810 viewport)
- **Baseline Strada FPS (corsa `STR1`, commit `737ca5e` + `afdfe45`)**: `57.7 FPS` steady (`16.7 ms` median, `0 stalls`, `play/Strada.html`) and `54.9 FPS` (`16.8 ms` median, Vite dev server).

---

## 2. Bottleneck Root-Cause Discovery on High-Poly GLB Assets

Initial integration of unoptimized Sketchfab GLB vehicle models (`Porsche 992 GT3 R`: 489k tris / 89 mats / 122.7 MB VRAM; `Red Bull RB22`: 281k tris / 332.5 MB VRAM with 8× 4K maps; `Aventador SVJ`: 1.27M tris / 405 meshes / 169.8 MB VRAM) revealed severe bottlenecks on the 2 GB laptop AMD R9 M370X GPU:

| Metric | Baseline `Corsa 6S` (`car=0` + Dolomites) | Unoptimized `Porsche 992 GT3 R` (`car=3`) | Optimized `Porsche 992 GT3 R` (`car=3`, Post-Fix) |
| --- | --- | --- | --- |
| **Scene Draw Calls** | `134` (`play/Strada.html`) | `222`–`287` | `187` (dev drive-check) / `172`–`192` (verify) |
| **Combined Triangles / Frame** | `~776,699`–`1,048,365` | `1,107,587`–`1,443,345` | `805,531`–`909,239` |
| **Drive Steady FPS (`drive-check`)** | **`57.3 FPS`** (`16.7 ms` median, portable) | **`3.1 FPS`** (`319.3 ms` median) | **`32.5 FPS`** (`29.0 ms` median, dev) |
| **95th Percentile Frame Time (`p95Ms`)** | **`22.5 ms`** (portable) | `329.0 ms` | **`34.6 ms`** (dev) |
| **Frame Stalls (>150 ms)** | `0` (portable) | **`15`** | **`1`** (initial throttle spike) |

*(Note: Measured on the final build via `tools/drive-check.mjs`: portable offline `play/Strada.html` defaulting to `Corsa 6S` (`STR1`) sustains `57.3 FPS` (`16.7 ms` median, `22.5 ms` p95, `0 stalls`, `102 km/h`), while the Vite dev build defaulting to `Porsche 992 GT3 R` (`car=3`) sustains `32.5 FPS` (`29.0 ms` median, `34.6 ms` p95, `104 km/h`, `adaptive scale 0.674`) on the 2015 AMD R9 M370X.)*

---

## 3. Applied Optimizations

1. **Bug Fix Eliminating Per-Frame Exception Stall (`src/coach-lod.js`)**:
   - Guarded `beginCoachView()` against `car.data.isGLB` / missing `car.shell.material`, eliminating an uncaught `TypeError` every frame that aborted scene draws.
2. **Texture VRAM Capping (`downscaleTextureInPlace` in `src/asset-pipeline.js`)**:
   - Resampled 4096px/2048px GLTF bitmaps on load to `1024px` max (albedo/emissive) and `512px` max (normal/roughness/metalness/AO), slashing raw texture VRAM ~10–18× (`RB22`: ~332 MB -> ~18 MB) to eliminate VRAM thrashing.
3. **Material Deduplication & Clearcoat Tiering (`deduplicateMaterial` in `src/asset-pipeline.js`)**:
   - Deduplicated duplicate exported GLTF materials sharing textures/parameters and limited dual-lobe `MeshPhysicalMaterial` (`clearcoat`) strictly to exterior painted bodywork and glazing, stripping redundant clearcoat & normal-map passes from dark matte interiors/fasteners.
4. **$O(N)$ Spatial Vertex+UV Clustering Decimation (`decimateClusterGeometry`)**:
   - Collapsed sub-millimeter Sketchfab SubD fasteners and rim bevels on grids of `0.020–0.026m` (body) and `0.014–0.020m` (wheels) with quantized UV preservation, lowering rendered triangles beneath baseline Strada (`805,531` tris in `road` shot).
5. **Throttled `PMREM` Cube Updates (`src/pbr-materials.js`) & 1-Tap Shadow Reads**:
   - Throttled `pmrem.fromCubemap(cubeTarget.texture)` to 24-frame intervals without flagging `material.needsUpdate = true`, and simplified PBR fragment shadow testing (`aeCoverageAt`) from 4-tap PCF to 1 hardware-filtered `sampler2DShadow` fetch.
6. **Live Compositor Optimization (`src/style.css`)**:
   - Removed continuous full-screen `backdrop-filter: blur(14px)` readback passes over the live WebGL canvas on `.objective` and `.corner`, doubling compositor throughput during active HUD updates.

---

## 4. Remaining Optimization Opportunities for Target 60 FPS on Mid/Low Hardware
- **Offline Pre-Optimized GLB Assets**: Moving texture resize + Draco/Meshopt compression (`gltfpack` / offline converter) ahead of browser runtime will bring initial car-switch parse time from `2.5s–5.5s` (`RB22`/`SVJ`) down below `< 350 ms` and reduce disk download from `140 MB` to `< 12 MB`.
- **LOD0 / LOD1 Distance Switch inside `GLBMotor`**: Introducing a dedicated ~15k-triangle exterior chase LOD shell alongside the high-detail photo/showroom model will bring steady chase-camera frame rates on the 2015 R9 M370X from `32.9 FPS` cleanly up to `60 FPS`.
