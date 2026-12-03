import { Environment, Lightformer } from '@react-three/drei'
import { Ground } from './Ground'
import { Forest } from './Forest'
import { DataBlocks } from './DataBlocks'
import { DataTower } from './DataTower'
import { Structures } from './Structures'
import { Mountains } from './Mountains'
import { ArenaWall } from './ArenaWall'
import { DataParticles } from './DataParticles'
import { Sky } from './Sky'
import { Effects } from './Effects'
import { PALETTE } from './glow'
import { MoonLight } from './MoonLight'
import { Grass } from './Grass'
import { GroundCover } from './GroundCover'
import { Atmosphere } from './Atmosphere'
import { Pond } from './Pond'
import { Bamboo } from './Bamboo'

/** Sector: Digital Forest. Lighting, atmosphere and all static scenery. */
export function World() {
  return (
    <>
      <fogExp2 attach="fog" args={['#0b1a2a', 0.016]} />
      <Sky />

      {/* Procedural environment map (no downloads): gives metal surfaces cyan/blue reflections. */}
      <Environment resolution={256} frames={1} environmentIntensity={0.35}>
        <Lightformer form="rect" intensity={3} color={PALETTE.cyan} position={[0, 8, -20]} scale={[30, 4, 1]} />
        <Lightformer form="rect" intensity={2} color={PALETTE.blue} position={[-20, 4, 10]} rotation-y={Math.PI / 2} scale={[20, 6, 1]} />
        <Lightformer form="ring" intensity={1.5} color={PALETTE.teal} position={[15, 10, 10]} scale={6} />
      </Environment>

      <hemisphereLight args={['#6f9ccc', '#1c2416', 0.7]} />
      {/* Moonlight: casts shadows around the player on High graphics. */}
      <MoonLight />
      {/* Rim light from behind the player at spawn: outlines the character in blue. */}
      <directionalLight position={[0, 10, -30]} intensity={1.2} color="#2f7dff" />

      <Ground />
      <Mountains />
      <Forest />
      <Grass />
      <GroundCover />
      <Atmosphere />
      <Pond />
      <Bamboo />
      <DataBlocks />
      <Structures />
      <DataTower />
      <ArenaWall />
      <DataParticles />
      <Effects />
    </>
  )
}
