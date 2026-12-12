// Names and looks for the buildings: pizza places, pharmacies, garages, hotels, banks and so on.
// Pure data and a sign builder (boxes only), so it can be tested without a browser.
import { MeshBuilder, MAT, hex } from '../engine/mesh';
import { Vec3 } from '../engine/math';
import { textRuns, textPixels } from './font';

export type PlaceKind = 'shop' | 'garage' | 'civic' | 'station';

export interface BrandType {
  id: string;
  kind: PlaceKind;
  /** What it is called on the map legend. */
  label: string;
  color: Vec3;
  names: string[];
}

const c = (h: string) => hex(h);

export const BRAND_TYPES: BrandType[] = [
  { id: 'pizza', kind: 'shop', label: 'Pizza', color: c('#ff4a2e'), names: ['PIZZA HOUSE', 'ROMA PIZZA', 'SLICE & CO', 'PIZZA PALACE', 'MAMMA MIA'] },
  { id: 'burger', kind: 'shop', label: 'Burgers', color: c('#ffb020'), names: ['BURGER HUB', 'GRILL KING', 'BIG BURGER', 'BURGER BARN', 'PATTY SHACK'] },
  { id: 'coffee', kind: 'shop', label: 'Coffee', color: c('#c98a4b'), names: ['COFFEE CORNER', 'BEAN & BREW', 'CAFE NOIR', 'THE ESPRESSO', 'MOCHA STOP'] },
  { id: 'bakery', kind: 'shop', label: 'Bakery', color: c('#ffcf6e'), names: ['FRESH BAKERY', 'GOLDEN OVEN', 'SWEET BAKES', 'DAILY BREAD', 'CAKE LAND'] },
  { id: 'pharmacy', kind: 'shop', label: 'Pharmacy', color: c('#2be08a'), names: ['CITY PHARMACY', 'HEALTH PLUS', 'CARE PHARMA', 'LIFE PHARMACY', 'MEDI SHOP'] },
  { id: 'market', kind: 'shop', label: 'Market', color: c('#4aa8ff'), names: ['SUPER MARKET', 'FRESH MART', 'DAILY MARKET', 'MINI MART', 'GREEN GROCER'] },
  { id: 'kebab', kind: 'shop', label: 'Grill', color: c('#ff7a3d'), names: ['KEBAB GRILL', 'SHAWARMA KING', 'FOUL & FALAFEL', 'KOSHARY HOUSE', 'GRILL MASTER'] },
  { id: 'flowers', kind: 'shop', label: 'Flowers', color: c('#ff6fb5'), names: ['FLOWER SHOP', 'ROSE GARDEN', 'BLOOM STUDIO', 'PETAL & STEM', 'LILY FLOWERS'] },
  { id: 'books', kind: 'shop', label: 'Books', color: c('#b08cff'), names: ['BOOK STORE', 'PAGE TURNER', 'READERS NOOK', 'LIBRARY CAFE', 'STORY BOOKS'] },
  { id: 'tech', kind: 'shop', label: 'Tech', color: c('#27e0ff'), names: ['TECH STORE', 'PIXEL SHOP', 'GADGET ZONE', 'MOBILE WORLD', 'BYTE STORE'] },
  { id: 'garage', kind: 'garage', label: 'Garage', color: c('#ffb020'), names: ['TURBO GARAGE', 'AUTO CARE', 'SPEED FIX', 'CITY MOTORS', 'PIT STOP', 'WHEEL WORKS', 'ENGINE LAB', 'TIRE CENTER', 'OIL & GO', 'DRIFT GARAGE'] },
  { id: 'petrol', kind: 'station', label: 'Petrol', color: c('#2fe6c0'), names: ['STAR PETROL', 'GREEN FUEL', 'CITY PETROL', 'NILE FUEL', 'SPEED PETROL', 'SUN FUEL'] },
  { id: 'hotel', kind: 'civic', label: 'Hotel', color: c('#ffd36a'), names: ['GRAND HOTEL', 'PALM HOTEL', 'CITY INN', 'SKY HOTEL'] },
  { id: 'bank', kind: 'civic', label: 'Bank', color: c('#5ad1ff'), names: ['CITY BANK', 'NILE BANK', 'UNITED BANK', 'TRUST BANK'] },
  { id: 'hospital', kind: 'civic', label: 'Hospital', color: c('#ff5470'), names: ['GENERAL HOSPITAL', 'CARE HOSPITAL', 'SUNRISE CLINIC', 'CITY CLINIC'] },
  { id: 'cinema', kind: 'civic', label: 'Cinema', color: c('#ff3df2'), names: ['CINEMA ROW', 'STAR CINEMA', 'GRAND CINEMA', 'MOVIE HOUSE'] },
  { id: 'school', kind: 'civic', label: 'School', color: c('#7dff6a'), names: ['UNIVERSITY', 'CITY SCHOOL', 'TECH COLLEGE', 'FUTURE ACADEMY'] },
  { id: 'gym', kind: 'civic', label: 'Gym', color: c('#ff8a2a'), names: ['IRON GYM', 'FIT CLUB', 'POWER GYM', 'SPORTS CLUB'] },
  { id: 'mall', kind: 'civic', label: 'Mall', color: c('#a38bff'), names: ['SUNSET MALL', 'CITY MALL', 'PLAZA MALL', 'PALM PLAZA'] },
  { id: 'museum', kind: 'civic', label: 'Museum', color: c('#e0c88a'), names: ['CITY MUSEUM', 'OPERA HOUSE', 'ART GALLERY', 'CITY HALL'] },
  { id: 'office', kind: 'civic', label: 'Office', color: c('#8fb3ff'), names: ['TECH PARK', 'NEXT OFFICE', 'DELTA TOWER', 'APEX TOWER'] },
];

export const typeById = (id: string) => BRAND_TYPES.find((t) => t.id === id) ?? BRAND_TYPES[0];
const OF_KIND = (k: PlaceKind) => BRAND_TYPES.filter((t) => t.kind === k);

export interface Brand { type: string; kind: PlaceKind; name: string; color: Vec3 }

/** Hands out names so that two buildings share a name only after every name of that kind is used. */
export class Namer {
  private used: { [type: string]: number } = {};
  constructor(private rnd: () => number) {}

  next(kind: PlaceKind): Brand {
    const pool = OF_KIND(kind);
    // Pick the least used type, with a random tie-break, so a city has some of everything.
    let best = pool[0], bs = Infinity;
    for (const t of pool) {
      const s = (this.used[t.id] ?? 0) + this.rnd() * 0.9;
      if (s < bs) { bs = s; best = t; }
    }
    const n = (this.used[best.id] = (this.used[best.id] ?? 0) + 1) - 1;
    const base = best.names[n % best.names.length];
    const round = Math.floor(n / best.names.length);
    return { type: best.id, kind, name: round ? `${base} ${round + 1}` : base, color: best.color };
  }
}

export interface SignFace {
  /** Centre of the sign on the wall surface. */
  x: number; y: number; z: number;
  /** Unit vector pointing away from the wall (one of the four axes). */
  nx: number; nz: number;
}

/** The size, in metres, a sign for this text will take. */
export function signSize(text: string, pixel: number) {
  return { w: textPixels(text) * pixel, h: 7 * pixel };
}

/**
 * Build a name board: a dark plate with the name in glowing block letters, facing (nx, nz).
 * `pixel` is the size of one dot. Returns the plate width.
 */
export function addSign(b: MeshBuilder, f: SignFace, text: string, pixel: number, color: Vec3, plate: Vec3 = hex('#12141c')) {
  const { w, h } = signSize(text, pixel);
  const tx = f.nz, tz = -f.nx;
  const alongX = Math.abs(tx) > 0.5;
  const pw = w + pixel * 3, ph = h + pixel * 2.4;
  const put = (cu: number, cy: number, depth: number, len: number, hgt: number, thick: number, col: Vec3, mat: number) => {
    // cu is the position along the sign, measured to the right as seen from the street.
    const x = f.x + tx * cu + f.nx * depth, z = f.z + tz * cu + f.nz * depth;
    if (alongX) b.box(x, cy, z, len, hgt, thick, col, mat);
    else b.box(x, cy, z, thick, hgt, len, col, mat);
  };
  put(0, f.y, 0.05, pw, ph, 0.1, plate, MAT.MATTE);
  put(0, f.y, 0.115, pw - pixel * 0.9, ph - pixel * 0.7, 0.03, [color[0] * 0.35, color[1] * 0.35, color[2] * 0.35], MAT.MATTE);
  const left = -w / 2;
  for (const r of textRuns(text)) {
    put(left + (r.u + r.len / 2) * pixel, f.y + h / 2 - (r.v + 0.5) * pixel, 0.15, r.len * pixel, pixel, 0.07, color, MAT.GLOW);
  }
  return pw;
}
