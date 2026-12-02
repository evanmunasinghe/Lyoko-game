// Make a geometry-only LOD of a GLB for distant instances (textures dropped: the game reuses the full model's materials).
// Big alpha-card primitives (needles/leaves) are thinned by keeping a random share of whole cards;
// everything else is simplified with meshoptimizer.
//
// Run from a folder with the tools installed (not project dependencies):
//   npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   node make-lod.mjs <in.glb> <out.glb> <ratio> <cardKeep> [lock|free] [error]
// Files in public/models were made with:
//   fir:                         0.15 0.3 lock 0.02
//   boulder_01/02, stump, trunk: 0.1  1   free 0.05
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { simplify, weld, prune, meshopt, unpartition } from '@gltf-transform/functions'
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'
const [input, output, ratio, cardKeep, lock = 'lock', error = '0.02'] = process.argv.slice(2)
await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready, MeshoptDecoder.ready])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
const prims = () => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())
const count = () => prims().map((p) => (p.getIndices()?.getCount() ?? 0) / 3)
console.log('before', count())
for (const t of doc.getRoot().listTextures()) t.dispose()

// Seeded RNG so the LOD file is reproducible.
let seed = 12345
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)

for (const p of prims()) {
  if (p.getMaterial()?.getAlphaMode() !== 'MASK') continue
  const idx = p.getIndices().getArray()
  // Union-find over vertices: each connected component is one card.
  const parent = new Int32Array(p.getAttribute('POSITION').getCount()).map((_, i) => i)
  const find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a }
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(idx[t]); parent[find(idx[t + 1])] = r; parent[find(idx[t + 2])] = r
  }
  const keep = new Map()
  const out = []
  for (let t = 0; t < idx.length; t += 3) {
    const c = find(idx[t])
    if (!keep.has(c)) keep.set(c, rand() < Number(cardKeep))
    if (keep.get(c)) out.push(idx[t], idx[t + 1], idx[t + 2])
  }
  console.log(`cards: ${keep.size}, kept ${[...keep.values()].filter(Boolean).length}`)
  p.getIndices().setArray(idx.constructor.from(out))
  p.setExtras({ ...p.getExtras(), thinned: true })
}
await doc.transform(
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: Number(ratio), error: Number(error), lockBorder: lock === 'lock' }),
  prune(),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
)
console.log('after', count())
await io.write(output, doc)
