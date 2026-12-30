# VEHICLE MODEL & INTEGRATION REPORT — VEKTOR S6 / USER GLB FLEET

## 1. Decision Record: Removal of Procedural Prototype & Integration of User GLB Fleet

During initial Phase 1 prototyping, a procedural coupe prototype (`Vektor S6`, modeled after `references/vektor_s6_reference_sheet.jpg`) was generated (`public/models/vektor_s6.glb`, 0.67 MB, 16,814 tris) to test the PBR and GLB rigging pipeline.

Upon supplying three production-grade third-party `.glb` vehicle models directly into `/Users/mac/Car Game/public/`, the user explicitly directed:
> *"Remove generated Vektor S6 and wire the 3 GLBs currently in public/ (Porsche 992 GT3 R, Red Bull RB22, Aventador SVJ)."*

Accordingly:
- `tools/build-vektor-s6.mjs` and `public/models/vektor_s6.glb` were **removed**.
- `src/vehicles.js`, `src/chassis.js`, `src/ride.js`, `src/thermals.js`, `src/contact.js`, `src/crash-bodies.js`, `src/damage.js`, `src/main.js`, and `src/menu.js` were wired to all **three user-supplied GLBs** as playable Garage vehicles (`id = 3, 4, 5`), alongside the preserved original `STR1` cars (`0..2`).

---

## 2. Integrated User GLB Vehicle Specifications & Runtime Metrics

### Vehicle `04` — `Porsche 992 GT3 R` (Browser Launch Default)
- **Source File**: `public/2024_porsche_992_gt3_r.glb` (`38.12 MB` · Author: Dave Love, CC-BY-4.0)
- **Raw GLB Profile**: 490 nodes, 151 meshes, 384,902 vertices, 489,304 triangles, 89 materials, 35 images (`122.7 MB` raw VRAM, max 4096 px), exported at `0.01×` cm scale facing `+Z`.
- **Pipeline Normalization**: Scaled `100×`, rotated `180°` around Y (`-Z` forward), grounded to `minY = 0.000m`, wheel rigging via `named` nodes (`WHEEL_LF_3`, `WHEEL_RF_36`, `WHEEL_LR_14`, `WHEEL_RR_25`) skipping `RIM_BLUR_*`.
- **Chassis Tuning (`src/chassis.js`)**: `565 hp`, `1,250 kg`, `8,800 RPM` redline, 6-speed sequential gears (`[86, 129, 176, 223, 268, 308]`), GT3 high-downforce cornering & aero (`corner: 13.2`, `aero: 0.000245`), custom cockpit camera (`cockpitEye: [-0.26, 0.97, -0.02]`) showing illuminated `PORSCHE` cockpit dash and roll cage.
- **Verified Live Metrics (`gameplay-verify.mjs` & `drive-check.mjs`)**: Loaded & switched in `259 ms`, 4 independent wheel pivots verified, `172`–`192` scene draw calls, `805,531`–`909,239` combined world+car triangles (vs `1.44M` pre-optimization), steady dev driving at `32.5 FPS` (`29.0 ms` median) with zero console errors.

### Vehicle `05` — `2026 Red Bull RB22`
- **Source File**: `public/2026_redbull_rb22.glb` (`29.31 MB` · Author: Dave Love, CC-BY-4.0)
- **Raw GLB Profile**: 30 nodes, 26 meshes, 219,938 vertices, 280,939 triangles, 23 materials, 26 images (`332.5 MB` raw VRAM including 8 × 4K textures).
- **Pipeline Normalization**: Rotated `180°` around Y, grounded `+0.032m`, combined F1 tires/discs (`Object_11..14`) automatically split via `splitQuadrant` geometry partitioning into 4 centered hubs (`±0.755m, 0.354m, ±1.701m`) plus rotating F1 steering wheel (`Object_16`) and open halo cockpit view (`cockpitEye: [0, 0.74, 0.16]`).
- **Chassis Tuning (`src/chassis.js`)**: `1,000 hp`, `798 kg`, `12,000 RPM` redline, 7-speed gears (`[112, 162, 214, 264, 306, 338, 358]`), extreme F1 aero/grip (`corner: 15.4`, `aero: 0.000385`).

### Vehicle `06` — `Lamborghini Aventador SVJ Roadster`
- **Source File**: `public/lamborghini_aventador_svj_roadster.glb` (`72.51 MB` · Author: VTDAT23, CC-BY-4.0)
- **Raw GLB Profile**: 1,095 nodes, 405 meshes, 824,687 vertices, **1,274,607 triangles**, 98 materials, 124 images (`169.8 MB` raw VRAM).
- **Pipeline Normalization**: Rotated `180°` around Y, grounded `-0.046m`, 4 staggered wheels grouped via `spatialCluster` around `±0.85m, -1.121m / +1.589m` (`0.326m` front / `0.355m` rear radii), draw calls aggressively batched by deduplicated material & cluster-simplified (`0.026m` body / `0.020m` wheel).
- **Verified Live Metrics**: Rendered on-road in `10_aventador_svj.png` during acceleration through Sector 0 (`486` total scene draw calls, 4 wheel pivots verified).

---

## 3. Physics & Collision Integration Notes
- Existing Strada damage shader deformation (`PanelDamage` vertex-bend shaders in `src/damage.js` and `beginCoachView` in `src/coach-lod.js`) relies on `STR1` `finish` attributes. GLB vehicles gracefully use a safe non-deforming `PanelDamage` adapter that preserves full 2D barrier/traffic impulse physics, sparks, debris shards, audio impacts, and `R` recovery without corrupting GLB PBR buffers.
