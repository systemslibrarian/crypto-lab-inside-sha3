# Build prompt: Inside SHA-3

Build a new 3D teaching model called "Inside SHA-3".

You already built `systemslibrarian/crypto-lab-random-planes`. Start from its setup: Three.js + Vite + TypeScript, orthographic camera, keyboard controls, Canvas 2D fallback, claims tests, mutation script. This is a separate lab in its own repo. Do not change Random Planes or KMAC Gate.

## Read first

- https://raw.githubusercontent.com/systemslibrarian/crypto-lab/main/audits/_MASTER-TEMPLATE.md
  This is the binding spec for build, teaching, look, accessibility, README and deploy.
- https://raw.githubusercontent.com/systemslibrarian/crypto-lab/main/audits/kickoff.md
- The live KMAC Gate lab and its `src/keccak` folder. It already steps through Keccak as a flat grid of numbers. This lab must add what the flat grid cannot show, not repeat it.

If this brief and the template conflict on anything except the math, follow the template and tell me.

## New demo brief

- **Repo name:** `crypto-lab-inside-sha3`
- **Short name (H1):** Inside SHA-3
- **Subtitle:** SHA3-256 · Keccak-f[1600] · FIPS 202
- **One-liner:** Opens SHA3-256 as a 5 × 5 × 64 block of bits, flips one bit of the message, and follows the change until it has spread through the whole block.
- **Concept to teach:** SHA-3 mixes in three directions. Take one step away and the mixing fails or weakens in a way you can see or test.
- **Primitives/spec:** SHA3-256 and Keccak-f[1600], FIPS 202
- **Level:** Intermediate
- **Accent (`--accent`):** propose a hex; check it against neighbouring catalog cards. KMAC Gate uses violet `#6e4cb8`, so avoid violet.
- **Favicon emoji:** propose one; check that it is not already taken
- **In scope:** one-block messages, the 3D state, the one-bit difference view, switching steps off
- **Non-goals:** SHAKE, cSHAKE and KMAC (link to KMAC Gate), multi-block messages in the interface, collision attacks, speed comparisons, and the Python Challenge panel (leave a seam for it; no callout yet)

## The student's path

1. **Load.** The message `GOD IS LOVE` drops into the block. Every small cube is one real bit. Colour the 17 lanes the message can reach (the rate) differently from the 8 it never touches directly (the capacity).
2. **Flip one bit.** Change `G` to `F`, which is a single bit. Two copies of SHA3-256 now run side by side, and the block shows only the cubes where they differ. At the start exactly one cube is lit.
3. **Step.** The student steps through round 1. Show the count of changed bits after every step: 1, 11, 11, 11, 23, 23. Animate each move so the student sees what the step does:
   - Theta: each cube is mixed with two neighbouring columns, so one change becomes 11.
   - Rho: each lane slides along the depth by its own amount. The count stays 11 but the cubes scatter front to back.
   - Pi: lanes trade places. The count stays 11.
   - Chi: each row of five is combined with AND. 11 becomes 23.
   - Iota: a fixed constant is mixed into one lane. Both copies get the same constant, so the count stays 23.
4. **Run on.** Play rounds 2 and 3. The count goes 23, 367, 811, and then stays near 800, half of 1,600. Finish all 24 rounds and read the digest out of the first four lanes. Show both digests: 124 of 256 bits differ.
5. **Break it, then turn it.** This is the main moment of the lab. Switch rho off, run 5 rounds, and look from the FRONT. All 25 positions show a change, exactly as they do in the real SHA-3, so it looks fully mixed. Ask: "Is it mixed?" Record yes or no. Then the student turns the block to the SIDE. The change is stuck in a thin slab at one end: 5 of 64 slices. In the real SHA-3 it fills all 64. Never auto-play the turn: the student must cause it.
6. **Try the other switches.** Let the student switch off one step at a time:
   - Theta off: the change crawls. After rounds 1 to 5: 2, 4, 8, 16, 31.
   - Chi off: the change spreads just as fast, so the picture looks healthy. But the same flip now causes the same changed cubes whatever the message says, because everything left is plain XOR. Say plainly: spreading is needed, but it is not enough.
   - Iota off: the count looks normal, but sliding the whole block along its depth before the 24 rounds gives the same answer as sliding it after. The constants exist to break that symmetry.
   - Pi off: this picture does NOT show a failure. Say so honestly. Do not invent one.
7. **Explain.** End with: "Why did the front view fool you?" and a short model answer to reveal.

## Exact math

These facts were computed with a separate Python implementation whose digests match Python's `hashlib`. Do not change them to make a test pass.

### State

- Lane `(x, y)` is number `x + 5y`. Bit `j` of message byte `i` sits in lane `floor(i / 8)` at depth `z = 8 * (i mod 8) + j`, with `j = 0` the lowest bit. So the `G` to `F` flip is the cube `(0, 0, 0)`.
- Padding: append byte `0x06`, fill with zeros to 136 bytes, then XOR `0x80` into byte 135. The rate is 1,088 bits (17 lanes) and the capacity is 512 bits (8 lanes).
- The interface accepts 0 to 135 bytes of UTF-8 and refuses longer input with a clear message. Count bytes, not characters. The engine itself must handle several blocks so it can be tested against long vectors.
- Use BigInt or pairs of 32-bit numbers. Never plain JavaScript numbers for a 64-bit lane.

### Steps, in order: theta, rho, pi, chi, iota

- Theta: `C[x]` is the XOR of the five lanes in column `x`. Then `A[x,y] ^= C[x-1] ^ rot(C[x+1], 1)`.
- Rho offsets for lanes 0 to 24: `0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14`
- Pi: `(x, y)` moves to `(y, 2x + 3y mod 5)`.
- Chi: `A[x,y] = B[x,y] ^ (~B[x+1,y] & B[x+2,y])`.
- Iota: XOR the round constant into lane `(0, 0)` only. The first three are `0x1`, `0x8082`, `0x800000000000808A`. Take all 24 from FIPS 202.

### Switches

- "Off" skips that step in all 24 rounds, in both copies.
- With any step off, the result is NOT SHA-3. Replace the digest label with "Not SHA-3: a step is switched off", and never show a SHA3-256 match badge.

## 3D requirements

- ORTHOGRAPHIC camera. The front view only works if all 64 slices line up exactly behind each other.
- One instanced mesh of 1,600 cubes. Do not create 1,600 separate meshes. No idle animation loop.
- Two views: **Bits** (1s solid, 0s faint) and **Changes** (changed cubes solid, everything else a faint outline). Changes is the default from step 2 on.
- Slider labelled "Turn the block", from Front (looking along the depth) to Side (looking across it). Buttons for Front, Side, Overview and Reset.
- In the exact front view, a position is lit if any of its 64 cubes changed. This must come from the real projection, not from a separate drawing.
- Outline tool to highlight one row, column, lane or slice with its name, because the steps are described with those words.
- Pick any of the message's bits to flip, not only the default one. Step 5 always uses the default flip: with rho off after 5 rounds, other flips of this message light 21 to 25 front positions and 4 to 6 slices, so never hard-code "25" or "5" into the text. If a flip makes a byte that is not printable, show that byte in hex.
- Step forward, step back, play, and jump to a round. Under reduced motion, steps change instantly with no sliding.
- Never rely on colour alone. Always show text: changed bits, changed positions out of 25, and changed slices out of 64. Announce them in a status region.
- Full keyboard path, touch at 360 px wide, and a Canvas 2D fallback in which every step, switch and view still works.

## Required tests

Write expected values from this list, not from your code's output.

**SHA3-256 digests.** The last two need two blocks, which catches padding and rate mistakes that short messages miss.

- empty message: `a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a`
- `GOD IS LOVE`: `a1caf7b9c87859bc8fe482ff62a38111f4d3239db6877efc558b6e41e19e96c3`
- `FOD IS LOVE`: `c5bf7c0afd1b6b7da3cc63d2ae5744cb475abf1d5a497e1033e11168b71c0972`
- `a` × 135: `8094bb53c44cfb1e67b7c30447f9a1c33696d2463ecc1d9c92538913392843c9`
- `a` × 136: `3fc5559f14db8e453a0a3091edbd2bc25e11528d81c66fa570a4efdcc2695ee1`
- byte `0xa3` × 200: `79f38adec5c20307a98ef76e8324afbfd46cfd81b22e3973c65fa1bd9de31787`

**The default flip, `GOD IS LOVE` against `FOD IS LOVE`:**

- After theta, the changed cubes are exactly `(0,0,0)`, all five `(1,y,0)` and all five `(4,y,1)`.
- After pi in round 1, they are exactly `(0,0,0) (0,2,1) (0,3,28) (1,0,44) (1,1,21) (2,3,10) (2,4,40) (3,1,45) (3,2,9) (4,0,15) (4,4,2)`.
- Changed bits after rounds 1 to 5: `23, 367, 811, 753, 781`. After round 24: `778`.
- The two digests differ in `124` bits.
- Every one of the 88 single-bit flips of this message gives exactly 11 changed bits after the first theta.

**Switches, same flip:**

| Off | Changed bits, rounds 1 to 5 | After round 24 |
|---|---|---|
| theta | 2, 4, 8, 16, 31 | 787 |
| rho | 25, 34, 45, 63, 54 | 267 |
| pi | 21, 339, 816, 786, 766 | 793 |
| chi | 11, 117, 611, 775, 769 | 817 |
| iota | 23, 370, 813, 802, 803 | 832 |

- After round 5: the real SHA-3 has 25 of 25 positions and 64 of 64 slices changed. With rho off it is 25 of 25 positions and 5 of 64 slices.
- After round 24 with rho off, only 22 of 64 slices have changed.
- Chi off: the final pattern of changed cubes is identical for five different random starting states. With chi on, the five patterns differ.
- Iota off: rotating every lane by 7 before all 24 rounds gives the same result as rotating by 7 after. With iota on, it does not.

**Behaviour:**

- Changing the message, flipped bit or any switch clears old counts, answers and digests.
- The front-view test reads what is actually drawn, not the counter beside it.
- A message of 136 bytes is refused in the interface, including one that is under 136 characters but over 135 bytes.

**Mutation checks:** break the mechanism, not the displayed label. Change one rho offset (62 to 61), swap the two terms in pi, drop the NOT in chi, change `0x06` to `0x01` (this is the older Keccak padding), and make the rho switch do nothing. Each must fail a test. Undo each one afterwards.

## Wording rules

- Write for someone who has never studied cryptography. Use the step names, but always with a plain description beside them. Put formulas in "More detail".
- Never say that half the bits changing proves a hash is secure. The chi switch exists to show why it does not.
- Never say the capacity lanes are "secret". The message simply never touches them directly.
- Say that a hash is not encryption: there is no key, and nothing here can be "decrypted".
- Never claim this is the first or only model of its kind. Others exist.
- State in the page and README that this is a teaching model, not production crypto.

## Sources to cite

Open each one and confirm it before citing.

- NIST FIPS 202, SHA-3 Standard, August 2015, doi:10.6028/NIST.FIPS.202. Its NIST page says an update is planned, so check for a newer version.
- The Keccak reference and the Keccak team's figures page, https://keccak.team/figures.html. Draw your own figures; do not trace theirs.
- G. Bertoni, J. Daemen, M. Peeters, G. Van Assche, "Keccak", EUROCRYPT 2013

## Related labs to link

Confirm each URL loads: KMAC Gate, Hash Zoo, Babel Hash, Random Planes.

## Workflow

- Commit and push straight to main. No branches and no pull requests for this build.
- Do not edit the crypto-lab catalog repo or KMAC Gate. The catalog's own session adds the card and the link back.
- Do not put my name or email in any script or request sent to an outside service.
- Never weaken, skip or delete a test to get a passing run. If something fails, leave it and tell me.
- Before you finish, look at real screenshots at desktop and 360 px width: the loaded message, the 11 cubes after theta, rho off after 5 rounds from the front, and the same state from the side. The front view must look fully mixed and the side view must show an obvious thin slab.

## Report back with

1. The live URL.
2. The test count, and the result of each mutation check.
3. Those four views as screenshots.
4. Your proposed accent and emoji.
5. Anything in this brief you could not do, or believe is wrong.

## Revision addendum: verified interaction and experiment fixtures

The live-page review requested a beside-the-block workspace, concealed rho prediction, view-dependent axes, staged theta-column guides, a parity-cancellation experiment, a changed-bits-by-round chart, clearer unchanged cubes and student-facing wording. The original cryptographic requirements above remain in force.

Additional expected values for the revision tests:

- Default theta guide for bit 0: source x=0, direct destination x=4, rotated destination x=1, source z=0 and rotated z=1. Rotation at depth 63 wraps to depth 0.
- A same-parity-column pair consists of two different bits with equal x and z in different lanes; merely sharing displayed x is insufficient.
- Parity experiment: flip starting-state bits 10 and 330. They share x=0 and depth 10 in different lanes, so their parity contributions cancel. The difference remains two bits after every enabled step of round 1. Changed bits after completed rounds 1–5 are `2, 42, 534, 822, 791`.
- These parity values were independently cross-checked with a separate integer-lane Python implementation. Draft review values `548` and `816` did not reproduce and must not be used.
- The chart contains 24 values for each of real SHA-3, theta off and the parity pair. It describes diffusion only and does not prove security.
- Before the student answers “Is it mixed?”, every depth-count readout shows `? / 64` or omits the answer. After an answer, the default rho-off state reports `5 / 64` beside real SHA-3’s `64 / 64`; the camera does not turn automatically.

## Follow-up correction addendum

- Front axis wording is `Front · x → · y ↓ · z comes toward you`: z=0 is farthest away and z=63 is nearest.
- Put the Yes/No prediction buttons directly beneath their question in the rho panel. On phones the block stays pinned while the student answers.
- The outline selector starts at None with no highlighted geometry. Clear outline returns to that state.
- After an answer, replace the pre-answer judging instruction. Other experiments must not retain the rho setup instruction.
- Reset view restores the opening angled camera (45° turn, 28° elevation), not Front.

## Guided-path revision addendum

This replaces the page layout described above; the mathematics and required tests are unchanged.

- Three exhibits: Follow one bit, Break a step, Explain it. The block is at the top with a four-step path beside it: flip one bit, step through a round, turn rho off and predict, turn the block. At most 12 workspace controls show on arrival; everything else is under Explore more.
- No text visible before the prediction may reveal the rho answer. The question “Why did the front view fool you?” opens only after the student predicts.
- Each experiment runs from its own card and brings the block and its result into view.
- A step moves for about one second and can be replayed. Rho cubes always slide forward and wrap. Reduced motion shows a still before and after.
- A color key names every color in the current view.
- Model answers open only after the student writes one.
