import demJson from './felipeAcostaDem.json';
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

export function buildFelipeAcostaWorld(): CityWorldData {
  const elevation = decodeDemElevation();

  // Exact 3.3+ km 5-Terrace Cycling Circuit (matching GPX Studio trace + satellite hillside terraces)
  const circuitLoop: Point2D[] = [
    { x: -335, z: -120 }, // 0: Start / Meta Redoma La Fuga
    { x: -348, z: -168 },
    { x: -362, z: -218 },
    { x: -355, z: -248 }, // North-West spur peak
    { x: -330, z: -250 },
    { x: -308, z: -218 },
    { x: -282, z: -182 }, // Drop onto Terrace 1 (Lower-North)
    { x: -175, z: -168 },
    { x: -55, z: -158 },
    { x: 65, z: -136 },
    { x: 155, z: -162 },
    { x: 218, z: -182 }, // East turnaround 1
    { x: 230, z: -168 },
    { x: 180, z: -138 }, // Return West on Terrace 2
    { x: 95, z: -118 },
    { x: -12, z: -136 },
    { x: -145, z: -146 },
    { x: -275, z: -150 },
    { x: -315, z: -138 }, // West switchback 2
    { x: -275, z: -124 }, // Head East on Terrace 3
    { x: -145, z: -116 },
    { x: 0, z: -108 },
    { x: 95, z: -86 },
    { x: 175, z: -118 },
    { x: 192, z: -135 }, // East turnaround 2
    { x: 145, z: -92 }, // Return West on Terrace 4
    { x: 70, z: -64 },
    { x: -20, z: -82 },
    { x: -150, z: -92 },
    { x: -275, z: -102 },
    { x: -315, z: -96 }, // West switchback 3
    { x: -250, z: -76 }, // Head East on Terrace 5 (Mirador bench)
    { x: -125, z: -70 },
    { x: 0, z: -56 },
    { x: 92, z: -28 },
    { x: 158, z: -68 },
    { x: 168, z: -82 }, // East turnaround 3 (Comuna / Terraza D approach)
    { x: 105, z: -22 }, // Return along Upper Mirador / Urbanismo Ridge
    { x: 25, z: -36 },
    { x: -105, z: -52 },
    { x: -235, z: -66 },
    { x: -322, z: -110 },
    { x: -335, z: -120 }, // Finish at Redoma La Fuga
  ];

  const roads: CityRoad[] = [
    // Carretera Panamericana (L-1) sweeping horseshoe highway on the West
    {
      id: 'fa-panamericana',
      name: 'Carretera Panamericana (L-1)',
      kind: 'primary',
      width: 13,
      points: [
        { x: -560, z: -470 },
        { x: -490, z: -360 },
        { x: -425, z: -250 },
        { x: -415, z: -155 },
        { x: -445, z: -65 },
        { x: -490, z: 25 },
        { x: -575, z: 110 },
        { x: -735, z: 195 },
      ],
    },
    // Enlace La Fuga -> Redoma Oeste
    {
      id: 'fa-enlace-lafuga',
      name: 'Entrada La Fuga / Panamericana',
      kind: 'secondary',
      width: 9,
      points: [
        { x: -420, z: -175 },
        { x: -370, z: -145 },
        { x: -335, z: -120 },
      ],
    },
    // Avenida Urbanismo Felipe Acosta Carlez (paved ridge boulevard)
    {
      id: 'fa-av-acosta',
      name: 'Av. Urbanismo Felipe Acosta Carlez',
      kind: 'secondary',
      width: 9.5,
      points: [
        { x: -335, z: -120 },
        { x: -285, z: -72 },
        { x: -155, z: -60 },
        { x: -15, z: -35 },
        { x: 105, z: -15 },
        { x: 175, z: 45 },
        { x: 245, z: 120 },
        { x: 335, z: 205 },
      ],
    },
    // Acceso Terraza D (East spur)
    {
      id: 'fa-terraza-d-road',
      name: 'Vía Terraza D · Felipe Acosta',
      kind: 'residential',
      width: 8,
      points: [
        { x: 105, z: -15 },
        { x: 175, z: -65 },
        { x: 255, z: -128 },
        { x: 345, z: -155 },
        { x: 465, z: -185 },
      ],
    },
    // South Service Road behind Urbanismo blocks
    {
      id: 'fa-via-residencial',
      name: 'Vía Conjunto Residencial Acosta',
      kind: 'residential',
      width: 7,
      points: [
        { x: -335, z: -120 },
        { x: -345, z: -45 },
        { x: -235, z: -15 },
        { x: -115, z: -5 },
        { x: 10, z: 20 },
        { x: 105, z: -15 },
      ],
    },
    // Redoma Comuna Felipe Acosta loop
    {
      id: 'fa-redoma-comuna',
      name: 'Redoma Comuna Felipe Acosta',
      kind: 'secondary',
      width: 7,
      points: makeCirclePoly(105, -15, 18, 12).concat([{ x: 123, z: -15 }]),
    },
    // Redoma Oeste (La Fuga) loop
    {
      id: 'fa-redoma-oeste',
      name: 'Redoma Mirador / La Fuga',
      kind: 'secondary',
      width: 7,
      points: makeCirclePoly(-335, -120, 16, 12).concat([{ x: -319, z: -120 }]),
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

  // Authentic buildings mapped from satellite view (image_183becbe.png & image_fb15df45.png)
  const buildings: CityBuilding[] = [
    // Urbanismo Felipe Acosta Carlez (long multi-story blocks along southern ridge)
    makeBuilding('fa-u1', makeRotatedRect(-295, -24, 62, 16, 10), 16, '#d9cfc2'),
    makeBuilding('fa-u2', makeRotatedRect(-210, -14, 68, 16, 8), 16, '#e2d9cd'),
    // Circular Plaza / Water Reservoir Tank
    makeBuilding('fa-tanque', makeCirclePoly(-135, -8, 13, 14), 10, '#cbd5e1'),
    // East Urbanismo parallel residential blocks
    makeBuilding('fa-u3', makeRotatedRect(-62, -22, 46, 11, -12), 15, '#d4b89e'),
    makeBuilding('fa-u4', makeRotatedRect(-56, -4, 46, 11, -12), 15, '#e0d6c8'),
    makeBuilding('fa-u5', makeRotatedRect(-50, 14, 46, 11, -12), 15, '#d4b89e'),
    makeBuilding('fa-u6', makeRotatedRect(-44, 32, 46, 11, -12), 15, '#cbbba8'),
    // Comuna Felipe Acosta & Conjunto Residencial around East Roundabout
    makeBuilding('fa-comuna-1', makeRotatedRect(62, 18, 28, 18, 20), 12, '#cfd6dc'),
    makeBuilding('fa-comuna-2', makeRotatedRect(118, 35, 32, 16, -28), 14, '#dcd3c7'),
    // Terraza D Buildings (East Spur)
    makeBuilding('fa-td-1', makeRotatedRect(255, -108, 48, 14, -18), 15, '#b8c4bc'),
    makeBuilding('fa-td-2', makeRotatedRect(318, -118, 52, 15, -14), 15, '#c7d0c4'),
    makeBuilding('fa-td-3', makeRotatedRect(295, -84, 46, 14, 14), 14, '#d6cfc2'),
    // Mirador Felipe Acosta Viewing Deck / Kiosk
    makeBuilding('fa-mirador', makeRotatedRect(-175, -52, 14, 10, 8), 5.5, '#e8b878'),
    // La Fuga roadside stop near Panamericana
    makeBuilding('fa-lafuga', makeRotatedRect(-390, -135, 16, 12, 15), 6.5, '#d97757'),
    // Los Antojos / Panamericana West roadside buildings
    makeBuilding('fa-west-1', makeRotatedRect(-425, 22, 58, 14, 12), 10, '#d8cfc4'),
  ];

  // 10 sequential checkpoints along all 5 terraces + hairpins + Mirador
  const cpIndices = [3, 8, 12, 16, 20, 24, 28, 32, 36, 40];
  const cpLabels = [
    'Curva Norte 1150m',
    'Terraza 1 · Bajada',
    'Horquilla Este 1',
    'Terraza 2 · Tramo Oeste',
    'Terraza 3 · Centro',
    'Horquilla Este 2',
    'Terraza 4 · Subida',
    'Terraza 5 · Mirador',
    'Redoma Comuna Acosta',
    'Recta Mirador · Meta',
  ];

  const checkpoints: CheckpointNode[] = cpIndices.map((idx, i) => ({
    id: i + 1,
    x: circuitLoop[idx].x,
    z: circuitLoop[idx].z,
    label: cpLabels[i],
  }));

  // Initial spawn at La Fuga / Redoma Oeste facing north into the circuit start!
  const start = circuitLoop[0];
  const next = circuitLoop[1];
  const startHeading = Math.atan2(-(next.x - start.x), -(next.z - start.z));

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
    biome: 'mountain',
  };
}
