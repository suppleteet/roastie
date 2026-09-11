# Sammy Schmooz — experimental character asset

Editable source: `sammy.blend` (Blender 5.0.1). Runtime: `public/puppets/sammy/sammy.glb`.
Open the local `/sammy` workshop to orbit, inspect the face/wireframe, change brow attitude,
test speech, and toggle arm/foot simulation. The existing call puppet is unchanged.

## Construction and limits

- A-pose; slightly open bind mouth; 26 bones; no animation clips.
- Head, nose, cheeks, chin and ears form **one connected watertight skin surface**.
  Construction volumes are voxel-unioned, a recessed mouth is cut into that volume,
  and QuadriFlow remeshes the result. Lower-face weights blend between Head and Jaw.
  This is automated quad remeshing, **not hand-designed facial animation edge loops**.
- Each hand is one connected surface with webbing and flattened, tapered felt digits.
  Digits currently move with the hand, not individual finger bones.
- Glasses, eyes, lids, eyebrows, tie, garments and hair remain independently editable.
  Garment/accessory meshes can contain separate sewn/detail shells; they are not claimed
  to be one manifold skin surface. Eyelids use separate rigid curved patches.
- Felt/tweed color and tangent-normal maps are procedural, tiled 512px textures.
  They are fabric microrelief, **not a high-poly sculpt bake**. UVs on remeshed skin are
  automatically packed islands. Mouth-darkening vertex colors are explicitly exported
  as `COLOR_0`; losing those colors makes the oral cavity wrongly skin-colored.
- Gray side-hair and brows use a 256×512 RGBA fiber texture with alpha MASK, double-sided
  cards, no strand simulation. Grooming, brow shape, wrinkle detail, hand anatomy,
  precise reference likeness and motion at extreme poses still need artist refinement.

Current export: approximately 29.0k triangles, 34 mesh objects, 36 material primitives,
3.45 MB GLB, at most two skin influences per vertex. See `asset-manifest.json` for exact
generated counts. These are bounded asset budgets, **not an Android frame-time guarantee**.

## Runtime

`src/puppet/sammy/SammyRig.ts` consumes caller-supplied numeric signals. It preserves the
exported bind quaternions, drives jaw/head/brows/lids procedurally, and reuses the existing
Verlet solver for arm/foot secondary motion. The speech input is the playback envelope,
not microphone audio. No per-frame vector/quaternion allocations or full mesh traversal.

`SammyCharacter.tsx` uses cached `useGLTF`, private skeleton/material clones, and the
asset's authored PBR materials. It preserves cached geometry/textures on disposal.
The workshop caps DPR at 1.5 and does not capture camera/mic or run the call compositor.
Its voice button makes one short paid request through the existing `/api/tts` route.
The optional cancellation argument in `usePcmPlayback.decodeAndEnqueue` prevents a
completed decode from playing after a cancelled preview or unmount.

## Rebuild and inspect

From the main checkout in PowerShell:

```powershell
& 'C:/Program Files/Blender Foundation/Blender 5.0/blender.exe' --background --python-exit-code 1 --python scripts/blender/build_sammy.py
& 'C:/Program Files/Blender Foundation/Blender 5.0/blender.exe' --background --python-exit-code 1 --python scripts/blender/inspect_sammy.py
```

The builder resets its own background Blender scene, writes only the dedicated Sammy
asset/output directories, exports the GLB, and saves a native studio-lit scene plus render.
Rebuilding **replaces this generated `sammy.blend`**: save manual artwork under a different
filename before running it. Inspection loads that file and renders actual source quad
edges without saving over the native asset. It does not edit the owner's open Blender UI.

## Validation

```powershell
npx vitest run src/__tests__/lib/sammyRig.test.ts src/__tests__/lib/pcmPlaybackCancellation.test.ts src/__tests__/lib/pcmPlaybackRouting.test.ts
npx playwright test e2e/sammy-preview.spec.ts
$env:RUN_SAMMY_VOICE_TEST='1'
npx playwright test e2e/sammy-preview.spec.ts -g 'credentialed voice'
Remove-Item Env:RUN_SAMMY_VOICE_TEST
```

The GLB tests read the actual binary geometry: triangle/primitive/size budgets, connected
and watertight head/hands (welding UV seam duplicates only), a ray through the recessed
mouth, exported normal/color/alpha data, real skin deformation under the jaw bone, rest-pose
restoration and finite simulated transforms. Preview cancellation has hook-level race tests.
Browser checks load the actual asset, inspect jaw rotation, restore A-pose, and check mobile
viewport fit. The optional voice test observes actual playback-driven jaw motion and saves
an MP3 and screenshot in ignored `.debug/`.

These checks do not substitute for Windows/Android listening, sustained phone performance,
or artist review of topology, likeness and deformation. This remains a workshop preview,
not a production-ready replacement or an approval of final character quality.

Milestone validation: 17 focused tests passed; preview E2E passed; one credentialed
ElevenLabs playback/jaw test passed. Scoped runtime review approved after fixes for
skeleton cleanup, skinned culling bounds and cancellation during decoding. Typecheck
has only the existing duplicate-function errors at `e2e/helpers/liveSessionMock.ts:62`
and `:303`; this task does not alter that file.
