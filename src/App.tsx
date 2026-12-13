import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  ChevronDown,
  ChevronUp,
  Flag,
  Home,
  MapPin,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Sun,
  Sunset,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BikeAudioEngine } from './audio/bikeAudio';
import { BikeWorldCanvas } from './components/BikeWorldCanvas';
import { CitySelectorModal } from './components/CitySelectorModal';
import { MainMenuOverlay } from './components/MainMenuOverlay';
import { Minimap } from './components/Minimap';
import type { BikeInputState } from './physics/bikePhysics';
import type {
  BikeTelemetry,
  CameraMode,
  CityWorldData,
  GameMode,
  TimeOfDay,
} from './types/city';
import { DEFAULT_LOADOUT, type PlayerLoadout } from './types/customization';
import { PRESET_CITIES } from './world/presetCities';
import { sampleGroundHeight } from './world/terrainMath';

const LOADOUT_STORAGE_KEY = 'lafuga-loadout-v1';

function loadSavedLoadout(): PlayerLoadout {
  try {
    const raw = localStorage.getItem(LOADOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_LOADOUT;
    const parsed = JSON.parse(raw) as Partial<PlayerLoadout>;
    return {
      ...DEFAULT_LOADOUT,
      ...parsed,
    };
  } catch {
    return DEFAULT_LOADOUT;
  }
}

function formatClock(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export default function App() {
  const [city, setCity] = useState<CityWorldData>(PRESET_CITIES[0]);
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('morning');
  const gameMode: GameMode = 'circuit';
  const [inMenu, setInMenu] = useState(true);
  const [showRiderInMenu, setShowRiderInMenu] = useState(true);
  const [loadout, setLoadout] = useState<PlayerLoadout>(loadSavedLoadout);
  const [muted, setMuted] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [cityModalOpen, setCityModalOpen] = useState(false);
  const [showTouchControls, setShowTouchControls] = useState(false);

  const audioEngine = useMemo(() => new BikeAudioEngine(), []);
  const virtualInputRef = useRef<Partial<BikeInputState>>({});
  const gearCommandRef = useRef({ delta: 0, resetTrigger: 0, recoverTrigger: 0 });

  const handleChangeLoadout = useCallback((next: PlayerLoadout) => {
    setLoadout(next);
    try {
      localStorage.setItem(LOADOUT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const handleStartRace = useCallback(() => {
    audioEngine.unlock();
    setInMenu(false);
  }, [audioEngine]);

  const [telemetry, setTelemetry] = useState<BikeTelemetry>(() => {
    const first = PRESET_CITIES[0];
    const startH = sampleGroundHeight(first.elevation, first.spawn.x, first.spawn.z);
    return {
      speedKmh: 0,
      slopePercent: 0,
      altitudeMeters: Math.round(first.elevation.minRealElevation + startH),
      gear: 3,
      cadenceRpm: 0,
      stamina: 100,
      distanceMeters: 0,
      elapsedSeconds: 0,
      currentCheckpointIndex: 0,
      totalCheckpoints: first.checkpoints.length,
      circuitFinished: false,
      bestTimeSeconds: null,
      onRoad: true,
      playerX: first.spawn.x,
      playerZ: first.spawn.z,
      heading: first.spawn.heading,
      activeRoadName: first.roads[first.roads.length - 1]?.name || 'Ruta Principal',
    };
  });

  useEffect(() => {
    const isCoarse = window.matchMedia?.('(pointer: coarse)').matches;
    if (isCoarse) setShowTouchControls(true);
    return () => {
      audioEngine.dispose();
    };
  }, [audioEngine]);

  const cycleCamera = useCallback(() => {
    setCameraMode((prev) =>
      prev === 'chase' ? 'first-person' : prev === 'first-person' ? 'cinematic' : 'chase'
    );
  }, []);

  const cycleTimeOfDay = useCallback(() => {
    setTimeOfDay((prev) =>
      prev === 'morning' ? 'sunset' : prev === 'sunset' ? 'night' : 'morning'
    );
  }, []);

  const toggleMute = useCallback(() => {
    audioEngine.unlock();
    setMuted((prev) => {
      const next = !prev;
      audioEngine.setMuted(next);
      return next;
    });
  }, [audioEngine]);

  const toggleDock = useCallback(() => {
    setDockOpen((prev) => !prev);
  }, []);

  const handleRestartRoute = useCallback(() => {
    gearCommandRef.current.resetTrigger += 1;
  }, []);

  const handleRecoverToRoad = useCallback(() => {
    gearCommandRef.current.recoverTrigger += 1;
  }, []);

  const setVirtualKey = (key: keyof BikeInputState, pressed: boolean) => {
    audioEngine.unlock();
    virtualInputRef.current[key] = pressed;
  };

  const nextCheckpoint = city.checkpoints[telemetry.currentCheckpointIndex];
  const distToNext = nextCheckpoint
    ? Math.round(Math.hypot(nextCheckpoint.x - telemetry.playerX, nextCheckpoint.z - telemetry.playerZ))
    : 0;

  const circuitElevationSvg = useMemo(() => {
    const path = city.circuitPath;
    if (!path || path.length < 3) return null;
    const heights = path.map((p) => sampleGroundHeight(city.elevation, p.x, p.z));
    const minH = Math.min(...heights);
    const maxH = Math.max(...heights);
    const span = Math.max(10, maxH - minH);
    const w = 220;
    const h = 30;
    const coords = heights.map((val, idx) => ({
      x: (idx / (heights.length - 1)) * w,
      y: h - 3 - ((val - minH) / span) * (h - 6),
    }));
    const pts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`);
    const areaD = `M0,${h} L${pts.join(' L')} L${w},${h} Z`;
    const lineD = `M${pts.join(' L')}`;
    return {
      w,
      h,
      areaD,
      lineD,
      coords,
      minAbs: Math.round(city.elevation.minRealElevation + minH),
      maxAbs: Math.round(city.elevation.minRealElevation + maxH),
    };
  }, [city]);

  const cameraLabel =
    cameraMode === 'chase'
      ? 'Persecución'
      : cameraMode === 'first-person'
      ? 'Manillar 1ª P.'
      : 'Cinematográfica';

  const timeLabel =
    timeOfDay === 'morning' ? 'Día' : timeOfDay === 'sunset' ? 'Atardecer' : 'Nocturno';

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Full-viewport 3D WebGL World */}
      <BikeWorldCanvas
        city={city}
        cameraMode={cameraMode}
        timeOfDay={timeOfDay}
        gameMode={gameMode}
        loadout={loadout}
        isMenuActive={inMenu}
        showRiderInMenu={showRiderInMenu}
        audioEngine={audioEngine}
        virtualInputRef={virtualInputRef}
        gearCommandRef={gearCommandRef}
        onTelemetry={setTelemetry}
        onCameraCycle={cycleCamera}
        onToggleDock={toggleDock}
      />

      {/* LA FUGA Start & Customization Menu */}
      {inMenu && (
        <MainMenuOverlay
          city={city}
          loadout={loadout}
          showRider={showRiderInMenu}
          onToggleShowRider={() => setShowRiderInMenu((v) => !v)}
          onChangeLoadout={handleChangeLoadout}
          onStartRace={handleStartRace}
          onOpenCitySelector={() => setCityModalOpen(true)}
        />
      )}

      {/* Top-Left Telemetry HUD */}
      {!inMenu && (
      <div className="pointer-events-none fixed top-4 left-4 z-20 flex flex-col gap-2.5 max-w-[calc(100vw-2rem)] sm:max-w-md">
        <div className="pointer-events-auto bg-slate-950/85 border border-white/15 rounded-xl px-4 py-3 shadow-xl">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <h1 className="text-sm font-semibold font-display text-white tracking-tight">
                {city.name}
              </h1>
              <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5 truncate max-w-[240px]">
                <span>{telemetry.activeRoadName}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{telemetry.altitudeMeters} m</span>
              </div>
            </div>

            <div className="text-right">
              <div className="text-3xl font-bold font-display tabular-nums leading-none text-white">
                {telemetry.speedKmh}
                <span className="text-xs font-medium text-slate-400 ml-1">km/h</span>
              </div>
            </div>
          </div>

          <div className="mt-2.5 pt-2.5 border-t border-white/10 flex items-center justify-between gap-4 text-xs tabular-nums">
            <div className="flex items-center gap-3 text-slate-300">
              <span>
                Pendiente{' '}
                <strong
                  className={
                    telemetry.slopePercent >= 5
                      ? 'text-amber-400'
                      : telemetry.slopePercent <= -4
                      ? 'text-emerald-400'
                      : 'text-white'
                  }
                >
                  {telemetry.slopePercent > 0 ? `+${telemetry.slopePercent}%` : `${telemetry.slopePercent}%`}
                </strong>
              </span>
              <span aria-hidden="true" className="text-slate-600">
                /
              </span>
              <span>
                Marcha <strong className="text-amber-400 font-mono">{telemetry.gear}</strong>
              </span>
            </div>
            <div className="text-slate-300 font-mono">
              {telemetry.distanceMeters} m
            </div>
          </div>
        </div>

        {/* Circuit Progress Strip */}
        {gameMode === 'circuit' && (
          <div className="pointer-events-auto bg-slate-950/85 border border-white/15 rounded-xl px-4 py-2.5 shadow-lg flex flex-col gap-2 text-xs tabular-nums">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 min-w-0">
                <Flag className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="text-slate-200 truncate">
                  {telemetry.circuitFinished
                    ? 'Circuito completado'
                    : `Control ${telemetry.currentCheckpointIndex + 1}/${telemetry.totalCheckpoints} · ${distToNext} m`}
                </span>
              </div>
              <span className="font-mono font-semibold text-white shrink-0">
                {formatClock(telemetry.elapsedSeconds)}
              </span>
            </div>
            {circuitElevationSvg && (
              <div className="flex items-center gap-2 pt-1 border-t border-white/10">
                <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                  {circuitElevationSvg.minAbs}–{circuitElevationSvg.maxAbs}m
                </span>
                <svg
                  viewBox={`0 0 ${circuitElevationSvg.w} ${circuitElevationSvg.h}`}
                  className="w-full h-6 overflow-visible"
                  aria-hidden="true"
                >
                  <path d={circuitElevationSvg.areaD} fill="rgba(14, 165, 233, 0.25)" />
                  <path
                    d={circuitElevationSvg.lineD}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="1.6"
                  />
                  {(() => {
                    const ratio =
                      telemetry.currentCheckpointIndex /
                      Math.max(1, telemetry.totalCheckpoints - 1);
                    const idx = Math.min(
                      circuitElevationSvg.coords.length - 1,
                      Math.round(ratio * (circuitElevationSvg.coords.length - 1))
                    );
                    const pt = circuitElevationSvg.coords[idx];
                    return <circle cx={pt.x} cy={pt.y} r="3" fill="#f59e0b" />;
                  })()}
                </svg>
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {/* Top-Right Compact Controls & Minimap */}
      {!inMenu && (
      <div className="pointer-events-none fixed top-4 right-4 z-20 flex flex-col items-end gap-3">
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setInMenu(true)}
            className="px-3 py-2 bg-slate-950/85 hover:bg-slate-900 text-slate-100 border border-white/15 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
            title="Volver al Menú de LA FUGA"
          >
            <Home className="w-3.5 h-3.5 text-amber-400" />
            Menú
          </button>

          <button
            type="button"
            onClick={() => setCityModalOpen(true)}
            className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs rounded-lg shadow-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            <MapPin className="w-3.5 h-3.5" />
            Cambiar Ciudad
          </button>

          <button
            type="button"
            onClick={cycleCamera}
            className="px-3 py-2 bg-slate-950/85 hover:bg-slate-900 text-slate-100 border border-white/15 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
            title="Cambiar cámara (C)"
          >
            <Camera className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">{cameraLabel}</span>
          </button>

          <button
            type="button"
            onClick={cycleTimeOfDay}
            className="px-3 py-2 bg-slate-950/85 hover:bg-slate-900 text-slate-100 border border-white/15 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
            title="Cambiar iluminación"
          >
            {timeOfDay === 'morning' ? (
              <Sun className="w-3.5 h-3.5 text-amber-300" />
            ) : timeOfDay === 'sunset' ? (
              <Sunset className="w-3.5 h-3.5 text-orange-400" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-indigo-300" />
            )}
            <span className="hidden md:inline">{timeLabel}</span>
          </button>

          <button
            type="button"
            onClick={toggleMute}
            className="p-2 bg-slate-950/85 hover:bg-slate-900 text-slate-100 border border-white/15 rounded-lg transition-colors"
            aria-label={muted ? 'Activar audio' : 'Silenciar audio'}
            title={muted ? 'Activar audio' : 'Silenciar audio'}
          >
            {muted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
          </button>
        </div>

        {/* Real-time OSM Radar Minimap */}
        <div className="pointer-events-auto hidden sm:block">
          <Minimap
            city={city}
            playerX={telemetry.playerX}
            playerZ={telemetry.playerZ}
            heading={telemetry.heading}
            currentCheckpointIndex={telemetry.currentCheckpointIndex}
            circuitFinished={telemetry.circuitFinished}
            gameMode={gameMode}
          />
        </div>
      </div>
      )}

      {/* Circuit Complete Banner */}
      {!inMenu && telemetry.circuitFinished && (
        <div className="fixed inset-x-0 top-24 z-30 flex justify-center px-4 pointer-events-none">
          <div className="pointer-events-auto bg-slate-950/95 border border-emerald-400/50 rounded-xl px-6 py-4 shadow-2xl flex flex-col sm:flex-row items-center gap-5">
            <div>
              <h2 className="text-base font-semibold font-display text-emerald-300">
                Meta Alcanzada en {city.name}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5 tabular-nums">
                Tiempo: <strong className="text-white font-mono">{formatClock(telemetry.elapsedSeconds)}</strong>
                {telemetry.bestTimeSeconds !== null && (
                  <>
                    {' '}
                    · Récord:{' '}
                    <strong className="text-amber-400 font-mono">
                      {formatClock(telemetry.bestTimeSeconds)}
                    </strong>
                  </>
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setInMenu(true)}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Menú Principal
              </button>
              <button
                type="button"
                onClick={handleRestartRoute}
                className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Volver a Rodar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Touch Controls for Mobile / Tablet */}
      {!inMenu && showTouchControls && (
        <div className="fixed inset-x-4 bottom-24 z-20 flex items-end justify-between pointer-events-none">
          <div className="pointer-events-auto flex gap-2">
            <button
              type="button"
              onPointerDown={() => setVirtualKey('left', true)}
              onPointerUp={() => setVirtualKey('left', false)}
              onPointerLeave={() => setVirtualKey('left', false)}
              className="w-14 h-14 rounded-xl bg-slate-950/85 border border-white/20 text-white font-bold text-lg active:bg-amber-500 active:text-slate-950"
              aria-label="Girar izquierda"
            >
              ←
            </button>
            <button
              type="button"
              onPointerDown={() => setVirtualKey('right', true)}
              onPointerUp={() => setVirtualKey('right', false)}
              onPointerLeave={() => setVirtualKey('right', false)}
              className="w-14 h-14 rounded-xl bg-slate-950/85 border border-white/20 text-white font-bold text-lg active:bg-amber-500 active:text-slate-950"
              aria-label="Girar derecha"
            >
              →
            </button>
          </div>
          <div className="pointer-events-auto flex gap-2">
            <button
              type="button"
              onPointerDown={() => setVirtualKey('brake', true)}
              onPointerUp={() => setVirtualKey('brake', false)}
              onPointerLeave={() => setVirtualKey('brake', false)}
              className="px-4 h-14 rounded-xl bg-slate-950/85 border border-white/20 text-rose-300 font-semibold text-xs active:bg-rose-500 active:text-white"
            >
              Freno
            </button>
            <button
              type="button"
              onPointerDown={() => setVirtualKey('forward', true)}
              onPointerUp={() => setVirtualKey('forward', false)}
              onPointerLeave={() => setVirtualKey('forward', false)}
              className="px-5 h-14 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs active:bg-amber-400"
            >
              Pedalear
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Bottom Control Dock */}
      {!inMenu && (
      <div
        className="fixed bottom-4 left-1/2 z-20 transition-transform duration-200"
        style={{
          transform: dockOpen ? 'translate(-50%, 0)' : 'translate(-50%, calc(100% - 34px))',
          maxWidth: 'min(900px, 94vw)',
          width: 'max-content',
        }}
      >
        <div className="flex justify-center">
          <button
            type="button"
            onClick={toggleDock}
            className="px-3 py-1 bg-slate-950/90 border border-b-0 border-white/15 rounded-t-lg text-[11px] font-medium text-slate-300 hover:text-white flex items-center gap-1"
          >
            {dockOpen ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" /> Ocultar barra (H)
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" /> Mostrar controles (H)
              </>
            )}
          </button>
        </div>

        <div className="bg-slate-950/90 border border-white/15 rounded-xl px-4 py-2.5 shadow-2xl flex flex-wrap items-center justify-center gap-4">
          {/* Gear Shifter */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-400 mr-1">Marcha</span>
            <button
              type="button"
              onClick={() => {
                gearCommandRef.current.delta -= 1;
              }}
              className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
              aria-label="Bajar marcha"
              title="Bajar marcha (Q)"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="w-6 text-center font-mono font-bold text-sm text-amber-400 tabular-nums">
              {telemetry.gear}
            </span>
            <button
              type="button"
              onClick={() => {
                gearCommandRef.current.delta += 1;
              }}
              className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
              aria-label="Subir marcha"
              title="Subir marcha (E)"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="h-5 w-px bg-white/10 hidden sm:block" />

          {/* Stamina Bar */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">Energía</span>
            <div className="w-20 h-2 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all duration-100"
                style={{ width: `${telemetry.stamina}%` }}
              />
            </div>
          </div>

          <div className="h-5 w-px bg-white/10 hidden sm:block" />

          {/* Quick Actions */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => audioEngine.ringBell()}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
              title="Timbre (B)"
            >
              <Bell className="w-3.5 h-3.5 text-amber-400" />
              Timbre
            </button>
            <button
              type="button"
              onClick={handleRecoverToRoad}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
              title="Volver a la calle más cercana (R)"
            >
              <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
              Centrar
            </button>
            <button
              type="button"
              onClick={() => setShowTouchControls((v) => !v)}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {showTouchControls ? 'Ocultar Táctil' : 'Controles Táctiles'}
            </button>
          </div>

          {/* Concise Keyboard Guide */}
          <div className="hidden lg:flex items-center gap-2 text-[11px] text-slate-400 pl-2 border-l border-white/10">
            <span>W/A/S/D o Flechas</span>
            <span aria-hidden="true">·</span>
            <span>Espacio Freno</span>
            <span aria-hidden="true">·</span>
            <span>Shift Sprint</span>
            <span aria-hidden="true">·</span>
            <span>Q/E Marchas</span>
          </div>
        </div>
      </div>
      )}

      {/* City & Terrain Selector Modal */}
      <CitySelectorModal
        isOpen={cityModalOpen}
        currentCityId={city.id}
        onClose={() => setCityModalOpen(false)}
        onSelectCity={(nextCity) => setCity(nextCity)}
      />
    </div>
  );
}
