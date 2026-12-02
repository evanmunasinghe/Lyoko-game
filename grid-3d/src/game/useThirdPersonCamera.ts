import { useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { useRapier, type RapierRigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import type { LookState } from '../input/useMouseLook'
import { CAMERA } from './config'
import { runtime } from './runtime'

/**
 * Orbit camera around the player driven by mouse yaw/pitch.
 * Camera collision: raycast from the look-at point toward the desired camera
 * spot; if something is in the way, pull the camera in front of it.
 */
export function useThirdPersonCamera(body: RefObject<RapierRigidBody | null>, look: RefObject<LookState>) {
  const { world, rapier } = useRapier()
  const ray = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier])
  const target = useMemo(() => new THREE.Vector3(), [])
  const dir = useMemo(() => new THREE.Vector3(), [])
  const dist = useRef<number>(CAMERA.distance)
  const initialized = useRef(false)

  useFrame(({ camera }, dt) => {
    const b = body.current
    if (!b) return
    const p = b.translation()
    const { yaw, pitch } = look.current
    runtime.cameraYaw = yaw

    // Smooth the follow point so physics jitter never reaches the camera.
    const goal = new THREE.Vector3(p.x, p.y + CAMERA.height, p.z)
    if (!initialized.current) { target.copy(goal); initialized.current = true }
    else target.lerp(goal, 1 - Math.exp(-18 * dt))

    dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))

    ray.origin.x = target.x; ray.origin.y = target.y; ray.origin.z = target.z
    ray.dir.x = dir.x; ray.dir.y = dir.y; ray.dir.z = dir.z
    const hit = world.castRay(ray, CAMERA.distance, true, undefined, undefined, undefined, b)
    const wanted = hit ? Math.max(CAMERA.minDistance, hit.timeOfImpact - 0.3) : CAMERA.distance

    // Snap in fast when blocked, ease back out slowly.
    const lambda = wanted < dist.current ? 30 : 4
    dist.current = THREE.MathUtils.damp(dist.current, wanted, lambda, dt)

    camera.position.copy(target).addScaledVector(dir, dist.current)
    camera.lookAt(target)

    // Hit shake: smooth sine noise (not per-frame random) so it reads as impact, not jitter.
    if (runtime.shake > 0.001) {
      const t = performance.now() / 1000
      const s = runtime.shake * 0.12
      camera.position.x += Math.sin(t * 53) * s
      camera.position.y += Math.sin(t * 71 + 1) * s
      camera.rotation.z += Math.sin(t * 61 + 2) * s * 0.2
      runtime.shake *= Math.exp(-9 * dt)
    }

    // Supersprint speed effect: widen the FOV.
    const cam = camera as THREE.PerspectiveCamera
    const fov = THREE.MathUtils.damp(cam.fov, runtime.sprinting ? CAMERA.sprintFov : CAMERA.fov, 6, dt)
    if (Math.abs(fov - cam.fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix() }
  })
}
