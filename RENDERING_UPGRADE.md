# RENDERING & VISUAL THEME UPGRADE REPORT — ASPHALT ECHO

## 1. PBR Material Foundation (`src/pbr-materials.js`)

Strada's native deferred-post pipeline renders into `mainTarget` (`THREE.NoColorSpace` / display-referred luminance fed into `Optics.develop()`), encoding object roles into `gl_FragColor.a`:
- `0.04` (`vehicle`): sharp player silhouette immune to background shutter blur.
- `0.04..0.156` (`lamp`): bloom/aura highlight response in `Optics`.
- `< 0.32` (`glass`): crisp multi-layer automotive cabin/windshield glazing.
- `1.0` (`world`): velocity-blurred background geometry.

`upgradePBRMaterial()` preserves Three.js `MeshStandardMaterial` and `MeshPhysicalMaterial` (`map`, `normalMap`, `roughnessMap`, `metalnessMap`, `aoMap`, `emissiveMap`, `clearcoat`, `transparent`/`opacity`, `envMap`) while injecting a glTF-to-Strada shader bridge at `#include <dithering_fragment>`:
1. **`USE_INSTANCING`-Aware World Coordinates**: Computes `vAeWorld` cleanly for both single meshes and `InstancedMesh` props (`Dolomites Limestone` & delineators).
2. **Hardware Shadow Waterfall (`aeStaticShadow`)**: Optimized 1-tap `sampler2DShadow` sampling across `shadeDepth` and `shadeLast` cascades synchronized to Strada's `SunCache`.
3. **Aerial Perspective & Tunnel Integration (`aeAerial`, `aeTunnelHue`)**: Matches Strada's exponential mountain mist, canopy darkening, and warm tunnel light pools (`under > 0.01`).
4. **Live Environment & IBL Rig (`PBREnvironmentRig`)**: Syncs `DirectionalLight`, `HemisphereLight`, and `AmbientLight` every frame to `LightRig.u`, while baking throttled `PMREMGenerator.fromCubemap(cubeTarget.texture)` updates (with an equirectangular warm-sky fallback at boot frame 0) into `scene.environment` without triggering material recompilations.

---

## 2. Red & White Motorsport UI Theme Redesign

Per user direction (*"change the theme ... should not look similar UI like previous, premium feel, red and white"*), the entire player-facing UI layer (`index.html`, `src/style.css`, `src/icons.js`, `src/instruments.js`, `src/navigation.js`, `src/plates.js`, `src/menu.js`) was redesigned around **Carbon Obsidian (`#090a0d`)**, **Crimson Racing Red (`#E11D48`)**, and **Alpine White (`#FFFFFF`)**:
- **Replaced Structural Silhouettes**: Eliminated Strada's left-skewed (`skewX(-9deg)`) menu curtain, amber/gold highlights, and rounded vintage analog bezel styling.
- **Floating Architectural Card System**: Introduced chamfered dark glass cards topped by a bold Crimson `#E11D48` accent rule & solid Crimson header bar, upright bold geometric typography, 3-column White/Red Garage spec cards, and rounded ceramic paint swatches.
- **Telemetry HUD (`#hud`, `src/instruments.js`, `src/navigation.js`)**:
  - Top frosted telemetry header pods with crisp Red left border & progress rule (`#place`, `#progress`, `#remain`, `#chrono`, `#fps`).
  - Redesigned tachometer SVG with outer crisp white ring, glowing White RPM sweep arc, Red `#E11D48` shift redline zone, Crimson needle, solid `#E11D48` active gear square (`#gear`), and crisp open-stroke White speed numerals (`#speedFace`).
  - Monochrome/Red radar compass (`src/navigation.js`) with Crimson route ribbon and White core path.
- **Loading Terminal (`#load`)**: Monochrome-filtered editorial backdrop (`grayscale(1) contrast(1.22) brightness(.52)`), framed hairline telemetry inset border, Red `APEX TELEMETRY` live badge, Red & White SVG **ASPHALT ECHO** logo, and linear Red progress bar.

---

## 3. First Environment Upgrade — Dolomites Sector 0 (`d = 0..2400m`)

Guided by `references/dolomites_environment_reference.jpg`:
- **Golden-Hour Sun Angle (`src/light.js`)**: In default `Journey` sky mode, Sector 0 opens with a `0.32` late-afternoon golden sun progression (`sun` elevation lowered toward warm oblique grazing angle, warm `keyLight`, rich cobalt valley bounce) smoothly continuing into sunset over the 24 km pass.
- **Road Surface & Limestone Detail (`src/surface.js`)**: Added subtle longitudinal and transverse weathered hairline asphalt cracks in `roadFrag`, boosted wet tarmac/thermoplastic lane contrast (`vec3(.882,.866,.812)`), and shifted Sector 0 roadside geology (`showcase = 1 - smoothstep(2400, 3200, coord.y)`) toward pale dolomitic limestone strata and fresh alpine grass greens.
- **Instanced PBR World Props (`src/dolomites-showcase.js`, `public/models/dolomites_props.glb`)**: Placed stratified limestone rock buttresses along Sector 0 embankment cuts and authentic black-banded white European verge delineator posts cleanly outside road/bridge clearances using only 2 instanced draw calls (`root.visible = d < 2600`).
