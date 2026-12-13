import type {
  CityArea,
  CityBuilding,
  CityRoad,
  CityWorldData,
  ElevationGrid,
  Point2D,
  RoadKind,
} from '../types/city';
import { findNearestRoad, generateRouteCheckpoints } from './terrainMath';

export interface PlaceSearchResult {
  placeId: string;
  name: string;
  subtitle: string;
  lat: number;
  lng: number;
}

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const liveCityCache = new Map<string, CityWorldData>();

function metersPerDegLat(): number {
  return 110540;
}

function metersPerDegLng(lat: number): number {
  return 111320 * Math.cos((lat * Math.PI) / 180);
}

function projectToLocal(lat: number, lng: number, centerLat: number, centerLng: number): Point2D {
  return {
    x: (lng - centerLng) * metersPerDegLng(centerLat),
    z: -(lat - centerLat) * metersPerDegLat(),
  };
}

export async function searchRealPlaces(query: string): Promise<PlaceSearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&q=${encodeURIComponent(
    q
  )}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error('No se pudo consultar el servicio de búsqueda geográfica.');
  }
  const data = (await res.json()) as Array<{
    place_id: number;
    display_name: string;
    lat: string;
    lon: string;
    name?: string;
    address?: {
      city?: string;
      town?: string;
      village?: string;
      state?: string;
      country?: string;
      suburb?: string;
      neighbourhood?: string;
    };
  }>;

  return data.map((item) => {
    const parts = item.display_name.split(',').map((s) => s.trim());
    const primaryName =
      item.name ||
      item.address?.neighbourhood ||
      item.address?.suburb ||
      item.address?.city ||
      parts[0] ||
      q;
    const secondary = parts.slice(1, 4).join(', ') || 'Ubicación real OpenStreetMap';
    return {
      placeId: String(item.place_id),
      name: primaryName,
      subtitle: secondary,
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
    };
  });
}

export async function reverseGeocodePlace(lat: number, lng: number): Promise<{ name: string; subtitle: string }> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('reverse failed');
    const data = (await res.json()) as {
      display_name?: string;
      address?: {
        neighbourhood?: string;
        suburb?: string;
        city?: string;
        town?: string;
        village?: string;
        country?: string;
      };
    };
    const name =
      data.address?.neighbourhood ||
      data.address?.suburb ||
      data.address?.city ||
      data.address?.town ||
      data.address?.village ||
      'Tu Ubicación Actual';
    const subtitle = [data.address?.city || data.address?.town, data.address?.country]
      .filter(Boolean)
      .join(', ') || 'Terreno y calles reales del sitio';
    return { name, subtitle };
  } catch {
    return {
      name: 'Tu Ubicación Actual',
      subtitle: `${lat.toFixed(4)}, ${lng.toFixed(4)} · Datos reales`,
    };
  }
}

async function fetchRealElevationGrid(
  centerLat: number,
  centerLng: number,
  halfSize = 550,
  size = 13
): Promise<ElevationGrid> {
  const mLat = metersPerDegLat();
  const mLng = metersPerDegLng(centerLat);

  const lats: number[] = [];
  const lngs: number[] = [];
  for (let iz = 0; iz < size; iz++) {
    for (let ix = 0; ix < size; ix++) {
      const x = -halfSize + (ix / (size - 1)) * (halfSize * 2);
      const z = -halfSize + (iz / (size - 1)) * (halfSize * 2);
      const lat = centerLat - z / mLat;
      const lng = centerLng + x / mLng;
      lats.push(Number(lat.toFixed(5)));
      lngs.push(Number(lng.toFixed(5)));
    }
  }

  // Open-Meteo accepts up to 100 coordinates per request cleanly -> batch in chunks of 90
  const rawElevations: number[] = [];
  const chunkSize = 90;
  for (let start = 0; start < lats.length; start += chunkSize) {
    const latChunk = lats.slice(start, start + chunkSize).join(',');
    const lngChunk = lngs.slice(start, start + chunkSize).join(',');
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${latChunk}&longitude=${lngChunk}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error('Error consultando elevación del terreno.');
    }
    const json = (await res.json()) as { elevation?: number[] };
    if (!Array.isArray(json.elevation)) {
      throw new Error('Respuesta inválida de elevación.');
    }
    rawElevations.push(...json.elevation);
  }

  let minReal = Infinity;
  let maxReal = -Infinity;
  for (const h of rawElevations) {
    if (Number.isFinite(h)) {
      if (h < minReal) minReal = h;
      if (h > maxReal) maxReal = h;
    }
  }
  if (!Number.isFinite(minReal)) {
    minReal = 0;
    maxReal = 0;
  }

  const heights = new Float32Array(size * size);
  for (let i = 0; i < heights.length; i++) {
    const val = Number.isFinite(rawElevations[i]) ? rawElevations[i] : minReal;
    heights[i] = val - minReal;
  }

  return {
    halfSize,
    size,
    heights,
    minRealElevation: Math.round(minReal),
    maxRealElevation: Math.round(maxReal),
  };
}

interface OverpassElement {
  type: 'node' | 'way';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
}

async function fetchOverpassCity(lat: number, lng: number): Promise<OverpassElement[]> {
  const query = `
    [out:json][timeout:18];
    (
      way["highway"~"^(primary|secondary|tertiary|residential|cycleway|living_street|unclassified|pedestrian|service|path)$"](around:520,${lat},${lng});
      way["building"](around:420,${lat},${lng});
      way["leisure"~"^(park|garden|playground)$"](around:480,${lat},${lng});
      way["natural"="water"](around:520,${lat},${lng});
    );
    out body;
    >;
    out skel qt;
  `.trim();

  let lastError: unknown = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 16000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (!res.ok) continue;
      const json = (await res.json()) as { elements?: OverpassElement[] };
      if (Array.isArray(json.elements)) {
        return json.elements;
      }
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('No se pudieron descargar las calles y edificios de OpenStreetMap.');
}

function classifyRoad(highway: string, tags: Record<string, string>): { kind: RoadKind; width: number } {
  if (highway === 'cycleway' || tags.bicycle === 'designated') {
    return { kind: 'cycleway', width: 5.5 };
  }
  if (highway === 'primary' || highway === 'trunk') {
    return { kind: 'primary', width: 11.5 };
  }
  if (highway === 'secondary' || highway === 'tertiary') {
    return { kind: 'secondary', width: 9.0 };
  }
  if (highway === 'pedestrian' || highway === 'path' || highway === 'footway') {
    return { kind: 'footway', width: 4.5 };
  }
  return { kind: 'residential', width: 7.2 };
}

function parseBuildingHeight(tags: Record<string, string>, seedId: number): number {
  if (tags.height) {
    const parsed = parseFloat(tags.height.replace(/[^\d.]/g, ''));
    if (Number.isFinite(parsed) && parsed > 2 && parsed < 240) return parsed;
  }
  if (tags['building:levels']) {
    const levels = parseFloat(tags['building:levels']);
    if (Number.isFinite(levels) && levels >= 1 && levels < 80) {
      return levels * 3.4 + 1.5;
    }
  }
  // Realistic deterministic height fallback when OSM lacks level tags
  return 8 + (seedId % 5) * 3.5;
}

const BUILDING_PALETTE = ['#d6cfc4', '#c5ccd4', '#dfd7ca', '#b8c0c8', '#d2b9a5', '#c8c2b8'];

function polygonArea(pts: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].z - pts[j].x * pts[i].z;
  }
  return Math.abs(area) * 0.5;
}

export async function loadLiveRealCity(
  lat: number,
  lng: number,
  name: string,
  subtitle: string
): Promise<CityWorldData> {
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = liveCityCache.get(cacheKey);
  if (cached) return cached;

  const [elevation, elements] = await Promise.all([
    fetchRealElevationGrid(lat, lng, 550, 13).catch((): ElevationGrid => ({
      halfSize: 550,
      size: 13,
      heights: new Float32Array(13 * 13),
      minRealElevation: 0,
      maxRealElevation: 0,
    })),
    fetchOverpassCity(lat, lng),
  ]);

  const nodesMap = new Map<number, Point2D>();
  for (const el of elements) {
    if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
      nodesMap.set(el.id, projectToLocal(el.lat, el.lon, lat, lng));
    }
  }

  const roads: CityRoad[] = [];
  const buildings: CityBuilding[] = [];
  const areas: CityArea[] = [];

  for (const el of elements) {
    if (el.type !== 'way' || !el.nodes || el.nodes.length < 2 || !el.tags) continue;
    const pts: Point2D[] = [];
    for (const nid of el.nodes) {
      const p = nodesMap.get(nid);
      if (p) pts.push(p);
    }
    if (pts.length < 2) continue;

    const tags = el.tags;
    if (tags.highway) {
      const { kind, width } = classifyRoad(tags.highway, tags);
      roads.push({
        id: `osm-r-${el.id}`,
        name: tags.name,
        kind,
        width,
        points: pts,
      });
    } else if (tags.building && pts.length >= 3 && buildings.length < 480) {
      // Drop closing duplicate vertex if present
      const clean =
        pts[0].x === pts[pts.length - 1].x && pts[0].z === pts[pts.length - 1].z
          ? pts.slice(0, -1)
          : pts;
      if (clean.length < 3 || polygonArea(clean) < 12) continue;

      let sx = 0;
      let sz = 0;
      for (const p of clean) {
        sx += p.x;
        sz += p.z;
      }
      const cx = sx / clean.length;
      const cz = sz / clean.length;
      if (Math.hypot(cx, cz) > 460) continue;

      let maxR = 0;
      for (const p of clean) {
        const r = Math.hypot(p.x - cx, p.z - cz);
        if (r > maxR) maxR = r;
      }

      buildings.push({
        id: `osm-b-${el.id}`,
        polygon: clean,
        height: parseBuildingHeight(tags, el.id),
        color: BUILDING_PALETTE[el.id % BUILDING_PALETTE.length],
        centerX: cx,
        centerZ: cz,
        radius: maxR,
      });
    } else if ((tags.leisure || tags.natural === 'water') && pts.length >= 3 && areas.length < 80) {
      const clean =
        pts[0].x === pts[pts.length - 1].x && pts[0].z === pts[pts.length - 1].z
          ? pts.slice(0, -1)
          : pts;
      if (clean.length < 3 || polygonArea(clean) < 40) continue;
      areas.push({
        id: `osm-a-${el.id}`,
        kind: tags.natural === 'water' ? 'water' : 'park',
        polygon: clean,
      });
    }
  }

  // Ensure at least one fallback road if user picked an empty mountain/rural spot
  if (roads.length === 0) {
    roads.push({
      id: 'rural-trail-1',
      name: 'Ruta de Terreno Natural',
      kind: 'cycleway',
      width: 6,
      points: [
        { x: -320, z: 0 },
        { x: -120, z: -40 },
        { x: 0, z: 0 },
        { x: 140, z: 60 },
        { x: 320, z: -20 },
      ],
    });
  }

  const nearSpawn = findNearestRoad(0, 0, roads);
  const spawn = {
    x: nearSpawn.road ? nearSpawn.point.x : 0,
    z: nearSpawn.road ? nearSpawn.point.z : 0,
    heading: nearSpawn.road ? nearSpawn.heading : 0,
  };

  const elevRange = elevation.maxRealElevation - elevation.minRealElevation;
  const world: CityWorldData = {
    id: `live-${cacheKey}`,
    name,
    subtitle: `${subtitle} · Desnivel ${elevRange} m (${elevation.minRealElevation}–${elevation.maxRealElevation} m s.n.m.)`,
    lat,
    lng,
    source: 'live',
    worldRadius: 500,
    elevation,
    roads,
    buildings,
    areas,
    spawn,
    checkpoints: generateRouteCheckpoints(roads, spawn.x, spawn.z, 450),
    biome: elevRange > 45 ? 'mountain' : 'urban',
  };

  liveCityCache.set(cacheKey, world);
  return world;
}
