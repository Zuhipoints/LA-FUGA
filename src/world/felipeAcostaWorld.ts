import demJson from './felipeAcostaDem.json';
import { buildCircuitGapJumps, buildCircuitHazards } from './terrainMath';
import type {
  CheckpointNode,
  CityArea,
  CityBuilding,
  CityRoad,
  CityWorldData,
  ElevationGrid,
  Point2D,
} from '../types/city';

function decodeDemElevation(): ElevationGrid {
  const binaryStr = atob(demJson.dataBase64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const count = demJson.cols * demJson.rows;
  const heights = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    heights[i] = view.getUint16(i * 2, true);
  }

  return {
    halfSize: Math.max(demJson.halfSizeX, demJson.halfSizeZ),
    halfSizeX: demJson.halfSizeX,
    halfSizeZ: demJson.halfSizeZ,
    size: demJson.cols,
    cols: demJson.cols,
    rows: demJson.rows,
    heights,
    minRealElevation: demJson.minRealElevation,
    maxRealElevation: demJson.maxRealElevation,
  };
}

function makeRotatedRect(cx: number, cz: number, w: number, d: number, rotDeg: number): Point2D[] {
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = w / 2;
  const hd = d / 2;
  const corners = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return corners.map(([lx, lz]) => ({
    x: cx + lx * cos - lz * sin,
    z: cz + lx * sin + lz * cos,
  }));
}

function makeCirclePoly(cx: number, cz: number, radius: number, segments = 14): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push({
      x: cx + Math.cos(a) * radius,
      z: cz + Math.sin(a) * radius,
    });
  }
  return pts;
}

function makeBuilding(
  id: string,
  polygon: Point2D[],
  height: number,
  color: string
): CityBuilding {
  let sx = 0;
  let sz = 0;
  for (const p of polygon) {
    sx += p.x;
    sz += p.z;
  }
  const cx = sx / polygon.length;
  const cz = sz / polygon.length;
  let maxR = 0;
  for (const p of polygon) {
    const r = Math.hypot(p.x - cx, p.z - cz);
    if (r > maxR) maxR = r;
  }
  return { id, polygon, height, color, centerX: cx, centerZ: cz, radius: maxR };
}

function smoothPolyline(
  points: Point2D[],
  closed: boolean,
  iterations = 2,
  pinFirstSegments = 0
): Point2D[] {
  let pts = points.map((p) => ({ x: p.x, z: p.z }));
  for (let iter = 0; iter < iterations; iter++) {
    const next: Point2D[] = [];
    if (closed) {
      // Closed loop where last point duplicates first point
      const n = pts.length - 1;
      for (let i = 0; i < n; i++) {
        const p0 = pts[i];
        const p1 = pts[(i + 1) % n];
        if (i < pinFirstSegments) {
          if (i === 0) next.push({ x: p0.x, z: p0.z });
          next.push({
            x: p0.x * 0.5 + p1.x * 0.5,
            z: p0.z * 0.5 + p1.z * 0.5,
          });
          if (i === pinFirstSegments - 1) {
            next.push({ x: p1.x, z: p1.z });
          }
          continue;
        }
        next.push(
          { x: p0.x * 0.75 + p1.x * 0.25, z: p0.z * 0.75 + p1.z * 0.25 },
          { x: p0.x * 0.25 + p1.x * 0.75, z: p0.z * 0.25 + p1.z * 0.75 }
        );
      }
      if (next.length > 0) {
        next.push({ x: next[0].x, z: next[0].z });
      }
    } else {
      next.push({ x: pts[0].x, z: pts[0].z });
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        if (i > 0) {
          next.push({ x: p0.x * 0.75 + p1.x * 0.25, z: p0.z * 0.75 + p1.z * 0.25 });
        }
        if (i < pts.length - 2) {
          next.push({ x: p0.x * 0.25 + p1.x * 0.75, z: p0.z * 0.25 + p1.z * 0.75 });
        }
      }
      const last = pts[pts.length - 1];
      next.push({ x: last.x, z: last.z });
    }
    pts = next;
  }
  return pts;
}

function projectOntoPath(target: Point2D, path: Point2D[]): Point2D {
  let bestDistSq = Infinity;
  let bestX = target.x;
  let bestZ = target.z;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-4) continue;
    const t = Math.max(0, Math.min(1, ((target.x - a.x) * abx + (target.z - a.z) * abz) / lenSq));
    const px = a.x + abx * t;
    const pz = a.z + abz * t;
    const dSq = (target.x - px) ** 2 + (target.z - pz) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = px;
      bestZ = pz;
    }
  }
  return { x: bestX, z: bestZ };
}

export function buildFelipeAcostaWorld(): CityWorldData {
  const elevation = decodeDemElevation();

  // Exact 3.4+ km 5-Terrace Cycling Circuit (Top-to-Bottom downhill route: Upper Ridge -> 5 Terraces -> North Valley -> Meta Salida)
  const rawCircuitLoop: Point2D[] = [
    { x: -316, z: -72 }, // 0: INICIO · Upper Ridge (1211m - Top start straight)
    { x: -235, z: -60 },
    { x: -105, z: -52 },
    { x: 25, z: -38 },
    { x: 105, z: -24 }, // 4: Upper Mirador / Urbanismo Ridge (clear of Redoma Comuna)
    { x: 174, z: -62 }, // 5: East turnaround 3 (Comuna / Terraza D approach)
    { x: 152, z: -74 },
    { x: 86, z: -44 },
    { x: 0, z: -56 },
    { x: -125, z: -70 }, // 9: Terrace 5 (Mirador bench)
    { x: -255, z: -82 },
    { x: -310, z: -100 }, // 11: West switchback 3
    { x: -275, z: -104 },
    { x: -150, z: -92 }, // 13: Terrace 4
    { x: -20, z: -82 },
    { x: 70, z: -66 },
    { x: 148, z: -86 },
    { x: 202, z: -112 }, // 17: East turnaround 2
    { x: 175, z: -116 },
    { x: 95, z: -92 },
    { x: 0, z: -108 },
    { x: -145, z: -116 }, // 21: Terrace 3
    { x: -275, z: -124 },
    { x: -315, z: -138 }, // 23: West switchback 2
    { x: -275, z: -150 },
    { x: -145, z: -146 }, // 25: Terrace 2
    { x: -12, z: -136 },
    { x: 95, z: -120 },
    { x: 180, z: -138 },
    { x: 230, z: -168 }, // 29: East turnaround 1
    { x: 218, z: -182 },
    { x: 155, z: -162 },
    { x: 65, z: -138 },
    { x: -55, z: -158 },
    { x: -175, z: -168 }, // 34: Terrace 1 (Lower-North)
    { x: -282, z: -182 },
    { x: -308, z: -218 },
    { x: -330, z: -250 }, // 37: North Valley bottom (1136m)
    { x: -355, z: -248 }, // 38: North-West spur peak
    { x: -362, z: -218 },
    { x: -348, z: -168 },
    { x: -335, z: -120 }, // 41: Redoma La Fuga (Meta Salida zone)
    { x: -316, z: -72 }, // 42: Close loop back to top ridge
  ];

  // Smooth sharp polyline hairpins into natural flowing curves (keeping start straight pinned at index 0->1)
  const circuitLoop = smoothPolyline(rawCircuitLoop, true, 2, 1);

  const roads: CityRoad[] = [
    // Carretera Panamericana (L-1) sweeping horseshoe highway on the West
    {
      id: 'fa-panamericana',
      name: 'Carretera Panamericana (L-1)',
      kind: 'primary',
      width: 13,
      points: smoothPolyline(
        [
          { x: -560, z: -470 },
          { x: -490, z: -360 },
          { x: -425, z: -250 },
          { x: -415, z: -155 },
          { x: -445, z: -65 },
          { x: -490, z: 25 },
          { x: -575, z: 110 },
          { x: -735, z: 195 },
        ],
        false,
        2
      ),
    },
    // Enlace La Fuga -> Redoma Oeste (termina fuera del cajón de salida)
    {
      id: 'fa-enlace-lafuga',
      name: 'Entrada La Fuga / Panamericana',
      kind: 'secondary',
      width: 8.5,
      points: [
        { x: -420, z: -165 },
        { x: -386, z: -136 },
        { x: -372, z: -120 },
      ],
    },
    // Avenida Urbanismo Felipe Acosta Carlez (al sur de las terrazas ciclísticas, sin cruzar la pista)
    {
      id: 'fa-av-acosta',
      name: 'Av. Urbanismo Felipe Acosta Carlez',
      kind: 'secondary',
      width: 9.5,
      points: smoothPolyline(
        [
          { x: -372, z: -120 },
          { x: -356, z: -66 },
          { x: -265, z: -36 },
          { x: -155, z: -30 },
          { x: -15, z: -18 },
          { x: 105, z: 4 },
          { x: 175, z: 45 },
          { x: 245, z: 120 },
          { x: 335, z: 205 },
        ],
        false,
        2
      ),
    },
    // Acceso Terraza D (borde este fuera del circuito de tierra)
    {
      id: 'fa-terraza-d-road',
      name: 'Vía Terraza D · Felipe Acosta',
      kind: 'residential',
      width: 8,
      points: smoothPolyline(
        [
          { x: 105, z: 4 },
          { x: 196, z: -26 },
          { x: 258, z: -76 },
          { x: 355, z: -138 },
          { x: 465, z: -185 },
        ],
        false,
        2
      ),
    },
    // South Service Road behind Urbanismo blocks
    {
      id: 'fa-via-residencial',
      name: 'Vía Conjunto Residencial Acosta',
      kind: 'residential',
      width: 7,
      points: smoothPolyline(
        [
          { x: -372, z: -120 },
          { x: -352, z: -32 },
          { x: -235, z: -2 },
          { x: -115, z: 6 },
          { x: 10, z: 26 },
          { x: 105, z: 4 },
        ],
        false,
        2
      ),
    },
    // Redoma Comuna Felipe Acosta loop
    {
      id: 'fa-redoma-comuna',
      name: 'Redoma Comuna Felipe Acosta',
      kind: 'secondary',
      width: 7,
      points: makeCirclePoly(105, 4, 11, 16).concat([{ x: 116, z: 4 }]),
    },
    // Redoma Oeste (La Fuga) al oeste de la plaza de salida
    {
      id: 'fa-redoma-oeste',
      name: 'Redoma Mirador / La Fuga',
      kind: 'secondary',
      width: 6,
      points: makeCirclePoly(-372, -120, 11, 16).concat([{ x: -361, z: -120 }]),
    },
    // The 5-Terrace Dirt Mountain Bike Circuit (rendered as bench-cut dirt trails)
    {
      id: 'fa-circuito-terrazas',
      name: 'Circuito Terrazas Felipe Acosta',
      kind: 'dirt',
      width: 4.4,
      points: circuitLoop,
    },
  ];

  // Green hillside parks / tropical mountain forest zones
  const areas: CityArea[] = [
    {
      id: 'fa-bosque-norte',
      kind: 'park',
      polygon: [
        { x: -420, z: -440 },
        { x: 320, z: -440 },
        { x: 320, z: -210 },
        { x: -380, z: -265 },
      ],
    },
    {
      id: 'fa-bosque-sur',
      kind: 'park',
      polygon: [
        { x: -460, z: 95 },
        { x: 240, z: 125 },
        { x: 240, z: 380 },
        { x: -460, z: 380 },
      ],
    },
  ];

  // Authentic buildings mapped from satellite view & real Urbanismo photos
  const buildings: CityBuilding[] = [
    // Urbanismo Felipe Acosta Carlez (long cream/ochre multi-story blocks along southern ridge)
    makeBuilding('fa-u1', makeRotatedRect(-295, -24, 62, 16, 10), 16, '#dfd6c1'),
    makeBuilding('fa-u2', makeRotatedRect(-210, -14, 68, 16, 8), 16, '#e5ddcb'),
    // Circular Plaza / Water Reservoir Tank
    makeBuilding('fa-tanque', makeCirclePoly(-135, -8, 13, 14), 10, '#cbd5e1'),
    // Conjunto Residencial Felipe Acosta Carlez (terracotta & cream parallel apartment blocks)
    makeBuilding('fa-u3', makeRotatedRect(-62, -6, 46, 11, -12), 15, '#d17b58'),
    makeBuilding('fa-u4', makeRotatedRect(-56, 12, 46, 11, -12), 15, '#e2d7c5'),
    makeBuilding('fa-u5', makeRotatedRect(-50, 30, 46, 11, -12), 15, '#cf7654'),
    makeBuilding('fa-u6', makeRotatedRect(-44, 48, 46, 11, -12), 15, '#d8c5a8'),
    // Comuna Felipe Acosta & foreground Roundabout cream/ochre apartment blocks (image_db2657ee.png)
    makeBuilding('fa-comuna-1', makeRotatedRect(62, 18, 28, 18, 20), 13, '#d7dce0'),
    makeBuilding('fa-comuna-2', makeRotatedRect(128, 28, 34, 17, -24), 15.5, '#e2dac6'),
    makeBuilding('fa-comuna-3', makeRotatedRect(156, 8, 30, 16, -24), 15.5, '#dcd2bb'),
    // Terraza D Buildings (mint/pastel green multi-story blocks uphill east, matching real photos)
    makeBuilding('fa-td-1', makeRotatedRect(262, -124, 48, 14, -18), 16.5, '#7dc49d'),
    makeBuilding('fa-td-2', makeRotatedRect(326, -118, 52, 15, -14), 16.5, '#72ba92'),
    makeBuilding('fa-td-3', makeRotatedRect(298, -74, 46, 14, 14), 15, '#89cca7'),
    // Mirador Felipe Acosta Viewing Deck / Kiosk (al sur de la vía urbana, lejos del circuito)
    makeBuilding('fa-mirador', makeRotatedRect(-198, 18, 14, 10, 8), 5.5, '#e0a960'),
    // La Fuga roadside stop near Panamericana
    makeBuilding('fa-lafuga', makeRotatedRect(-396, -104, 16, 12, 15), 6.5, '#d97757'),
    // Los Antojos / Panamericana West roadside buildings
    makeBuilding('fa-west-1', makeRotatedRect(-425, 22, 58, 14, 12), 11, '#dfd6c7'),
  ];

  // 10 sequential checkpoints projected cleanly onto the smoothed circuit loop
  const cpSpecs = [
    { id: 1, pt: rawCircuitLoop[4], label: 'Cresta Mirador Alta' },
    { id: 2, pt: rawCircuitLoop[9], label: 'Terraza 5 · Descenso' },
    { id: 3, pt: rawCircuitLoop[13], label: 'Terraza 4 · Tramo Medio' },
    { id: 4, pt: rawCircuitLoop[17], label: 'Horquilla Este Alta' },
    { id: 5, pt: rawCircuitLoop[21], label: 'Terraza 3 · Centro' },
    { id: 6, pt: rawCircuitLoop[25], label: 'Terraza 2 · Bajada Rápida' },
    { id: 7, pt: rawCircuitLoop[29], label: 'Horquilla Este Baja' },
    { id: 8, pt: rawCircuitLoop[34], label: 'Terraza 1 · Valle Norte' },
    { id: 9, pt: rawCircuitLoop[38], label: 'Curva Norte 1140m' },
    { id: 10, pt: { x: -338.6, z: -133.5 }, label: 'Meta · Salida' },
  ];
  const checkpoints: CheckpointNode[] = cpSpecs.map((spec) => {
    const snapped = projectOntoPath(spec.pt, circuitLoop);
    return {
      id: spec.id,
      x: snapped.x,
      z: snapped.z,
      label: spec.label,
    };
  });

  // Build 2 elevated gap jumps along fast straight stretches of the dirt circuit
  const jumpZones = buildCircuitGapJumps(circuitLoop);
  const dirtRoad = roads.find((r) => r.id === 'fa-circuito-terrazas');
  if (dirtRoad) {
    dirtRoad.jumpZones = jumpZones;
  }

  // Initial spawn at Upper Ridge (top) heading East down through the 5 terraces!
  const start = circuitLoop[0];
  const next = circuitLoop[1];
  const startHeading = Math.atan2(-(next.x - start.x), -(next.z - start.z));
  const hazards = buildCircuitHazards(circuitLoop);

  return {
    id: 'preset-felipe-acosta',
    name: 'Mirador Felipe Acosta · Terrazas',
    subtitle: 'Carretera Panamericana · DEM real ALOS 30m (935–1252 m) · Circuito 3.4 km',
    lat: demJson.centerLat,
    lng: demJson.centerLon,
    source: 'preset',
    worldRadius: 510,
    elevation,
    roads,
    buildings,
    areas,
    spawn: {
      x: start.x,
      z: start.z,
      heading: startHeading,
    },
    checkpoints,
    circuitPath: circuitLoop,
    hazards,
    jumpZones,
    biome: 'mountain',
  };
}
