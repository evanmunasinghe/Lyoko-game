import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { runtime } from '../game/runtime'
import { useGameStore } from '../store/gameStore'
import { tickWind } from './wind'

const OFFSET = new THREE.Vector3(20, 40, 10) // moon direction (from the old fixed light)
const HALF = 40 // shadow box half-size in metres around the player
const MAP_SIZE = 2048
const TEXEL = (HALF * 2) / MAP_SIZE

// Light-space basis, for snapping the shadow box to whole texels (stops shadow edges shimmering as you move).
const dir = OFFSET.clone().normalize()
const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize()
const up = new THREE.Vector3().crossVectors(dir, right)

/** Moonlight with a shadow map that follows the player (High graphics only). Also ticks the shared wind clock. */
export function MoonLight() {
  const light = useRef<THREE.DirectionalLight>(null)
  const quality = useGameStore((s) => s.quality)
  const scene = useThree((s) => s.scene)
  const center = useMemo(() => new THREE.Vector3(), [])

  useEffect(() => {
    const l = light.current
    if (!l) return
    scene.add(l.target)
    return () => { scene.remove(l.target) }
  }, [scene])

  useFrame(({ clock }) => {
    tickWind(clock.elapsedTime)
    const l = light.current
    if (!l) return
    center.copy(runtime.player.pos).setY(0)
    const u = center.dot(right), v = center.dot(up)
    center.addScaledVector(right, Math.round(u / TEXEL) * TEXEL - u).addScaledVector(up, Math.round(v / TEXEL) * TEXEL - v)
    l.target.position.copy(center)
    l.position.copy(center).add(OFFSET)
  })

  return (
    <directionalLight
      ref={light}
      intensity={1.4}
      color="#b8d0ff"
      castShadow={quality === 'high'}
      shadow-mapSize={[MAP_SIZE, MAP_SIZE]}
      shadow-camera-left={-HALF}
      shadow-camera-right={HALF}
      shadow-camera-top={HALF}
      shadow-camera-bottom={-HALF}
      shadow-camera-near={1}
      shadow-camera-far={120}
      shadow-bias={-0.0004}
      shadow-normalBias={0.04}
    />
  )
}
