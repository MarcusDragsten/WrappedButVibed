import type { AudioTwinEntry } from '../types/models';

export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = 480;
export const MAP_LAT_MIN = -60;
export const MAP_LAT_MAX = 85;

export interface GeoCoord {
  lat: number;
  lon: number;
}

export interface AudioTwinPin {
  id: string;
  label: string;
  lat: number;
  lon: number;
  x: number;
  y: number;
  entries: AudioTwinEntry[];
}

export function projectLatLon(lat: number, lon: number): { x: number; y: number } {
  const clampedLat = Math.max(MAP_LAT_MIN, Math.min(MAP_LAT_MAX, lat));
  const clampedLon = Math.max(-180, Math.min(180, lon));
  const x = ((clampedLon + 180) / 360) * MAP_WIDTH;
  const y = ((MAP_LAT_MAX - clampedLat) / (MAP_LAT_MAX - MAP_LAT_MIN)) * MAP_HEIGHT;
  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
  };
}

// Simplified landmass polygons in [lon, lat] degrees so pins and continents share the exact same projection.
const LANDMASS_POLYGONS: [number, number][][] = [
  // North America
  [
    [-168, 66], [-162, 70], [-141, 70], [-125, 70], [-110, 70], [-95, 72],
    [-82, 70], [-78, 63], [-64, 60], [-55, 52], [-60, 46], [-67, 45],
    [-70, 42], [-75, 39], [-76, 35], [-81, 31], [-80, 25], [-82, 25],
    [-84, 30], [-90, 29], [-97, 26], [-96, 19], [-90, 21], [-87, 21],
    [-88, 16], [-83, 15], [-83, 10], [-78, 8], [-80, 7], [-85, 10],
    [-92, 15], [-105, 19], [-110, 24], [-114, 31], [-117, 32], [-122, 37],
    [-124, 42], [-124, 48], [-130, 54], [-138, 59], [-150, 61], [-161, 56],
    [-166, 60],
  ],
  // Greenland
  [
    [-52, 60], [-44, 60], [-36, 66], [-22, 71], [-18, 78], [-28, 82],
    [-46, 82], [-60, 80], [-68, 76], [-56, 70], [-53, 64],
  ],
  // Iceland
  [
    [-24, 64], [-22, 66], [-15, 66], [-13, 65], [-16, 63.5], [-22, 63.5],
  ],
  // Cuba / Caribbean hint
  [
    [-84, 22], [-79, 23], [-74, 20], [-77, 19.5], [-82, 21],
  ],
  // South America
  [
    [-78, 9], [-72, 12], [-62, 10], [-52, 5], [-49, 0], [-40, -3],
    [-35, -6], [-35, -10], [-39, -15], [-41, -22], [-48, -26], [-53, -33],
    [-58, -38], [-64, -42], [-66, -47], [-68, -54], [-72, -55], [-75, -50],
    [-73, -40], [-71, -30], [-70, -18], [-77, -12], [-81, -5], [-79, 2],
  ],
  // UK & Ireland
  [
    [-6, 50], [-2, 50.5], [1.5, 52.5], [0, 54], [-2, 56], [-3, 58.5],
    [-6, 58], [-5.5, 55], [-5, 53], [-5.5, 51.5],
  ],
  [
    [-10, 51.5], [-7, 52], [-6, 54.5], [-8.5, 55], [-10, 53.5],
  ],
  // Continental Europe & Scandinavia
  [
    [-9.5, 37], [-9, 43], [-2, 43.5], [-4.5, 48], [2, 51], [6, 53.5],
    [8.5, 54.5], [8, 57], [10.5, 57.5], [11.5, 55], [14, 54], [19, 54.5],
    [21, 56], [24, 59.5], [28, 60], [22, 61], [21, 64], [25, 65.5],
    [29, 70], [25, 71], [19, 70], [14, 67], [10, 64], [5, 61.5],
    [5.5, 58.5], [10.5, 59.5], [12, 57], [13, 55.5], [16, 56], [19, 59.5],
    [18, 63], [21, 65.5], [26, 65.5], [30, 69.5], [40, 67], [44, 66],
    [60, 69], [60, 52], [47, 46], [38, 45], [30, 46], [28, 41],
    [24, 40], [23, 37], [20, 39], [16, 43], [13.5, 45.5], [12.5, 44],
    [16, 40.5], [18, 40], [15.5, 38], [13, 41], [9, 44.5], [5, 43],
    [3, 42.5], [0, 39], [-5.5, 36],
  ],
  // Africa
  [
    [-17, 15], [-13, 28], [-6, 36], [3, 37], [11, 37], [12, 33],
    [20, 32], [25, 31.5], [32, 31.5], [35, 25], [39, 18], [43, 12],
    [51, 11.5], [49, 6], [42, 0], [40, -6], [40, -14], [35, -20],
    [33, -26], [28, -33], [20, -35], [18, -33], [14, -22], [12, -14],
    [12, -6], [9, 0], [9, 4], [2, 6], [-5, 5], [-12, 7], [-16, 11],
  ],
  // Madagascar
  [
    [44, -25], [47, -25], [50, -15], [49, -12], [46, -16], [44, -21],
  ],
  // Asia (Middle East, Siberia, India, China, SE Asia)
  [
    [27, 41], [36, 42], [41, 41], [48, 40], [52, 46], [60, 52],
    [60, 69], [72, 72], [90, 74], [105, 77], [125, 73], [145, 72],
    [170, 68], [178, 65], [164, 59], [160, 52], [155, 57], [142, 54],
    [135, 44], [130, 42], [129, 35], [126, 35], [126, 38], [122, 40],
    [120, 35], [122, 31], [120, 24], [114, 22], [108, 21], [109, 14],
    [105, 9], [100, 13], [103, 2], [100, 5], [98, 15], [92, 22],
    [88, 22], [80, 13], [77, 8], [73, 19], [68, 23], [62, 25],
    [56, 26], [50, 29], [59, 22], [54, 17], [44, 13], [38, 21],
    [35, 29], [36, 36], [28, 37],
  ],
  // Japan
  [
    [130, 31.5], [133, 33.5], [137, 35], [140.5, 36], [141.5, 41],
    [145, 43.5], [142, 45], [140, 42], [139, 38], [135, 35.5], [130.5, 33.5],
  ],
  // Indonesia / Sumatra / Java / Borneo
  [
    [95, 5], [99, 2], [105, -5], [104, -6], [98, 0],
  ],
  [
    [106, -6.5], [114, -8], [114, -7], [106, -6],
  ],
  [
    [109, 1], [115, 5], [118, 5], [117, -3], [111, -3],
  ],
  // Philippines
  [
    [120, 18], [122.5, 17], [124, 13], [126, 8], [123, 7], [120, 14],
  ],
  // Australia
  [
    [114, -22], [122, -18], [130, -12], [136, -12], [142, -11], [146, -18],
    [153, -27], [150, -37], [145, -39], [138, -36], [131, -32], [122, -34],
    [115, -34], [113, -27],
  ],
  // Tasmania
  [
    [145, -41], [148, -41.5], [147, -43.5], [145.5, -43],
  ],
  // New Zealand
  [
    [173, -35], [178, -38], [175, -41.5], [171, -42], [167, -46],
    [170, -46], [173, -43], [174, -39],
  ],
];

export const WORLD_LAND_PATHS: string[] = LANDMASS_POLYGONS.map((ring) => {
  const pts = ring.map(([lon, lat]) => projectLatLon(lat, lon));
  return (
    pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x},${p.y}`)
      .join(' ') + ' Z'
  );
});

export function normalizeLocationKey(raw: string): string {
  const replaced = raw
    .trim()
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/å/g, 'a')
    .replace(/ß/g, 'ss')
    .replace(/ð/g, 'd')
    .replace(/þ/g, 'th')
    .replace(/ł/g, 'l');
  const folded = replaced.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  return folded.replace(/[^a-z0-9]+/g, ' ').trim();
}

const LOCATION_COORDS: Record<string, GeoCoord> = {
  // --- Countries (English + Norwegian + common aliases) ---
  norway: { lat: 60.47, lon: 8.47 },
  norge: { lat: 60.47, lon: 8.47 },
  sweden: { lat: 60.13, lon: 18.64 },
  sverige: { lat: 60.13, lon: 18.64 },
  denmark: { lat: 56.26, lon: 9.5 },
  danmark: { lat: 56.26, lon: 9.5 },
  finland: { lat: 61.92, lon: 25.75 },
  iceland: { lat: 64.96, lon: -19.02 },
  island: { lat: 64.96, lon: -19.02 },
  'faroe islands': { lat: 62.01, lon: -6.77 },
  faeroyene: { lat: 62.01, lon: -6.77 },
  greenland: { lat: 71.71, lon: -42.6 },
  gronland: { lat: 71.71, lon: -42.6 },
  'united kingdom': { lat: 55.38, lon: -3.44 },
  uk: { lat: 55.38, lon: -3.44 },
  britain: { lat: 55.38, lon: -3.44 },
  'great britain': { lat: 55.38, lon: -3.44 },
  storbritannia: { lat: 55.38, lon: -3.44 },
  england: { lat: 52.36, lon: -1.17 },
  scotland: { lat: 56.49, lon: -4.2 },
  skottland: { lat: 56.49, lon: -4.2 },
  wales: { lat: 52.13, lon: -3.78 },
  ireland: { lat: 53.41, lon: -8.24 },
  irland: { lat: 53.41, lon: -8.24 },
  germany: { lat: 51.17, lon: 10.45 },
  tyskland: { lat: 51.17, lon: 10.45 },
  deutschland: { lat: 51.17, lon: 10.45 },
  france: { lat: 46.23, lon: 2.21 },
  frankrike: { lat: 46.23, lon: 2.21 },
  spain: { lat: 40.46, lon: -3.75 },
  spania: { lat: 40.46, lon: -3.75 },
  espana: { lat: 40.46, lon: -3.75 },
  italy: { lat: 41.87, lon: 12.57 },
  italia: { lat: 41.87, lon: 12.57 },
  portugal: { lat: 39.4, lon: -8.22 },
  netherlands: { lat: 52.13, lon: 5.29 },
  'the netherlands': { lat: 52.13, lon: 5.29 },
  nederland: { lat: 52.13, lon: 5.29 },
  holland: { lat: 52.13, lon: 5.29 },
  belgium: { lat: 50.5, lon: 4.47 },
  belgia: { lat: 50.5, lon: 4.47 },
  switzerland: { lat: 46.82, lon: 8.23 },
  sveits: { lat: 46.82, lon: 8.23 },
  austria: { lat: 47.52, lon: 14.55 },
  osterrike: { lat: 47.52, lon: 14.55 },
  poland: { lat: 51.92, lon: 19.15 },
  polen: { lat: 51.92, lon: 19.15 },
  czechia: { lat: 49.82, lon: 15.47 },
  'czech republic': { lat: 49.82, lon: 15.47 },
  tsjekkia: { lat: 49.82, lon: 15.47 },
  slovakia: { lat: 48.67, lon: 19.7 },
  hungary: { lat: 47.16, lon: 19.5 },
  ungarn: { lat: 47.16, lon: 19.5 },
  greece: { lat: 39.07, lon: 21.82 },
  hellas: { lat: 39.07, lon: 21.82 },
  turkey: { lat: 38.96, lon: 35.24 },
  turkiye: { lat: 38.96, lon: 35.24 },
  tyrkia: { lat: 38.96, lon: 35.24 },
  croatia: { lat: 45.1, lon: 15.2 },
  kroatia: { lat: 45.1, lon: 15.2 },
  slovenia: { lat: 46.15, lon: 14.99 },
  serbia: { lat: 44.02, lon: 21.01 },
  romania: { lat: 45.94, lon: 24.97 },
  bulgaria: { lat: 42.73, lon: 25.49 },
  ukraine: { lat: 48.38, lon: 31.17 },
  ukraina: { lat: 48.38, lon: 31.17 },
  russia: { lat: 61.52, lon: 105.32 },
  russland: { lat: 61.52, lon: 105.32 },
  estonia: { lat: 58.6, lon: 25.01 },
  estland: { lat: 58.6, lon: 25.01 },
  latvia: { lat: 56.88, lon: 24.6 },
  lithuania: { lat: 55.17, lon: 23.88 },
  litauen: { lat: 55.17, lon: 23.88 },
  luxembourg: { lat: 49.82, lon: 6.13 },
  'united states': { lat: 39.83, lon: -98.58 },
  'united states of america': { lat: 39.83, lon: -98.58 },
  usa: { lat: 39.83, lon: -98.58 },
  us: { lat: 39.83, lon: -98.58 },
  amerika: { lat: 39.83, lon: -98.58 },
  canada: { lat: 56.13, lon: -106.35 },
  mexico: { lat: 23.63, lon: -102.55 },
  brazil: { lat: -14.24, lon: -51.93 },
  brasil: { lat: -14.24, lon: -51.93 },
  argentina: { lat: -38.42, lon: -63.62 },
  chile: { lat: -35.68, lon: -71.54 },
  colombia: { lat: 4.57, lon: -74.3 },
  peru: { lat: -9.19, lon: -75.02 },
  uruguay: { lat: -32.52, lon: -55.77 },
  ecuador: { lat: -1.83, lon: -78.18 },
  japan: { lat: 36.2, lon: 138.25 },
  'south korea': { lat: 35.91, lon: 127.77 },
  korea: { lat: 35.91, lon: 127.77 },
  'sor korea': { lat: 35.91, lon: 127.77 },
  china: { lat: 35.86, lon: 104.2 },
  kina: { lat: 35.86, lon: 104.2 },
  taiwan: { lat: 23.7, lon: 120.96 },
  india: { lat: 20.59, lon: 78.96 },
  thailand: { lat: 15.87, lon: 100.99 },
  vietnam: { lat: 14.06, lon: 108.28 },
  indonesia: { lat: -0.79, lon: 113.92 },
  philippines: { lat: 12.88, lon: 121.77 },
  filippinene: { lat: 12.88, lon: 121.77 },
  malaysia: { lat: 4.21, lon: 101.98 },
  singapore: { lat: 1.35, lon: 103.82 },
  australia: { lat: -25.27, lon: 133.78 },
  'new zealand': { lat: -40.9, lon: 174.89 },
  'south africa': { lat: -30.56, lon: 22.94 },
  'sor afrika': { lat: -30.56, lon: 22.94 },
  egypt: { lat: 26.82, lon: 30.8 },
  morocco: { lat: 31.79, lon: -7.09 },
  marokko: { lat: 31.79, lon: -7.09 },
  nigeria: { lat: 9.08, lon: 8.68 },
  kenya: { lat: -0.02, lon: 37.91 },
  ghana: { lat: 7.95, lon: -1.02 },
  israel: { lat: 31.05, lon: 34.85 },
  'united arab emirates': { lat: 23.42, lon: 53.85 },
  uae: { lat: 23.42, lon: 53.85 },
  'saudi arabia': { lat: 23.89, lon: 45.08 },

  // --- Norwegian Cities ---
  oslo: { lat: 59.91, lon: 10.75 },
  bergen: { lat: 60.39, lon: 5.32 },
  trondheim: { lat: 63.43, lon: 10.4 },
  stavanger: { lat: 58.97, lon: 5.73 },
  tromso: { lat: 69.65, lon: 18.96 },
  drammen: { lat: 59.74, lon: 10.2 },
  kristiansand: { lat: 58.15, lon: 8.0 },
  fredrikstad: { lat: 59.22, lon: 10.93 },
  sandnes: { lat: 58.85, lon: 5.74 },
  alesund: { lat: 62.47, lon: 6.15 },
  bodo: { lat: 67.28, lon: 14.4 },
  tonsberg: { lat: 59.27, lon: 10.41 },
  haugesund: { lat: 59.41, lon: 5.27 },
  molde: { lat: 62.74, lon: 7.16 },
  hamar: { lat: 60.79, lon: 11.07 },
  lillehammer: { lat: 61.12, lon: 10.47 },
  gjovik: { lat: 60.8, lon: 10.69 },
  moss: { lat: 59.43, lon: 10.66 },
  sarpsborg: { lat: 59.28, lon: 11.11 },
  skien: { lat: 59.21, lon: 9.61 },
  porsgrunn: { lat: 59.14, lon: 9.66 },
  arendal: { lat: 58.46, lon: 8.77 },
  larvik: { lat: 59.05, lon: 10.04 },
  sandefjord: { lat: 59.13, lon: 10.22 },
  narvik: { lat: 68.44, lon: 17.43 },
  harstad: { lat: 68.8, lon: 16.54 },
  alta: { lat: 69.97, lon: 23.27 },
  kirkenes: { lat: 69.73, lon: 30.05 },
  kongsberg: { lat: 59.67, lon: 9.65 },
  halden: { lat: 59.12, lon: 11.39 },
  elverum: { lat: 60.88, lon: 11.56 },
  steinkjer: { lat: 64.01, lon: 11.5 },
  kristiansund: { lat: 63.11, lon: 7.73 },
  sogndal: { lat: 61.23, lon: 7.1 },
  voss: { lat: 60.63, lon: 6.41 },
  svalbard: { lat: 78.22, lon: 15.63 },
  longyearbyen: { lat: 78.22, lon: 15.63 },

  // --- Nordic & European Cities ---
  stockholm: { lat: 59.33, lon: 18.07 },
  gothenburg: { lat: 57.71, lon: 11.97 },
  goteborg: { lat: 57.71, lon: 11.97 },
  malmo: { lat: 55.6, lon: 13.0 },
  uppsala: { lat: 59.86, lon: 17.64 },
  lund: { lat: 55.7, lon: 13.19 },
  umea: { lat: 63.83, lon: 20.26 },
  copenhagen: { lat: 55.68, lon: 12.57 },
  kobenhavn: { lat: 55.68, lon: 12.57 },
  aarhus: { lat: 56.16, lon: 10.2 },
  odense: { lat: 55.4, lon: 10.4 },
  aalborg: { lat: 57.05, lon: 9.92 },
  helsinki: { lat: 60.17, lon: 24.94 },
  tampere: { lat: 61.5, lon: 23.79 },
  turku: { lat: 60.45, lon: 22.27 },
  oulu: { lat: 65.01, lon: 25.47 },
  reykjavik: { lat: 64.15, lon: -21.94 },
  akureyri: { lat: 65.68, lon: -18.09 },
  torshavn: { lat: 62.01, lon: -6.77 },
  london: { lat: 51.51, lon: -0.13 },
  manchester: { lat: 53.48, lon: -2.24 },
  liverpool: { lat: 53.41, lon: -2.99 },
  bristol: { lat: 51.45, lon: -2.59 },
  brighton: { lat: 50.82, lon: -0.14 },
  birmingham: { lat: 52.49, lon: -1.9 },
  leeds: { lat: 53.8, lon: -1.55 },
  edinburgh: { lat: 55.95, lon: -3.19 },
  glasgow: { lat: 55.86, lon: -4.25 },
  cardiff: { lat: 51.48, lon: -3.18 },
  belfast: { lat: 54.6, lon: -5.93 },
  dublin: { lat: 53.35, lon: -6.26 },
  galway: { lat: 53.27, lon: -9.06 },
  cork: { lat: 51.9, lon: -8.48 },
  paris: { lat: 48.86, lon: 2.35 },
  lyon: { lat: 45.76, lon: 4.84 },
  marseille: { lat: 43.3, lon: 5.37 },
  bordeaux: { lat: 44.84, lon: -0.58 },
  toulouse: { lat: 43.6, lon: 1.44 },
  nice: { lat: 43.71, lon: 7.26 },
  berlin: { lat: 52.52, lon: 13.4 },
  munich: { lat: 48.14, lon: 11.58 },
  munchen: { lat: 48.14, lon: 11.58 },
  hamburg: { lat: 53.55, lon: 9.99 },
  cologne: { lat: 50.94, lon: 6.96 },
  koln: { lat: 50.94, lon: 6.96 },
  frankfurt: { lat: 50.11, lon: 8.68 },
  leipzig: { lat: 51.34, lon: 12.37 },
  stuttgart: { lat: 48.78, lon: 9.18 },
  dusseldorf: { lat: 51.23, lon: 6.77 },
  amsterdam: { lat: 52.37, lon: 4.9 },
  rotterdam: { lat: 51.92, lon: 4.48 },
  utrecht: { lat: 52.09, lon: 5.12 },
  brussels: { lat: 50.85, lon: 4.35 },
  brussel: { lat: 50.85, lon: 4.35 },
  antwerp: { lat: 51.22, lon: 4.4 },
  ghent: { lat: 51.05, lon: 3.72 },
  madrid: { lat: 40.42, lon: -3.7 },
  barcelona: { lat: 41.39, lon: 2.17 },
  valencia: { lat: 39.47, lon: -0.38 },
  seville: { lat: 37.39, lon: -5.98 },
  sevilla: { lat: 37.39, lon: -5.98 },
  bilbao: { lat: 43.26, lon: -2.93 },
  malaga: { lat: 36.72, lon: -4.42 },
  lisbon: { lat: 38.72, lon: -9.14 },
  lisboa: { lat: 38.72, lon: -9.14 },
  porto: { lat: 41.16, lon: -8.63 },
  rome: { lat: 41.9, lon: 12.5 },
  roma: { lat: 41.9, lon: 12.5 },
  milan: { lat: 45.46, lon: 9.19 },
  milano: { lat: 45.46, lon: 9.19 },
  naples: { lat: 40.85, lon: 14.27 },
  napoli: { lat: 40.85, lon: 14.27 },
  florence: { lat: 43.77, lon: 11.26 },
  firenze: { lat: 43.77, lon: 11.26 },
  turin: { lat: 45.07, lon: 7.69 },
  bologna: { lat: 44.49, lon: 11.34 },
  venice: { lat: 45.44, lon: 12.32 },
  vienna: { lat: 48.21, lon: 16.37 },
  wien: { lat: 48.21, lon: 16.37 },
  zurich: { lat: 47.37, lon: 8.54 },
  geneva: { lat: 46.2, lon: 6.14 },
  basel: { lat: 47.56, lon: 7.59 },
  bern: { lat: 46.95, lon: 7.45 },
  prague: { lat: 50.08, lon: 14.44 },
  praha: { lat: 50.08, lon: 14.44 },
  warsaw: { lat: 52.23, lon: 21.01 },
  warszawa: { lat: 52.23, lon: 21.01 },
  krakow: { lat: 50.06, lon: 19.94 },
  gdansk: { lat: 54.35, lon: 18.65 },
  budapest: { lat: 47.5, lon: 19.04 },
  athens: { lat: 37.98, lon: 23.73 },
  athen: { lat: 37.98, lon: 23.73 },
  thessaloniki: { lat: 40.64, lon: 22.94 },
  istanbul: { lat: 41.01, lon: 28.98 },
  ankara: { lat: 39.93, lon: 32.86 },
  zagreb: { lat: 45.81, lon: 15.98 },
  ljubljana: { lat: 46.06, lon: 14.51 },
  belgrade: { lat: 44.79, lon: 20.45 },
  bucharest: { lat: 44.43, lon: 26.1 },
  sofia: { lat: 42.7, lon: 23.32 },
  tallinn: { lat: 59.44, lon: 24.75 },
  riga: { lat: 56.95, lon: 24.11 },
  vilnius: { lat: 54.69, lon: 25.28 },
  kyiv: { lat: 50.45, lon: 30.52 },
  moscow: { lat: 55.76, lon: 37.62 },

  // --- Major World Cities ---
  tokyo: { lat: 35.68, lon: 139.65 },
  osaka: { lat: 34.69, lon: 135.5 },
  kyoto: { lat: 35.01, lon: 135.77 },
  yokohama: { lat: 35.44, lon: 139.64 },
  sapporo: { lat: 43.06, lon: 141.35 },
  fukuoka: { lat: 33.59, lon: 130.4 },
  seoul: { lat: 37.57, lon: 126.98 },
  busan: { lat: 35.18, lon: 129.08 },
  beijing: { lat: 39.9, lon: 116.41 },
  shanghai: { lat: 31.23, lon: 121.47 },
  'hong kong': { lat: 22.32, lon: 114.17 },
  taipei: { lat: 25.03, lon: 121.57 },
  bangkok: { lat: 13.76, lon: 100.5 },
  hanoi: { lat: 21.03, lon: 105.85 },
  'ho chi minh city': { lat: 10.82, lon: 106.63 },
  jakarta: { lat: -6.21, lon: 106.85 },
  bali: { lat: -8.34, lon: 115.09 },
  manila: { lat: 14.6, lon: 120.98 },
  'kuala lumpur': { lat: 3.14, lon: 101.69 },
  mumbai: { lat: 19.08, lon: 72.88 },
  delhi: { lat: 28.61, lon: 77.21 },
  'new delhi': { lat: 28.61, lon: 77.21 },
  bengaluru: { lat: 12.97, lon: 77.59 },
  bangalore: { lat: 12.97, lon: 77.59 },
  sydney: { lat: -33.87, lon: 151.21 },
  melbourne: { lat: -37.81, lon: 144.96 },
  brisbane: { lat: -27.47, lon: 153.03 },
  perth: { lat: -31.95, lon: 115.86 },
  adelaide: { lat: -34.93, lon: 138.6 },
  auckland: { lat: -36.85, lon: 174.76 },
  wellington: { lat: -41.29, lon: 174.78 },
  christchurch: { lat: -43.53, lon: 172.64 },
  toronto: { lat: 43.65, lon: -79.38 },
  montreal: { lat: 45.5, lon: -73.57 },
  vancouver: { lat: 49.28, lon: -123.12 },
  calgary: { lat: 51.04, lon: -114.07 },
  ottawa: { lat: 45.42, lon: -75.7 },
  halifax: { lat: 44.65, lon: -63.57 },
  'mexico city': { lat: 19.43, lon: -99.13 },
  guadalajara: { lat: 20.66, lon: -103.35 },
  monterrey: { lat: 25.69, lon: -100.32 },
  'sao paulo': { lat: -23.55, lon: -46.63 },
  'rio de janeiro': { lat: -22.91, lon: -43.17 },
  'buenos aires': { lat: -34.6, lon: -58.38 },
  santiago: { lat: -33.45, lon: -70.67 },
  bogota: { lat: 4.71, lon: -74.07 },
  medellin: { lat: 6.24, lon: -75.58 },
  lima: { lat: -12.05, lon: -77.04 },
  montevideo: { lat: -34.9, lon: -56.16 },
  'cape town': { lat: -33.92, lon: 18.42 },
  johannesburg: { lat: -26.2, lon: 28.05 },
  lagos: { lat: 6.52, lon: 3.38 },
  nairobi: { lat: -1.29, lon: 36.82 },
  cairo: { lat: 30.04, lon: 31.24 },
  casablanca: { lat: 33.57, lon: -7.59 },
  dubai: { lat: 25.2, lon: 55.27 },
  'abu dhabi': { lat: 24.45, lon: 54.38 },
  'tel aviv': { lat: 32.09, lon: 34.78 },

  // --- Major US Cities & Sound Towns ---
  'new york': { lat: 40.71, lon: -74.01 },
  'new york city': { lat: 40.71, lon: -74.01 },
  nyc: { lat: 40.71, lon: -74.01 },
  brooklyn: { lat: 40.68, lon: -73.94 },
  'los angeles': { lat: 34.05, lon: -118.24 },
  la: { lat: 34.05, lon: -118.24 },
  chicago: { lat: 41.88, lon: -87.63 },
  houston: { lat: 29.76, lon: -95.37 },
  phoenix: { lat: 33.45, lon: -112.07 },
  philadelphia: { lat: 39.95, lon: -75.17 },
  'san antonio': { lat: 29.42, lon: -98.49 },
  'san diego': { lat: 32.72, lon: -117.16 },
  dallas: { lat: 32.78, lon: -96.8 },
  austin: { lat: 30.27, lon: -97.74 },
  'san jose': { lat: 37.34, lon: -121.89 },
  'san francisco': { lat: 37.77, lon: -122.42 },
  sf: { lat: 37.77, lon: -122.42 },
  oakland: { lat: 37.8, lon: -122.27 },
  berkeley: { lat: 37.87, lon: -122.27 },
  seattle: { lat: 47.61, lon: -122.33 },
  portland: { lat: 45.52, lon: -122.68 },
  eugene: { lat: 44.05, lon: -123.09 },
  denver: { lat: 39.74, lon: -104.99 },
  boulder: { lat: 40.01, lon: -105.27 },
  boston: { lat: 42.36, lon: -71.06 },
  cambridge: { lat: 42.37, lon: -71.11 },
  burlington: { lat: 44.48, lon: -73.21 },
  nashville: { lat: 36.16, lon: -86.78 },
  atlanta: { lat: 33.75, lon: -84.39 },
  miami: { lat: 25.76, lon: -80.19 },
  orlando: { lat: 28.54, lon: -81.38 },
  'new orleans': { lat: 29.95, lon: -90.07 },
  minneapolis: { lat: 44.98, lon: -93.27 },
  detroit: { lat: 42.33, lon: -83.05 },
  'ann arbor': { lat: 42.28, lon: -83.74 },
  madison: { lat: 43.07, lon: -89.4 },
  cleveland: { lat: 41.5, lon: -81.69 },
  columbus: { lat: 39.96, lon: -83.0 },
  cincinnati: { lat: 39.1, lon: -84.51 },
  pittsburgh: { lat: 40.44, lon: -79.99 },
  baltimore: { lat: 39.29, lon: -76.61 },
  'washington dc': { lat: 38.91, lon: -77.04 },
  'washington d c': { lat: 38.91, lon: -77.04 },
  'las vegas': { lat: 36.17, lon: -115.14 },
  'salt lake city': { lat: 40.76, lon: -111.89 },
  provo: { lat: 40.23, lon: -111.66 },
  asheville: { lat: 35.6, lon: -82.55 },
  charlotte: { lat: 35.23, lon: -80.84 },
  raleigh: { lat: 35.78, lon: -78.64 },
  savannah: { lat: 32.08, lon: -81.09 },
  charleston: { lat: 32.78, lon: -79.93 },
  'kansas city': { lat: 39.1, lon: -94.58 },
  'st louis': { lat: 38.63, lon: -90.2 },
  indianapolis: { lat: 39.77, lon: -86.16 },
  honolulu: { lat: 21.31, lon: -157.86 },
  anchorage: { lat: 61.22, lon: -149.9 },

  // --- US States ---
  alabama: { lat: 32.81, lon: -86.79 },
  alaska: { lat: 64.2, lon: -149.49 },
  arizona: { lat: 34.05, lon: -111.09 },
  arkansas: { lat: 35.2, lon: -91.83 },
  california: { lat: 36.78, lon: -119.42 },
  colorado: { lat: 39.55, lon: -105.78 },
  connecticut: { lat: 41.6, lon: -73.09 },
  delaware: { lat: 38.91, lon: -75.53 },
  florida: { lat: 27.66, lon: -81.52 },
  georgia: { lat: 32.16, lon: -82.9 },
  hawaii: { lat: 19.9, lon: -155.58 },
  idaho: { lat: 44.07, lon: -114.74 },
  illinois: { lat: 40.63, lon: -89.4 },
  indiana: { lat: 40.27, lon: -86.13 },
  iowa: { lat: 41.88, lon: -93.1 },
  kansas: { lat: 39.01, lon: -98.48 },
  kentucky: { lat: 37.84, lon: -84.27 },
  louisiana: { lat: 30.98, lon: -91.96 },
  maine: { lat: 45.25, lon: -69.45 },
  maryland: { lat: 39.05, lon: -76.64 },
  massachusetts: { lat: 42.41, lon: -71.38 },
  michigan: { lat: 44.31, lon: -85.6 },
  minnesota: { lat: 46.73, lon: -94.69 },
  mississippi: { lat: 32.35, lon: -89.4 },
  missouri: { lat: 37.96, lon: -91.83 },
  montana: { lat: 46.88, lon: -110.36 },
  nebraska: { lat: 41.49, lon: -99.9 },
  nevada: { lat: 38.8, lon: -116.42 },
  'new hampshire': { lat: 43.19, lon: -71.57 },
  'new jersey': { lat: 40.06, lon: -74.41 },
  'new mexico': { lat: 34.52, lon: -105.87 },
  'north carolina': { lat: 35.76, lon: -79.02 },
  'north dakota': { lat: 47.55, lon: -101.0 },
  ohio: { lat: 40.42, lon: -82.91 },
  oklahoma: { lat: 35.01, lon: -97.09 },
  oregon: { lat: 43.8, lon: -120.55 },
  pennsylvania: { lat: 41.2, lon: -77.19 },
  'rhode island': { lat: 41.58, lon: -71.48 },
  'south carolina': { lat: 33.84, lon: -81.16 },
  'south dakota': { lat: 43.97, lon: -99.9 },
  tennessee: { lat: 35.52, lon: -86.58 },
  texas: { lat: 31.97, lon: -99.9 },
  utah: { lat: 39.32, lon: -111.09 },
  vermont: { lat: 44.56, lon: -72.58 },
  virginia: { lat: 37.43, lon: -78.66 },
  washington: { lat: 47.75, lon: -120.74 },
  'west virginia': { lat: 38.6, lon: -80.45 },
  wisconsin: { lat: 43.78, lon: -88.79 },
  wyoming: { lat: 43.08, lon: -107.29 },
};

export function lookupLocationCoords(rawLocation: string): GeoCoord | null {
  const trimmed = rawLocation.trim();
  if (!trimmed) return null;

  const fullKey = normalizeLocationKey(trimmed);
  if (fullKey && LOCATION_COORDS[fullKey]) {
    return LOCATION_COORDS[fullKey];
  }

  // Split "City, State, Country" or "City (Country)" and match most specific segment first.
  const segments = trimmed
    .split(/[,/()–—-]+/)
    .map((part) => normalizeLocationKey(part))
    .filter(Boolean);

  for (const seg of segments) {
    if (LOCATION_COORDS[seg]) {
      return LOCATION_COORDS[seg];
    }
  }

  // Try matching multi-word known keys inside the full normalized string (longest first).
  if (fullKey) {
    const padded = ` ${fullKey} `;
    let bestKey = '';
    for (const key of Object.keys(LOCATION_COORDS)) {
      if (key.length >= 4 && key.length > bestKey.length && padded.includes(` ${key} `)) {
        bestKey = key;
      }
    }
    if (bestKey) {
      return LOCATION_COORDS[bestKey];
    }
  }

  return null;
}

export function groupAudioTwinPins(audioTwins: AudioTwinEntry[]): {
  pins: AudioTwinPin[];
  unmapped: AudioTwinEntry[];
} {
  const buckets = new Map<
    string,
    {
      lat: number;
      lon: number;
      labels: string[];
      entries: AudioTwinEntry[];
    }
  >();
  const unmapped: AudioTwinEntry[] = [];

  for (const entry of audioTwins) {
    const coords = lookupLocationCoords(entry.location);
    if (!coords) {
      unmapped.push(entry);
      continue;
    }
    // Round to 0.5 degree buckets so nearby/duplicate city spellings merge onto one pin.
    const bucketKey = `${Math.round(coords.lat * 2) / 2}:${Math.round(coords.lon * 2) / 2}`;
    const existing = buckets.get(bucketKey);
    if (existing) {
      existing.entries.push(entry);
      if (
        !existing.labels.some(
          (l) => normalizeLocationKey(l) === normalizeLocationKey(entry.location)
        )
      ) {
        existing.labels.push(entry.location);
      }
    } else {
      buckets.set(bucketKey, {
        lat: coords.lat,
        lon: coords.lon,
        labels: [entry.location],
        entries: [entry],
      });
    }
  }

  const pins: AudioTwinPin[] = Array.from(buckets.entries()).map(([id, b]) => {
    const { x, y } = projectLatLon(b.lat, b.lon);
    return {
      id,
      label: b.labels.join(' · '),
      lat: b.lat,
      lon: b.lon,
      x,
      y,
      entries: b.entries,
    };
  });

  pins.sort((a, b) => a.x - b.x || a.y - b.y);
  return { pins, unmapped };
}
