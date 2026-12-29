# Accuracy findings

Review date: 2026-12-29. Scope: the three exhibits, SHA3-256 engine, step traces, camera geometry, reading list, negative security claims and test oracles in `brief.md`.

## Sources screened and dispositions

- **NIST FIPS 202, August 2015, doi:10.6028/NIST.FIPS.202.** The official NIST publication page and standard were opened. NIST still listed the August 2015 publication as final when checked on 2026-12-29; its 13 March 2025 planning note says an update is planned. The state layout, five step mappings, round constants, sponge parameters and SHA-3 suffix were retained.
- **The Keccak reference, January 2011.** The official Keccak Team reference was opened and used for construction and state-geometry context. Numerical test expectations are attributed to the independently supplied list in the brief, not to this document.
- **Keccak Team figures.** https://keccak.team/figures.html was opened. Its CC BY 4.0 figures informed the row, column, lane and slice vocabulary. This lab draws its own geometry and neither traces nor redistributes those figures.
- **Bertoni, Daemen, Peeters and Van Assche, “Keccak,” EUROCRYPT 2013.** The Springer record was opened. Authors, LNCS volume 7881, pages 313–314 and DOI `10.1007/978-3-642-38348-9_19` were verified.
- **KMAC Gate, Hash Zoo, Babel Hash and Random Planes.** All four live related-lab URLs loaded before being included. KMAC Gate’s Keccak source was used to cross-check conventions, not copied as this lab’s interface.

## Checked claims

- Empty, default, flipped, 135-byte, 136-byte and 200-byte known-answer digests match the brief. The last two exercise multiple blocks and catch padding/rate errors.
- Theta produces the exact eleven supplied coordinates; pi produces the exact eleven supplied coordinates. The first-round sequence is `1, 11, 11, 11, 23, 23`; rounds 1–5 are `23, 367, 811, 753, 781`; round 24 is `778`; the digest difference is 124 bits.
- Every one of the 88 default-message bit flips produces eleven changes after the first theta. Arbitrary flips are available in the interface and non-printable changed bytes are reported in hex.
- Every switch-off round-count table matches the brief. Rho off after round 5 has 25 front positions and five slices; real SHA-3 has 25 and 64. Rho off after round 24 occupies 22 slices.
- Chi off produces one final difference pattern across five deterministic random starting states, while chi on produces five. Iota off commutes with a seven-bit rotation of every lane; iota on does not. Pi off is reported honestly as no failure visible in this picture.
- The capacity is never described as secret. Half the bits changing is never presented as proof of security. The page and README state that a hash is not encryption and that this is a teaching model, not production crypto.
- The camera is orthographic. A browser claim reads actual WebGL pixels at projected cube centres and finds 25 painted front positions and five painted side slices; it does not use the text counters as the drawing oracle.
- The theta guide maps default bit 0 to source x=0, direct destination x=4 and rotated destination x=1 at z=0, with the rotated depth z=1. A second test verifies depth-63 rotation wrapping to depth 0. WebGL and Canvas 2D consume the same guide boxes.
- Bits 10 and 330 are distinct, share x=0 and z=10, and occupy different lanes. Their first-round difference remains two bits after every enabled step because their theta parity contributions cancel. An independent integer-lane Python implementation and the TypeScript engine both produced rounds 1–5 as `2, 42, 534, 822, 791`. The review’s draft values `548` and `816` did not reproduce and were not published.
- The default one-bit, theta-off and parity-pair chart each contains 24 measured values. Their first-five prefixes are respectively `23, 367, 811, 753, 781`, `2, 4, 8, 16, 31` and `2, 42, 534, 822, 791`; real SHA-3 ends at 778. The chart and table state that diffusion counts do not prove security.
- The rho-off depth count is concealed in the counter and live-region text until a prediction is recorded. The reveal compares five rho-off slices with 64 real-SHA-3 slices and does not turn the camera. The student must still choose Side.
- Follow-up browser checks verify that Front says z comes toward you, the prediction buttons begin less than 64 CSS pixels below their question, and the phone scene remains pinned at 64 px after an answer. Other experiments replace the rho instruction, and the post-answer result no longer says to judge before the reveal.
- A later review found that stepping off round 5 before answering showed the rho-off depth count, that the block was not pinned in windows 701–1000 px wide, and that the No answer began below the fold on phones. The count now stays hidden on every rho-off step until an answer; the reveal compares both runs at the current step. Browser tests check that the block and both answers are visible together at seven tablet, narrow-window and phone sizes.
- The outline tool starts at None with its index disabled and no scene highlight. Reset view restores turn 45° and elevation 28°, the opening angled camera, rather than duplicating Front.

- A teaching review moved the block to the top of the page beside a four-step path, moved the experiments into cards with their own Run buttons, and replaced headings that gave away the rho answer. A browser test checks that no visible text reveals it before the student predicts.
- The model answer on chi says that without chi the hash becomes simple linear equations. Theta, rho and pi are linear over XOR and iota adds constants, so every output bit is an XOR of input bits and a constant. The lab demonstrates the visible consequence: one difference pattern for five messages with chi off, and five patterns with chi on.

## Changes and blockers

- No expected vector, mathematical identity, security claim or test expectation was weakened to obtain a passing result.
- An initial one-block conversion passed a 136-byte padded block directly to a function requiring 200 bytes. It was corrected by allocating the 200-byte state and copying the rate block into it. The supplied vectors then passed without changing any expectation.
- Browser startup in this sandbox initially selected Canvas 2D because a stale `DISPLAY=:99` made ANGLE’s X connection fail. With that stale variable removed, ANGLE/SwiftShader exercised real WebGL2. CI has no such stale display dependency. The fallback remains separately tested rather than substituted for the WebGL claim.
- Screenshot review found that zero-filled capacity lanes shared the rate lanes’ faint outline colour. They now retain a distinct muted amber outline in Bits view, including before any capacity bit becomes 1.
- A new animation-geometry test caught an incorrect inverse pi mapping in the visual transition. The engine’s pi permutation was already correct; the animation now uses `sourceX = destinationX + 3·destinationY (mod 5)` and `sourceY = destinationX`, verified for every lane and depth. Rho’s inverse rotation is covered by the same test.
- Final geometry review found incorrect row/column outline dimensions and no painted fallback outline. Both renderers now share a tested `highlightBox` definition: a row is five bits at fixed y and z=0, a column is five lanes at fixed x, a lane is 64 bits, and a slice is 25 bits.
- The revision’s nested control-pane aside and unnamed chart-legend grouping caused accessibility findings; their semantics were corrected without suppressing any rule. The horizontal chart-table region is keyboard focusable. The accessibility driver now scans both the concealed and revealed rho states instead of expecting the answer before a prediction.
- Vite reports the main JavaScript chunk at approximately 581.51 kB, over its 500 kB warning threshold. The build succeeds; this is a performance warning, not a correctness or test failure.
- Final local verification: 29 unit tests, 24 claims tests, 12 desktop/mobile flows and 2 accessibility runs pass (67 total). All five source mutations are killed and restored green. The Canvas 2D path is tested separately; the primary claims run requires real WebGL.
- Slowing the steps to 1.1 seconds exposed a drawing error: cubes that wrapped during rho slid backward through the whole block. They now move forward and re-enter at z=0, as the rotation does; a test follows all 1,600 cubes. The Canvas 2D fallback, which previously jumped to the end of each step, draws the same movement.
- No conflict between the brief and binding template required a teaching or mathematical compromise. Random Planes, KMAC Gate and the catalog repository were not edited.
