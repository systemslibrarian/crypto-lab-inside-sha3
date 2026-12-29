# Inside SHA-3

**SHA3-256 · Keccak-f[1600] · FIPS 202**

## What It Is

Inside SHA-3 opens SHA3-256 as a 5 × 5 × 64 block of 1,600 real state bits. It loads `GOD IS LOVE`, flips the low bit of `G` to make `FOD IS LOVE`, runs both messages through every theta, rho, pi, chi and iota step, and draws their changing difference. Any message bit can be flipped, not only the default one.

The engine uses 25 `BigUint64Array` lanes, a 136-byte SHA3-256 rate, SHA-3 domain suffix `0x06`, `pad10*1`, the FIPS 202 rho offsets and all 24 round constants. The interface handles 0–135 UTF-8 bytes, while the engine is also tested against multi-block known answers. Both final digests are read from the first four lanes.

**Teaching model, not production crypto.** SHA-3 is a hash, not encryption: there is no key and nothing here can be “decrypted.” A healthy-looking diffusion picture does not establish collision resistance, preimage resistance, unpredictability or implementation security.

## Exhibits

1. **Follow one bit.** The block is at the top of the page with a four-step guided path beside it. (1) Flip one bit of the message. (2) Step through a round: the counts after the default load and five steps are `1, 11, 11, 11, 23, 23`, and theta outlines the flipped bit, its source parity column and the two destination columns, making `1 + 5 + 5 = 11` visible in both renderers. (3) Turn rho off, run five rounds and answer “Is it mixed?” from the front. All 25 front positions are lit for the default flip. The depth count stays hidden on every rho-off step until the student answers. (4) Turn the block to the side: only five of 64 depth slices changed, against 64 in real SHA-3. The application never turns the block itself, and nothing earlier on the page gives the answer away. Other flips use their measured counts. **Explore more** holds the other message bits, play, round jumps, the five step switches, part outlines and zoom.
2. **Break a step.** Six cards each ask for a guess, run from their own button and bring the student to the block. Theta off makes the change crawl. Flipping bits 10 and 330 of the padded starting state leaves the parity of their shared column alone, so theta spreads nothing in round one and the first five round counts are `2, 42, 534, 822, 791`. Chi off spreads a change quickly but gives the same final difference pattern for a fixed flipped bit whatever the message says; iota off preserves whole-block rotational symmetry. Both can be compared with real SHA-3. Pi off still spreads in this view, and the page says this picture does not show a failure. Any disabled step labels the result **Not SHA-3: a step is switched off** and suppresses the known-answer badge. An SVG chart and complete 24-row table compare real SHA-3, theta off and the two-bit flip.
3. **Explain it.** The student writes an answer before a model answer opens: why the front view fooled them (this question opens only after step 3), and why chi off is not safe although about half the bits change. Answers are not graded, saved or sent. Half the bits changing does not prove a hash is secure.

SHAKE, cSHAKE, KMAC, multi-block message editing, collision attacks, speed comparisons and a Python Challenge panel are non-goals. A Challenge mounting seam remains in the source without adding a callout.

## Live Demo

https://systemslibrarian.github.io/crypto-lab-inside-sha3/

Use **Bits / Changes**, **Front / Side / Overview** and the **Turn the block** slider; **Reset view** and zoom are under **Explore more**. A color key under the block names the colors in the current view. **Replay this step** runs the current step again. **Reset view** restores the opening angled camera; **Start over** resets the whole lab. Drag the state, or focus the canvas and use arrow keys, `F`, `S`, `Home`, `+` and `-`. Every operation also has a labelled button or form control. Axis labels follow the actual view: y increases downward, and Front says that z comes toward you. The outline tool starts at **None**, so it cannot conflict with theta’s amber guide. On phones and upright tablets the block stays pinned above the path. The layout supports touch at 360 px and has a complete Canvas 2D fallback.

## How to Run Locally

Requires Node.js 22.12 or a compatible current Node release.

```sh
npm ci
npm run dev
```

For a production build:

```sh
npm run build
npm run preview
```

The Vite base is `/crypto-lab-inside-sha3/`. Playwright uses port `4269` and verifies that the server is responding with this lab, not a neighbouring project.

## Build & Verify

```sh
npm test                 # 29 Vitest engine, experiment, geometry and chart tests
npm run mutations        # five concrete mechanism mutations, killed and restored
npm run build            # reading consistency + TypeScript + Vite
npx playwright install chromium
npm run test:a11y        # 2 desktop/360px WCAG 2.1 A/AA gate runs
npm run test:claims      # 24 digest, behaviour, claim and real-pixel tests
npm run test:e2e         # 6 desktop + 6 mobile interaction tests
```

The complete browser and engine suite is **67 passing tests**. The accessibility gate includes axe-core, arithmetic text and non-text contrast, generated-content checks, control names, reflow, keyboard-reachable scrollers, focus visibility and page errors. It scans the rho experiment both before and after the depth answer is revealed, and both model answers once opened. The browser configuration uses ANGLE/SwiftShader so the primary test run exercises real WebGL2 rather than silently passing through the fallback.

Known-answer fixtures include the empty message, `GOD IS LOVE`, `FOD IS LOVE`, 135 and 136 copies of `a`, and 200 bytes of `0xa3`. Other expected values are the supplied theta/pi coordinates, round-one counts, all five switch-off count tables, round-5/24 occupancy, 124 digest-bit difference, chi-off pattern invariance and iota-off symmetry. Revision fixtures add the theta-guide geometry, parity-column identity and the independently cross-checked parity-pair sequence `2, 42, 534, 822, 791`. Expected values come from the independently supplied and documented list in `brief.md`, not from implementation output.

The claims suite reads actual canvas pixels at projected cube centres. It confirms that all 64 depths align in the orthographic Front view, that 25 positions are painted with rho off after five rounds, and that only five slices are painted from the Side. It does not treat the adjacent counters as proof of what was drawn.

The five source mutations are:

- rho offset `62 → 61`;
- pi source and destination terms swapped;
- NOT removed from chi;
- SHA-3 suffix `0x06 → 0x01` (legacy Keccak padding);
- rho forced on even when its switch is off.

Each must produce a source diff and changed production bundle, fail its named owning test, be restored byte-for-byte, recover the baseline bundle hash and pass the owning test again.

## Rendering and Performance

The WebGL path uses one `THREE.InstancedMesh` containing 1,600 cubes and an orthographic camera. The cube geometry has 19,200 triangles in total; optional part outlines and four staged theta guides are separate line objects. Rho slides each lane forward by its own offset and wraps from the last depth to the first; pi carries each lane straight to its new place; theta, chi and iota grow the changed cubes. The theta guides reveal the flipped bit, source parity column, direct destination column and rotated destination column in sequence. A step moves for 1.1 seconds, only after an action, in both renderers. Under reduced motion steps change instantly, and Replay shows a still before and after instead. There is no idle render loop.

Canvas 2D fallback projects the same 1,600 bits and theta-guide boxes through the same orthographic camera. Stepping, playback, switches, digests, outlines, camera controls, prediction gating and the front-to-side experiment remain available. The interface identifies which renderer is active without calling the fallback an instanced mesh.

## Deployment

GitHub Actions runs the unit suite, mutation gate, production build, accessibility gate, claims suite and desktop/mobile flows before deploying `dist/` to GitHub Pages. Dependabot updates use the same gate; a merged update explicitly dispatches the deployment workflow because token-created merges do not emit a new push event.

## Further reading

<!-- BEGIN GENERATED FURTHER READING -->

The research papers and specifications behind this lab: where each construction comes from, the attacks and analyses that test it, and the standards it follows. Each note says what that source adds to this lab.

- **SHA3-256 and Keccak-f[1600].** National Institute of Standards and Technology. SHA-3 Standard: Permutation-Based Hash and Extendable-Output Functions. Federal Information Processing Standards Publication 202, August 2015. [doi:10.6028/NIST.FIPS.202](https://doi.org/10.6028/NIST.FIPS.202). Sections 3 and 5 define the state, five step mappings, round constants, sponge parameters and SHA-3 domain suffix used by the executable model. NIST’s page, checked 29 December 2026, still lists August 2015 as the final publication and carries a 13 March 2025 planning note that an update is planned.
- **The Keccak reference.** Guido Bertoni, Joan Daemen, Michaël Peeters and Gilles Van Assche. The Keccak reference. SHA-3 competition (round 3), January 2011. [Official Keccak reference](https://keccak.team/keccak-reference.html). The designers’ reference motivates the state geometry and the separate roles of the five step mappings; this lab’s exact expected counts come from its independently supplied test list, not from this document.
- **State and step figures.** Keccak Team. Keccak figures: the Keccak-f state, pieces of state, and step mappings. Official Keccak Team figures page. [Official Keccak figures](https://keccak.team/figures.html). Checked for the row, column, lane and slice vocabulary and the direction of each step. The lab draws its own instanced geometry and does not trace or redistribute these CC BY 4.0 figures.
- **The EUROCRYPT Keccak paper.** Guido Bertoni, Joan Daemen, Michaël Peeters and Gilles Van Assche. Keccak. Advances in Cryptology — EUROCRYPT 2013, Lecture Notes in Computer Science 7881, pp. 313–314, 2013. [doi:10.1007/978-3-642-38348-9_19](https://doi.org/10.1007/978-3-642-38348-9_19). The published conference record for Keccak, with authors, venue, volume, pages and DOI checked against Springer on 29 December 2026. It supplies construction context, not the lab’s numerical test vectors.

<!-- END GENERATED FURTHER READING -->

## Related demos

<!-- BEGIN GENERATED RELATED DEMOS -->

- [KMAC Gate](https://systemslibrarian.github.io/crypto-lab-kmac-gate/)
- [Hash Zoo](https://systemslibrarian.github.io/crypto-lab-hash-zoo/)
- [Babel Hash](https://systemslibrarian.github.io/crypto-lab-babel-hash/)
- [Random Planes](https://systemslibrarian.github.io/crypto-lab-random-planes/)

<!-- END GENERATED RELATED DEMOS -->

---

*One of the browser demos in the [Crypto Lab](https://crypto-lab.systemslibrarian.dev/) suite.*

*"So whether you eat or drink or whatever you do, do it all for the glory of God." — 1 Corinthians 10:31*
