import { Grid, MeshReflectorMaterial } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { WORLD_SIZE } from '../game/config'
import { useGameStore } from '../store/gameStore'

/** Dark glossy floor that reflects the glowing forest, with a shader grid on top. */
export function Ground() {
  const quality = useGameStore((s) => s.quality)

  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[WORLD_SIZE, 0.5, WORLD_SIZE]} position={[0, -0.5, 0]} />
      </RigidBody>

      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[WORLD_SIZE * 2, WORLD_SIZE * 2]} />
        {quality === 'high' ? (
          // Renders the scene a second time into a blurred mirror texture: the
          // single most expensive effect here. Low quality swaps it out.
          <MeshReflectorMaterial
            resolution={512}
            blur={[400, 120]}
            mixBlur={1}
            mixStrength={3}
            mirror={0}
            depthScale={0.8}
            minDepthThreshold={0.3}
            maxDepthThreshold={1.4}
            color="#030a16"
            metalness={0.7}
            roughness={0.9}
          />
        ) : (
          <meshStandardMaterial color="#040c18" metalness={0.6} roughness={0.5} />
        )}
      </mesh>

      <Grid
        position={[0, 0.02, 0]}
        args={[WORLD_SIZE * 2, WORLD_SIZE * 2]}
        cellSize={2}
        cellThickness={0.5}
        cellColor="#0b3a55"
        sectionSize={10}
        sectionThickness={1.1}
        sectionColor="#22d8ff"
        fadeDistance={120}
        fadeStrength={1.4}
        infiniteGrid
      />
    </>
  )
}
