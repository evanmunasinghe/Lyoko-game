import { GROUND, heightAt } from './terrain'

/**
 * Args for Rapier's heightfield over the ground square (centred on its translation).
 * Rapier stores heights column-major with rows along z and columns along x.
 */
export function heightfieldArgs(): [number, number, number[], { x: number; y: number; z: number }] {
  const { n, size, cx, cz } = GROUND
  const heights: number[] = []
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    heights.push(heightAt(cx - size / 2 + (i / n) * size, cz - size / 2 + (j / n) * size))
  }
  return [n, n, heights, { x: size, y: 1, z: size }]
}
