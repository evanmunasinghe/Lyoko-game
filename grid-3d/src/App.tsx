import { Suspense, useEffect } from 'react'
import { Canvas } from '@react-three/fiber'
import { Physics } from '@react-three/rapier'
import { useGameStore } from './store/gameStore'
import { lockPointer, usePointerLockPause } from './input/pointerLock'
import { isTouch } from './input/touch'
import { TouchControls } from './ui/TouchControls'
import { World } from './world/World'
import { CAMERA } from './game/config'
import { Player } from './game/Player'
import { Clones } from './game/Clones'
import { Enemies } from './game/Enemies'
import { Darts } from './game/Darts'
import { Particles } from './world/Particles'
import { RemotePlayers } from './game/RemotePlayers'
import { Relics } from './game/Relics'
import { Boss } from './game/Boss'
import { CursedZone } from './world/CursedZone'
import { DamageNumbers } from './game/DamageNumbers'
import { disconnect } from './net/net'
import { HUD } from './ui/HUD'
import { GameOverMenu, MainMenu, MatchEndOverlay, PauseMenu, RespawnOverlay } from './ui/Menus'

// Dev-only: append ?shot to the URL to hide menus/HUD for clean screenshots.
const SCREENSHOT_MODE = import.meta.env.DEV && new URLSearchParams(location.search).has('shot')

export default function App() {
  const phase = useGameStore((s) => s.phase)
  const runId = useGameStore((s) => s.runId)
  const character = useGameStore((s) => s.character)
  const online = useGameStore((s) => s.online)
  const matchOver = useGameStore((s) => s.match?.over ?? false)
  usePointerLockPause()
  // Leaving to the main menu leaves the online room.
  useEffect(() => { if (phase === 'menu') disconnect() }, [phase])

  // Clicking the canvas mid-game re-grabs the mouse (e.g. if a lock request was refused).
  const onCanvasClick = () => {
    if (useGameStore.getState().phase === 'playing' && !document.pointerLockElement) lockPointer()
  }

  return (
    <div className="app">
      <Canvas
        shadows // which lights cast is decided per light (MoonLight: High graphics only)
        // Pixel ratio 1 on both: Retina-scale rendering costs ~2.4x the frame time with grass, shadows and AO,
        // and the composer's 4x MSAA keeps High's edges clean.
        dpr={1}
        camera={{ fov: CAMERA.fov, near: 0.1, far: 700, position: [0, 4, 16] }}
        // Antialiasing is done by the effect composer's multisampling instead.
        gl={{ antialias: false, powerPreference: 'high-performance', toneMappingExposure: 1.1 }}
        onClick={onCanvasClick}
      >
        {/* Rapier loads WASM asynchronously, hence Suspense. */}
        <Suspense fallback={null}>
          <Physics paused={phase !== 'playing'}>
            <World />
            {/* key remounts the player on restart, resetting all its refs. */}
            <Player key={`${character}${runId}`} character={character} />
            {character === 'kaito' && <Clones key={`c${runId}`} />}
            <Darts /> {/* always: other players' darts and bolts show for everyone */}
            {online ? <><RemotePlayers /><Relics /><CursedZone /><Boss /></> : <Enemies key={`e${runId}`} />}
            <Particles />
            <DamageNumbers />
          </Physics>
        </Suspense>
      </Canvas>

      {!SCREENSHOT_MODE && phase !== 'menu' && <HUD />}
      {!SCREENSHOT_MODE && isTouch && phase === 'playing' && <TouchControls />}
      {isTouch && phase !== 'menu' && <div className="rotate-hint">Turn your phone sideways to play</div>}
      {!SCREENSHOT_MODE && phase === 'menu' && <MainMenu />}
      {!SCREENSHOT_MODE && phase === 'paused' && <PauseMenu />}
      {!SCREENSHOT_MODE && phase === 'gameover' && (online ? (matchOver ? <MatchEndOverlay /> : <RespawnOverlay />) : <GameOverMenu />)}
    </div>
  )
}
