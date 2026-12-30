# Third-Party & Open-Source Licenses

**ASPHALT ECHO** is built upon the open-source **Strada** driving simulator foundation (`commit 737ca5e99fe5b103003d52c788eaa374d5d67e65`). In compliance with the MIT License, Creative Commons Attribution 4.0, and upstream copyright requirements, all original copyright and permission notices are preserved below and accessible in-game under **Pause → Licenses**.

---

## 1. Upstream Foundation — Strada

```text
MIT License

Copyright (c) 2026 Leonxlnx and Strada contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 2. Runtime Dependencies

### `three@0.180.0` (MIT License)

```text
The MIT License

Copyright © 2010-2025 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Note: Three.js bundled example utilities (`GLTFLoader`, `DRACOLoader`, `BufferGeometryUtils`) reside under `node_modules/three/examples/jsm/` and are covered by the same Three.js MIT License (`THREE-LICENSE.txt`). Draco WASM/JS decoder artifacts (`public/draco/*`, if added for compressed third-party GLBs) are licensed under Apache-2.0.

---

## 3. Development, Build & Test Dependencies (`devDependencies`)

Verified from `package-lock.json` (86 transitive dev packages, none bundled into the shipped browser runtime):

| License | Count | Notable Packages |
| --- | --- | --- |
| **MIT** | 66 | `vite@7.3.8`, `rollup@4.70.2`, `esbuild@0.28.2`, `postcss@8.5.35`, `htmlparser2@10.1.0`, `fdir@6.5.0`, `picomatch@4.0.7`, `tinyglobby@0.2.17`, `nanoid@3.3.20` |
| **BSD-2-Clause** | 12 | `css-select@7.0.0`, `css-what@8.1.0`, `domelementtype@3.0.0`, `domhandler@6.0.1`, `domutils@4.1.2`, `entities@9.0.0`, `nth-check@3.0.1` |
| **ISC** | 4 | `linkedom@0.18.15`, `boolbase@2.0.0`, `picocolors@1.1.1`, `uhyphen@0.2.0` |
| **Apache-2.0** | 3 | `playwright@1.66.0`, `playwright-core@1.66.0`, `cssomnom@0.1.12` |
| **BSD-3-Clause** | 1 | `source-map-js@1.3.0` |

---

## 4. Third-Party User-Provided Vehicle GLB Assets (`public/*.glb`)

Embedded GLTF header metadata extracted directly from the binary `.glb` files in `public/`:

| Asset File | Title | Author / Source | Embedded License | Usage Notice |
| --- | --- | --- | --- | --- |
| `public/2024_porsche_992_gt3_r.glb` | 2024 Porsche 992 GT3 R | Dave Love (`https://sketchfab.com/Tyler_Dave`), `https://sketchfab.com/3d-models/2024-porsche-992-gt3-r-b76c9b2ae2d548c3869426eac4ab8a19` | **CC-BY-4.0** (`http://creativecommons.org/licenses/by/4.0/`) | Requires creator attribution in distribution & documentation. Subject to upstream Porsche/Manthey trademark clearance prior to commercial release. |
| `public/2026_redbull_rb22.glb` | 2026 Redbull RB22 | Dave Love (`https://sketchfab.com/Tyler_Dave`), `https://sketchfab.com/3d-models/2026-redbull-rb22-0a3d24a58e0549d591a5a48c22eec383` | **CC-BY-4.0** (`http://creativecommons.org/licenses/by/4.0/`) | Requires creator attribution. Subject to Red Bull Racing / F1 brand & livery trademark clearance prior to commercial release. |
| `public/lamborghini_aventador_svj_roadster.glb` | Lamborghini Aventador SVJ Roadster | VTDAT23 (`https://sketchfab.com/VTDAT23`), `https://sketchfab.com/3d-models/lamborghini-aventador-svj-roadster-2b841cb8212c4cfea2a05a05bda35873` | **CC-BY-4.0** (`http://creativecommons.org/licenses/by/4.0/`) | Requires creator attribution. Subject to Lamborghini / SVJ trademark clearance prior to commercial release. |

---

## 5. Inherited Strada & Original ASPHALT ECHO Assets

### Inherited Strada Assets (MIT — Copyright (c) 2026 Leonxlnx and Strada contributors)
- `public/models/*.car`, `public/models/*.bin`: Procedurally generated by `art/*.py` and `tools/*.mjs`.
- `public/surface/*`: Procedurally synthesized textures and look-up tables from `art/*.py`.
- `public/sound/Afterglow.mp3`, `public/sound/Highline.mp3`: Procedurally synthesized in `art/score.py`.
- `public/plates/1.webp` – `9.webp`, `media/Strada.png`: Original Strada author captures.

### Unbundled External Film Music (NOT Included in Runtime Game)
Referenced only by optional video-capture scripts in `tools/` and documented in `FILMS.md`:
- *"A Dangerous Gravity"* by Nihilore — CC BY 4.0 (`https://www.nihilore.com/synthwave`)
- *"Race The Sun"* by Scott Buckley — CC BY 4.0 (`https://www.scottbuckley.com.au/library/race-the-sun/`)

### ASPHALT ECHO Original Assets
- `brand/*` (`mark.svg`, `wordmark.svg`, `favicon.svg`, `index.html`): Original ASPHALT ECHO brand geometry & SVG vector identity.
- `public/models/dolomites_props.glb` (generated by `tools/build-dolomites-props.mjs` + `tools/glb-writer.mjs`): Original procedural Dolomites limestone outcrop & roadside delineator meshes and textures.
- `references/vektor_s6_reference_sheet.jpg`, `references/dolomites_environment_reference.jpg`: AI visual concept reference sheets (gitignored; not bundled into build artifacts).
