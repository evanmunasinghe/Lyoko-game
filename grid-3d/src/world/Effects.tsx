import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing'
import { useGameStore } from '../store/gameStore'

/** Post-processing: bloom makes HDR (>1.0) colors glow; vignette frames the shot. */
export function Effects() {
  const quality = useGameStore((s) => s.quality)
  return (
    <EffectComposer multisampling={quality === 'high' ? 4 : 0}>
      <Bloom mipmapBlur luminanceThreshold={1} luminanceSmoothing={0.2} intensity={1.15} radius={0.75} />
      <Vignette offset={0.28} darkness={0.75} />
    </EffectComposer>
  )
}
