import { Environment, Lightformer } from '@react-three/drei'
import { Ground } from './Ground'
import { Forest } from './Forest'
import { DataBlocks } from './DataBlocks'
import { CoreSpire } from './CoreSpire'
import { DataParticles } from './DataParticles'
import { Sky } from './Sky'
import { Effects } from './Effects'
import { PALETTE } from './glow'

/** Sector: Digital Forest. Lighting, atmosphere and all static scenery. */
export function World() {
  return (
    <>
      <fogExp2 attach="fog" args={['#05132a', 0.012]} />
      <Sky />

      {/* Procedural environment map (no downloads): gives metal surfaces cyan/blue reflections. */}
      <Environment resolution={256} frames={1} environmentIntensity={0.8}>
        <Lightformer form="rect" intensity={3} color={PALETTE.cyan} position={[0, 8, -20]} scale={[30, 4, 1]} />
        <Lightformer form="rect" intensity={2} color={PALETTE.blue} position={[-20, 4, 10]} rotation-y={Math.PI / 2} scale={[20, 6, 1]} />
        <Lightformer form="ring" intensity={1.5} color={PALETTE.teal} position={[15, 10, 10]} scale={6} />
      </Environment>

      <hemisphereLight args={['#3aa8ff', '#020814', 0.35]} />
      <directionalLight position={[20, 40, 10]} intensity={0.7} color="#9fdcff" />
      {/* Rim light from behind the player at spawn: outlines the character in blue. */}
      <directionalLight position={[0, 10, -30]} intensity={1.2} color="#2f7dff" />

      <Ground />
      <Forest />
      <DataBlocks />
      <CoreSpire />
      <DataParticles />
      <Effects />
    </>
  )
}
