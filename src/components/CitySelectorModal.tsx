import React, { useState } from 'react';
import { Compass, Loader2, MapPin, Navigation, Search, X } from 'lucide-react';
import type { CityWorldData } from '../types/city';
import { PRESET_CITIES } from '../world/presetCities';
import {
  loadLiveRealCity,
  reverseGeocodePlace,
  searchRealPlaces,
  type PlaceSearchResult,
} from '../world/realCityService';

interface CitySelectorModalProps {
  isOpen: boolean;
  currentCityId: string;
  onClose: () => void;
  onSelectCity: (city: CityWorldData) => void;
}

export const CitySelectorModal: React.FC<CitySelectorModalProps> = ({
  isOpen,
  currentCityId,
  onClose,
  onSelectCity,
}) => {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [loadingWorld, setLoadingWorld] = useState<string | null>(null);
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setErrorMsg(null);
    setSearching(true);
    try {
      const found = await searchRealPlaces(query);
      setResults(found);
      if (found.length === 0) {
        setErrorMsg('No se encontraron lugares con ese nombre. Prueba con ciudad y país.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al buscar ubicación.');
    } finally {
      setSearching(false);
    }
  };

  const handleLoadPlace = async (place: PlaceSearchResult) => {
    setErrorMsg(null);
    setLoadingWorld(place.name);
    try {
      const cityData = await loadLiveRealCity(place.lat, place.lng, place.name, place.subtitle);
      onSelectCity(cityData);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudieron cargar los datos de OpenStreetMap para este sitio.'
      );
    } finally {
      setLoadingWorld(null);
    }
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setErrorMsg('Tu navegador no soporta geolocalización.');
      return;
    }
    setErrorMsg(null);
    setLoadingWorld('Tu ubicación actual');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const info = await reverseGeocodePlace(latitude, longitude);
          const cityData = await loadLiveRealCity(latitude, longitude, info.name, info.subtitle);
          onSelectCity(cityData);
          onClose();
        } catch (err) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Error al generar el terreno 3D de tu ubicación.'
          );
        } finally {
          setLoadingWorld(null);
        }
      },
      () => {
        setLoadingWorld(null);
        setErrorMsg('No se pudo obtener permiso de ubicación. Busca cualquier ciudad arriba.');
      },
      { enableHighAccuracy: true, timeout: 9000 }
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="city-modal-title"
    >
      <div className="w-full max-w-2xl bg-slate-900 border border-white/15 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2 id="city-modal-title" className="text-lg font-semibold font-display text-white">
              Seleccionar Ciudad y Terreno Real
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Calles, edificios y elevación real de OpenStreetMap y Open-Meteo
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(loadingWorld)}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
            aria-label="Cerrar selector"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {/* Search Bar + GPS */}
          <div className="space-y-3">
            <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Ej: Palermo Buenos Aires, Centro de Quito, París..."
                  className="w-full bg-slate-950 border border-white/15 rounded-lg pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>
              <button
                type="submit"
                disabled={searching || Boolean(loadingWorld)}
                className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-2"
              >
                {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                Buscar Lugar
              </button>
              <button
                type="button"
                onClick={handleUseMyLocation}
                disabled={Boolean(loadingWorld)}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 border border-white/10 font-medium text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-2"
              >
                <Navigation className="w-4 h-4 text-emerald-400" />
                Mi Ubicación
              </button>
            </form>

            {loadingWorld && (
              <div className="flex items-center gap-3 px-4 py-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-sm">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>
                  Generando calles 3D, edificios y mapa real de elevación para{' '}
                  <strong className="font-semibold text-white">{loadingWorld}</strong>...
                </span>
              </div>
            )}

            {errorMsg && (
              <div className="px-4 py-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-sm">
                {errorMsg}
              </div>
            )}
          </div>

          {/* Search Results */}
          {results.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-medium text-slate-400">Resultados Reales</h3>
              <div className="divide-y divide-white/10 border border-white/10 rounded-lg bg-slate-950/60 overflow-hidden">
                {results.map((place) => (
                  <button
                    key={place.placeId}
                    type="button"
                    disabled={Boolean(loadingWorld)}
                    onClick={() => handleLoadPlace(place)}
                    className="w-full text-left px-4 py-3 hover:bg-white/5 transition-colors flex items-center justify-between gap-4 disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">{place.name}</div>
                      <div className="text-xs text-slate-400 truncate mt-0.5">{place.subtitle}</div>
                    </div>
                    <span className="text-xs font-medium text-amber-400 whitespace-nowrap shrink-0">
                      Cargar 3D
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Curated Real-World Presets */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium text-slate-400">
                Ciudades Emblemáticas (Carga Instantánea)
              </h3>
              <span className="text-xs text-slate-500">Topografía real incluida</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {PRESET_CITIES.map((preset) => {
                const isActive = preset.id === currentCityId;
                const elevDelta =
                  preset.elevation.maxRealElevation - preset.elevation.minRealElevation;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={Boolean(loadingWorld)}
                    onClick={() => {
                      onSelectCity(preset);
                      onClose();
                    }}
                    className={`text-left p-4 rounded-lg border transition-colors flex flex-col justify-between gap-2 ${
                      isActive
                        ? 'bg-amber-500/15 border-amber-400/60'
                        : 'bg-slate-950/70 border-white/10 hover:border-white/25 hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-white">{preset.name}</span>
                      {isActive ? (
                        <Compass className="w-4 h-4 text-amber-400 shrink-0" />
                      ) : (
                        <MapPin className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{preset.subtitle}</p>
                    <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums pt-1">
                      <span>{preset.roads.length} vías</span>
                      <span aria-hidden="true">·</span>
                      <span>Desnivel {elevDelta} m</span>
                      <span aria-hidden="true">·</span>
                      <span>{preset.elevation.minRealElevation} m s.n.m.</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
