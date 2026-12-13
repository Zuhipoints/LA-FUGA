import type { CityArea, CityBuilding, CityRoad, CityWorldData, ElevationGrid, Point2D } from '../types/city';
import { buildFelipeAcostaWorld } from './felipeAcostaWorld';
import { generateRouteCheckpoints } from './terrainMath';

function makeGridFromFn(
  halfSize: number,
  size: number,
  minReal: number,
  fn: (x: number, z: number) => number
): ElevationGrid {
  const heights = new Float32Array(size * size);
  let minH = Infinity;
  let maxH = -Infinity;

  for (let iz = 0; iz < size; iz++) {
    for (let ix = 0; ix < size; ix++) {
      const x = -halfSize + (ix / (size - 1)) * (halfSize * 2);
      const z = -halfSize + (iz / (size - 1)) * (halfSize * 2);
      const h = fn(x, z);
      heights[iz * size + ix] = h;
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
  }

  for (let i = 0; i < heights.length; i++) {
    heights[i] -= minH;
  }

  return {
    halfSize,
    size,
    heights,
    minRealElevation: Math.round(minReal),
    maxRealElevation: Math.round(minReal + (maxH - minH)),
  };
}

function makeRectPoly(cx: number, cz: number, w: number, d: number, rot = 0): Point2D[] {
  const hw = w / 2;
  const hd = d / 2;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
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

function makeChamferedBlock(cx: number, cz: number, w: number, d: number, chamfer = 8): Point2D[] {
  const hw = w / 2;
  const hd = d / 2;
  const c = Math.min(chamfer, hw * 0.4, hd * 0.4);
  return [
    { x: cx - hw + c, z: cz - hd },
    { x: cx + hw - c, z: cz - hd },
    { x: cx + hw, z: cz - hd + c },
    { x: cx + hw, z: cz + hd - c },
    { x: cx + hw - c, z: cz + hd },
    { x: cx - hw + c, z: cz + hd },
    { x: cx - hw, z: cz + hd - c },
    { x: cx - hw, z: cz - hd + c },
  ];
}

function createBuilding(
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

function buildSanFrancisco(): CityWorldData {
  const halfSize = 550;
  // Real topography inspired by Telegraph Hill (North-West peak ~84m), Russian Hill & Embarcadero flat waterfront (East +X)
  const elevation = makeGridFromFn(halfSize, 15, 3, (x, z) => {
    const bayFlatten = x > 220 ? 0 : Math.min(1, (220 - x) / 140);
    const telegraphHill = 52 * Math.exp(-((x + 120) ** 2 + (z + 110) ** 2) / (155 ** 2));
    const russianHill = 46 * Math.exp(-((x + 280) ** 2 + (z - 160) ** 2) / (180 ** 2));
    const nobHill = 38 * Math.exp(-((x + 90) ** 2 + (z - 250) ** 2) / (170 ** 2));
    const rolling = 3.5 * Math.sin(x * 0.012) * Math.cos(z * 0.012);
    return Math.max(0.5, bayFlatten * (telegraphHill + russianHill + nobHill + rolling + 2));
  });

  const roads: CityRoad[] = [];
  const buildings: CityBuilding[] = [];
  const areas: CityArea[] = [];

  // Embarcadero waterfront promenade
  roads.push({
    id: 'sf-embarcadero',
    name: 'The Embarcadero',
    kind: 'cycleway',
    width: 11,
    points: [
      { x: 240, z: -420 },
      { x: 240, z: -180 },
      { x: 235, z: 40 },
      { x: 250, z: 260 },
      { x: 280, z: 420 },
    ],
  });

  // Grid avenues (North-South & East-West)
  const xs = [-320, -200, -80, 40, 160];
  const nsNames = ['Powell St', 'Mason St', 'Grant Ave', 'Kearny St', 'Battery St'];
  xs.forEach((x, idx) => {
    roads.push({
      id: `sf-ns-${idx}`,
      name: nsNames[idx],
      kind: idx === 2 ? 'primary' : 'secondary',
      width: idx === 2 ? 10 : 8,
      points: [
        { x, z: -400 },
        { x, z: -200 },
        { x, z: 0 },
        { x: x, z: 200 },
        { x, z: 400 },
      ],
    });
  });

  const zs = [-320, -200, -80, 40, 160, 280];
  const ewNames = ['Lombard St', 'Filbert St', 'Broadway', 'Pacific Ave', 'Sacramento St', 'Market St'];
  zs.forEach((z, idx) => {
    roads.push({
      id: `sf-ew-${idx}`,
      name: ewNames[idx],
      kind: idx === 2 || idx === 5 ? 'primary' : 'residential',
      width: idx === 5 ? 12 : 8.5,
      points: [
        { x: -400, z },
        { x: -200, z },
        { x: 0, z },
        { x: 160, z },
        { x: 240, z },
      ],
    });
  });

  // Bay water on the East
  areas.push({
    id: 'sf-bay',
    kind: 'water',
    polygon: makeRectPoly(420, 0, 260, 1000),
  });

  // Pioneer Park around Telegraph Hill
  areas.push({
    id: 'sf-pioneer-park',
    kind: 'park',
    polygon: makeRectPoly(-140, -140, 95, 95),
  });

  const palette = ['#d8cfc2', '#b9c4cc', '#e5ddd0', '#9fb0bd', '#c7b8a5'];
  let bIdx = 0;
  for (let xi = 0; xi < xs.length - 1; xi++) {
    for (let zi = 0; zi < zs.length - 1; zi++) {
      const cx = (xs[xi] + xs[xi + 1]) / 2;
      const cz = (zs[zi] + zs[zi + 1]) / 2;
      if (Math.hypot(cx + 140, cz + 140) < 70) continue; // Pioneer park

      // 2 buildings per block
      const tall = cx > 20 && cz > 80 ? 34 + ((xi + zi) % 3) * 16 : 12 + ((xi * 3 + zi) % 4) * 5;
      buildings.push(
        createBuilding(
          `sf-b-${bIdx++}`,
          makeRectPoly(cx - 24, cz - 18, 42, 46),
          tall,
          palette[(xi + zi) % palette.length]
        ),
        createBuilding(
          `sf-b-${bIdx++}`,
          makeRectPoly(cx + 24, cz + 16, 40, 48),
          tall * 0.78,
          palette[(xi + zi + 2) % palette.length]
        )
      );
    }
  }

  // Coit Tower silhouette on Telegraph Hill
  buildings.push(createBuilding('sf-coit', makeRectPoly(-140, -140, 16, 16), 54, '#efe9de'));

  const spawn = { x: 240, z: 120, heading: 0 };
  return {
    id: 'preset-sf',
    name: 'San Francisco, EE. UU.',
    subtitle: 'Telegraph Hill y The Embarcadero · Desnivel real hasta 18%',
    lat: 37.8024,
    lng: -122.4058,
    source: 'preset',
    worldRadius: 500,
    elevation,
    roads,
    buildings,
    areas,
    spawn,
    checkpoints: generateRouteCheckpoints(roads, spawn.x, spawn.z, 460),
    biome: 'coastal',
  };
}

function buildMedellin(): CityWorldData {
  const halfSize = 550;
  // Aburrá Valley: River flat corridor along x = -140, steep Andean slopes rising East (+X) & Cerro Nutibara (-X, -Z)
  const elevation = makeGridFromFn(halfSize, 15, 1480, (x, z) => {
    const eastSlope = Math.max(0, (x + 80) * 0.14);
    const nutibara = 58 * Math.exp(-((x + 260) ** 2 + (z + 80) ** 2) / (150 ** 2));
    const elPobladoHill = 22 * Math.exp(-((x - 210) ** 2 + (z - 120) ** 2) / (210 ** 2));
    const valleyDip = 4 * Math.sin(z * 0.01);
    return Math.max(1, eastSlope + nutibara + elPobladoHill + valleyDip);
  });

  const roads: CityRoad[] = [
    {
      id: 'med-av-poblado',
      name: 'Avenida El Poblado',
      kind: 'primary',
      width: 11,
      points: [
        { x: 40, z: -420 },
        { x: 25, z: -200 },
        { x: 10, z: 0 },
        { x: -10, z: 220 },
        { x: -20, z: 420 },
      ],
    },
    {
      id: 'med-las-vegas',
      name: 'Ciclorruta Las Vegas',
      kind: 'cycleway',
      width: 9,
      points: [
        { x: -95, z: -420 },
        { x: -90, z: -180 },
        { x: -85, z: 40 },
        { x: -95, z: 260 },
        { x: -100, z: 420 },
      ],
    },
    {
      id: 'med-calle-10',
      name: 'Calle 10',
      kind: 'primary',
      width: 10,
      points: [
        { x: -340, z: -40 },
        { x: -140, z: -30 },
        { x: 20, z: -20 },
        { x: 200, z: -10 },
        { x: 380, z: 10 },
      ],
    },
    {
      id: 'med-transversal-sup',
      name: 'Transversal Superior',
      kind: 'secondary',
      width: 9,
      points: [
        { x: 240, z: -380 },
        { x: 220, z: -140 },
        { x: 250, z: 80 },
        { x: 280, z: 320 },
      ],
    },
    {
      id: 'med-calle-7',
      name: 'Calle 7',
      kind: 'residential',
      width: 8,
      points: [
        { x: -140, z: 160 },
        { x: 10, z: 160 },
        { x: 160, z: 170 },
        { x: 340, z: 190 },
      ],
    },
    {
      id: 'med-prov-loop',
      name: 'Circuito Provenza',
      kind: 'secondary',
      width: 8,
      points: [
        { x: 20, z: -210 },
        { x: 160, z: -210 },
        { x: 230, z: -120 },
        { x: 150, z: -20 },
      ],
    },
  ];

  const areas: CityArea[] = [
    {
      id: 'med-river',
      kind: 'water',
      polygon: makeRectPoly(-155, 0, 34, 960),
    },
    {
      id: 'med-park-poblado',
      kind: 'park',
      polygon: makeRectPoly(95, -110, 75, 75),
    },
    {
      id: 'med-nutibara-park',
      kind: 'park',
      polygon: makeRectPoly(-260, -80, 150, 150),
    },
  ];

  const palette = ['#c96d54', '#d8b49c', '#e6dfd3', '#a85a46', '#cfd6dc'];
  const buildings: CityBuilding[] = [];
  const spots: Array<[number, number, number, number, number]> = [
    [100, -280, 44, 48, 22],
    [165, -280, 40, 44, 28],
    [-40, -130, 38, 52, 16],
    [165, -110, 46, 46, 32],
    [95, 70, 52, 42, 24],
    [175, 75, 48, 48, 38],
    [95, 250, 46, 52, 26],
    [185, 260, 42, 44, 34],
    [-45, 75, 36, 44, 14],
    [-45, 255, 38, 46, 18],
    [320, -100, 40, 46, 20],
    [330, 95, 42, 42, 24],
  ];
  spots.forEach(([x, z, w, d, h], i) => {
    buildings.push(createBuilding(`med-b-${i}`, makeRectPoly(x, z, w, d), h, palette[i % palette.length]));
  });

  const spawn = { x: -85, z: 110, heading: 0 };
  return {
    id: 'preset-medellin',
    name: 'Medellín, Colombia',
    subtitle: 'El Poblado y Valle de Aburrá · Subidas andinas y ciclorruta',
    lat: 6.2088,
    lng: -75.5697,
    source: 'preset',
    worldRadius: 500,
    elevation,
    roads,
    buildings,
    areas,
    spawn,
    checkpoints: generateRouteCheckpoints(roads, spawn.x, spawn.z, 460),
    biome: 'mountain',
  };
}

function buildBarcelona(): CityWorldData {
  const halfSize = 550;
  // Flat Eixample grid rising steeply toward Montjuïc mountain in South-West
  const elevation = makeGridFromFn(halfSize, 15, 12, (x, z) => {
    const montjuic = 68 * Math.exp(-((x + 260) ** 2 + (z - 250) ** 2) / (210 ** 2));
    const gentleNorth = Math.max(0, (-z - 60) * 0.04);
    return Math.max(0.5, montjuic + gentleNorth);
  });

  const roads: CityRoad[] = [];
  const buildings: CityBuilding[] = [];
  const areas: CityArea[] = [
    {
      id: 'bcn-montjuic-park',
      kind: 'park',
      polygon: makeRectPoly(-270, 260, 210, 200),
    },
    {
      id: 'bcn-joan-miro',
      kind: 'park',
      polygon: makeRectPoly(120, -120, 80, 80),
    },
  ];

  const coords = [-240, -120, 0, 120, 240];
  coords.forEach((c, i) => {
    roads.push({
      id: `bcn-h-${i}`,
      name: i === 2 ? 'Gran Via de les Corts' : `Carrer d'Aragó ${i + 1}`,
      kind: i === 2 ? 'primary' : 'residential',
      width: i === 2 ? 12 : 8.5,
      points: [
        { x: -380, z: c },
        { x: 0, z: c },
        { x: 380, z: c },
      ],
    });
    roads.push({
      id: `bcn-v-${i}`,
      name: i === 2 ? 'Passeig de Gràcia' : `Carrer de Balmes ${i + 1}`,
      kind: i === 2 ? 'cycleway' : 'secondary',
      width: i === 2 ? 11 : 8.5,
      points: [
        { x: c, z: -380 },
        { x: c, z: 0 },
        { x: c, z: 380 },
      ],
    });
  });

  // Diagonal Av. Paral·lel / Montjuïc climb
  roads.push({
    id: 'bcn-montjuic-climb',
    name: 'Pujada de Montjuïc',
    kind: 'cycleway',
    width: 8,
    points: [
      { x: -120, z: 120 },
      { x: -200, z: 190 },
      { x: -280, z: 270 },
      { x: -340, z: 330 },
    ],
  });

  const palette = ['#e4d4be', '#d9c2a3', '#cbbba6', '#ded6c9', '#d2a88c'];
  let bi = 0;
  for (let xi = 0; xi < coords.length - 1; xi++) {
    for (let zi = 0; zi < coords.length - 1; zi++) {
      const cx = (coords[xi] + coords[xi + 1]) / 2;
      const cz = (coords[zi] + coords[zi + 1]) / 2;
      if (cx < -100 && cz > 100) continue; // Montjuïc
      if (Math.hypot(cx - 120, cz + 120) < 60) continue;
      // Iconic octagonal Eixample manzana
      buildings.push(
        createBuilding(
          `bcn-b-${bi++}`,
          makeChamferedBlock(cx, cz, 82, 82, 14),
          20 + ((xi + zi) % 3) * 4,
          palette[(xi + zi) % palette.length]
        )
      );
    }
  }

  const spawn = { x: 0, z: 120, heading: 0 };
  return {
    id: 'preset-barcelona',
    name: 'Barcelona, España',
    subtitle: 'Eixample y Montjuïc · Manzanas ochavadas y puerto de montaña',
    lat: 41.375,
    lng: 2.159,
    source: 'preset',
    worldRadius: 500,
    elevation,
    roads,
    buildings,
    areas,
    spawn,
    checkpoints: generateRouteCheckpoints(roads, spawn.x, spawn.z, 460),
    biome: 'urban',
  };
}

function buildMadrid(): CityWorldData {
  const halfSize = 550;
  const elevation = makeGridFromFn(halfSize, 15, 650, (x, z) => {
    const retiroPlateau = x > 60 ? 16 : 0;
    const westDrop = x < -140 ? (x + 140) * 0.08 : 0;
    const hill = 18 * Math.exp(-((x - 10) ** 2 + (z + 220) ** 2) / (190 ** 2));
    return Math.max(0.5, 22 + retiroPlateau + westDrop + hill);
  });

  const roads: CityRoad[] = [
    {
      id: 'mad-gran-via',
      name: 'Gran Vía',
      kind: 'primary',
      width: 12,
      points: [
        { x: -380, z: -120 },
        { x: -160, z: -90 },
        { x: 0, z: -60 },
        { x: 180, z: -40 },
      ],
    },
    {
      id: 'mad-castellana',
      name: 'Paseo del Prado',
      kind: 'cycleway',
      width: 11,
      points: [
        { x: 40, z: -400 },
        { x: 40, z: -140 },
        { x: 40, z: 80 },
        { x: 40, z: 380 },
      ],
    },
    {
      id: 'mad-alcala',
      name: 'Calle de Alcalá',
      kind: 'primary',
      width: 11,
      points: [
        { x: -240, z: 40 },
        { x: 40, z: 40 },
        { x: 260, z: 30 },
        { x: 420, z: 20 },
      ],
    },
    {
      id: 'mad-retiro-loop',
      name: 'Paseo de Coches (Retiro)',
      kind: 'cycleway',
      width: 8,
      points: [
        { x: 110, z: -140 },
        { x: 310, z: -140 },
        { x: 310, z: 220 },
        { x: 110, z: 220 },
        { x: 110, z: -140 },
      ],
    },
    {
      id: 'mad-mayor',
      name: 'Calle Mayor',
      kind: 'secondary',
      width: 9,
      points: [
        { x: -360, z: 160 },
        { x: -160, z: 140 },
        { x: 40, z: 120 },
      ],
    },
  ];

  const areas: CityArea[] = [
    {
      id: 'mad-retiro-park',
      kind: 'park',
      polygon: makeRectPoly(220, 40, 260, 420),
    },
    {
      id: 'mad-estanque',
      kind: 'water',
      polygon: makeRectPoly(220, 40, 75, 110),
    },
  ];

  const palette = ['#e8d8c3', '#d4b499', '#c9a68b', '#e3dfd7', '#b8957c'];
  const buildings: CityBuilding[] = [];
  const blocks: Array<[number, number, number, number, number]> = [
    [-260, -210, 82, 74, 24],
    [-120, -200, 86, 70, 26],
    [-260, -10, 78, 72, 22],
    [-110, -10, 84, 68, 28],
    [-250, 250, 80, 74, 20],
    [-110, 240, 82, 70, 24],
    [-20, -240, 62, 68, 30],
    [-20, 220, 58, 66, 25],
    [130, -290, 78, 68, 22],
    [260, -290, 76, 68, 20],
  ];
  blocks.forEach(([x, z, w, d, h], i) => {
    buildings.push(createBuilding(`mad-b-${i}`, makeRectPoly(x, z, w, d), h, palette[i % palette.length]));
  });

  const spawn = { x: 40, z: 120, heading: 0 };
  return {
    id: 'preset-madrid',
    name: 'Madrid, España',
    subtitle: 'Gran Vía y Parque del Retiro · Bulevares reales y estanque',
    lat: 40.4168,
    lng: -3.6938,
    source: 'preset',
    worldRadius: 500,
    elevation,
    roads,
    buildings,
    areas,
    spawn,
    checkpoints: generateRouteCheckpoints(roads, spawn.x, spawn.z, 460),
    biome: 'historic',
  };
}

function buildBogota(): CityWorldData {
  const halfSize = 550;
  // La Candelaria slopes steadily upward East (+X) into the Cerros Orientales (Monserrate foothill)
  const elevation = makeGridFromFn(halfSize, 15, 2610, (x, z) => {
    const cerros = Math.max(0, (x + 120) * 0.16);
    const monserrateSpur = 48 * Math.exp(-((x - 320) ** 2 + (z + 60) ** 2) / (190 ** 2));
    return Math.max(1, cerros + monserrateSpur + 2 * Math.sin(z * 0.015));
  });

  const roads: CityRoad[] = [
    {
      id: 'bog-septima',
      name: 'Ciclovía Carrera 7ª',
      kind: 'cycleway',
      width: 11,
      points: [
        { x: -120, z: -400 },
        { x: -120, z: -150 },
        { x: -120, z: 100 },
        { x: -120, z: 380 },
      ],
    },
    {
      id: 'bog-circunvalar',
      name: 'Av. Circunvalar',
      kind: 'primary',
      width: 10,
      points: [
        { x: 220, z: -380 },
        { x: 210, z: -120 },
        { x: 230, z: 140 },
        { x: 250, z: 380 },
      ],
    },
    {
      id: 'bog-jimenez',
      name: 'Eje Ambiental Av. Jiménez',
      kind: 'cycleway',
      width: 10,
      points: [
        { x: -340, z: -80 },
        { x: -120, z: -80 },
        { x: 80, z: -70 },
        { x: 260, z: -50 },
      ],
    },
    {
      id: 'bog-calle-11',
      name: 'Calle 11 (La Candelaria)',
      kind: 'secondary',
      width: 8,
      points: [
        { x: -240, z: 60 },
        { x: -120, z: 60 },
        { x: 60, z: 65 },
        { x: 220, z: 75 },
      ],
    },
    {
      id: 'bog-calle-19',
      name: 'Calle 19',
      kind: 'primary',
      width: 9,
      points: [
        { x: -340, z: -220 },
        { x: -120, z: -220 },
        { x: 80, z: -210 },
        { x: 220, z: -200 },
      ],
    },
    {
      id: 'bog-cra-3',
      name: 'Carrera 3ª',
      kind: 'residential',
      width: 7.5,
      points: [
        { x: 40, z: -340 },
        { x: 40, z: -80 },
        { x: 40, z: 180 },
        { x: 40, z: 340 },
      ],
    },
  ];

  const areas: CityArea[] = [
    {
      id: 'bog-periodistas',
      kind: 'park',
      polygon: makeRectPoly(120, -140, 80, 70),
    },
    {
      id: 'bog-cerros-green',
      kind: 'park',
      polygon: makeRectPoly(370, 0, 200, 860),
    },
  ];

  const palette = ['#d66b4e', '#e8d7c3', '#c85a3d', '#d8c5b4', '#a8b5c0'];
  const buildings: CityBuilding[] = [];
  const blocks: Array<[number, number, number, number, number]> = [
    [-230, -150, 72, 68, 28],
    [-40, -150, 68, 66, 24],
    [-230, -10, 74, 62, 14],
    [-40, -10, 68, 60, 12],
    [130, -10, 62, 58, 12],
    [-230, 150, 72, 68, 18],
    [-40, 150, 68, 64, 14],
    [130, 150, 64, 60, 16],
    [-40, -290, 66, 62, 34],
    [130, -280, 62, 60, 26],
  ];
  blocks.forEach(([x, z, w, d, h], i) => {
    buildings.push(createBuilding(`bog-b-${i}`, makeRectPoly(x, z, w, d), h, palette[i % palette.length]));
  });

  const spawn = { x: -120, z: 120, heading: 0 };
  return {
    id: 'preset-bogota',
    name: 'Bogotá, Colombia',
    subtitle: 'La Candelaria y Pie de Monserrate · 2.610 m s.n.m. con ciclovía',
    lat: 4.5981,
    lng: -74.0758,
    source: 'preset',
    worldRadius: 500,
    elevation,
    roads,
    buildings,
    areas,
    spawn,
    checkpoints: generateRouteCheckpoints(roads, spawn.x, spawn.z, 460),
    biome: 'mountain',
  };
}

export const PRESET_CITIES: CityWorldData[] = [
  buildFelipeAcostaWorld(),
  buildSanFrancisco(),
  buildMedellin(),
  buildBarcelona(),
  buildMadrid(),
  buildBogota(),
];
