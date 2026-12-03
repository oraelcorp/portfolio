// scripts/lib/woff2.ts — lee tablas de un WOFF2 sin dependencias (Brotli viene con Node).
// Experimento exp-aktiv, Fase 1: ejes variables (fvar) y métricas de diseño (head, OS/2).
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';

// Índice de etiquetas conocidas del formato WOFF2 (spec W3C, §5.1), en su orden exacto.
const KNOWN = [
  'cmap',
  'head',
  'hhea',
  'hmtx',
  'maxp',
  'name',
  'OS/2',
  'post',
  'cvt ',
  'fpgm',
  'glyf',
  'loca',
  'prep',
  'CFF ',
  'VORG',
  'EBDT',
  'EBLC',
  'gasp',
  'hdmx',
  'kern',
  'LTSH',
  'PCLT',
  'VDMX',
  'vhea',
  'vmtx',
  'BASE',
  'GDEF',
  'GPOS',
  'GSUB',
  'EBSC',
  'JSTF',
  'MATH',
  'CBDT',
  'CBLC',
  'COLR',
  'CPAL',
  'SVG ',
  'sbix',
  'acnt',
  'avar',
  'bdat',
  'bloc',
  'bsln',
  'cvar',
  'fdsc',
  'feat',
  'fmtx',
  'fvar',
  'gvar',
  'hsty',
  'just',
  'lcar',
  'mort',
  'morx',
  'opbd',
  'prop',
  'trak',
  'Zapf',
  'Silf',
  'Glat',
  'Gloc',
  'Feat',
  'Sill',
];

export interface Eje {
  tag: string;
  min: number;
  def: number;
  max: number;
}

export interface Metricas {
  archivo: string;
  upm: number;
  ejes: Eje[];
  /** Alturas de diseño declaradas en OS/2 (v2+), en unidades de la fuente. */
  xHeight: number | null;
  capHeight: number | null;
}

function base128(buf: Buffer, o: { p: number }): number {
  let v = 0;
  for (let i = 0; i < 5; i++) {
    const b = buf[o.p++]!;
    v = (v << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) return v >>> 0;
  }
  throw new Error('UIntBase128 mal formado');
}

export function leerTablas(ruta: string): Map<string, Buffer> {
  const buf = readFileSync(ruta);
  if (buf.toString('latin1', 0, 4) !== 'wOF2') throw new Error(`${ruta} no es WOFF2`);
  const numTables = buf.readUInt16BE(12);
  const comprimido = buf.readUInt32BE(20);
  const o = { p: 48 };
  const dir: Array<{ tag: string; len: number }> = [];
  for (let i = 0; i < numTables; i++) {
    const flags = buf[o.p++]!;
    let tag: string;
    if ((flags & 0x3f) === 63) {
      tag = buf.toString('latin1', o.p, o.p + 4);
      o.p += 4;
    } else tag = KNOWN[flags & 0x3f]!;
    const version = flags >> 6;
    const orig = base128(buf, o);
    const transformada = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0;
    const len = transformada ? base128(buf, o) : orig;
    dir.push({ tag, len });
  }
  const datos = brotliDecompressSync(buf.subarray(o.p, o.p + comprimido));
  const tablas = new Map<string, Buffer>();
  let off = 0;
  for (const t of dir) {
    tablas.set(t.tag, datos.subarray(off, off + t.len));
    off += t.len;
  }
  return tablas;
}

const fixed = (b: Buffer, p: number): number => b.readInt32BE(p) / 65536;

export function metricas(ruta: string): Metricas {
  const t = leerTablas(ruta);
  const head = t.get('head')!;
  const os2 = t.get('OS/2');
  const fvar = t.get('fvar');
  const ejes: Eje[] = [];
  if (fvar) {
    const axesOff = fvar.readUInt16BE(4);
    const n = fvar.readUInt16BE(8);
    const size = fvar.readUInt16BE(10);
    for (let i = 0; i < n; i++) {
      const p = axesOff + i * size;
      ejes.push({
        tag: fvar.toString('latin1', p, p + 4),
        min: fixed(fvar, p + 4),
        def: fixed(fvar, p + 8),
        max: fixed(fvar, p + 12),
      });
    }
  }
  const v2 = os2 && os2.readUInt16BE(0) >= 2;
  return {
    archivo: ruta,
    upm: head.readUInt16BE(18),
    ejes,
    xHeight: v2 ? os2.readInt16BE(86) : null,
    capHeight: v2 ? os2.readInt16BE(88) : null,
  };
}

/** Puntos de código que la fuente cubre, leídos de su `cmap` (subtablas de formato 4 y 12). */
export function cobertura(ruta: string): Set<number> {
  const cmap = leerTablas(ruta).get('cmap')!;
  const n = cmap.readUInt16BE(2);
  const cps = new Set<number>();
  for (let i = 0; i < n; i++) {
    const off = cmap.readUInt32BE(4 + i * 8 + 4);
    const fmt = cmap.readUInt16BE(off);
    if (fmt === 4) {
      const segs = cmap.readUInt16BE(off + 6) / 2;
      const ends = off + 14;
      const starts = ends + segs * 2 + 2;
      const deltas = starts + segs * 2;
      const ranges = deltas + segs * 2;
      for (let s = 0; s < segs; s++) {
        const fin = cmap.readUInt16BE(ends + s * 2);
        const ini = cmap.readUInt16BE(starts + s * 2);
        const delta = cmap.readInt16BE(deltas + s * 2);
        const rOff = cmap.readUInt16BE(ranges + s * 2);
        for (let c = ini; c <= fin && c !== 0xffff; c++) {
          let g: number;
          if (rOff === 0) g = (c + delta) & 0xffff;
          else {
            const p = ranges + s * 2 + rOff + (c - ini) * 2;
            g = cmap.readUInt16BE(p);
            if (g !== 0) g = (g + delta) & 0xffff;
          }
          if (g !== 0) cps.add(c);
        }
      }
    } else if (fmt === 12) {
      const grupos = cmap.readUInt32BE(off + 12);
      for (let gI = 0; gI < grupos; gI++) {
        const p = off + 16 + gI * 12;
        const ini = cmap.readUInt32BE(p);
        const fin = cmap.readUInt32BE(p + 4);
        for (let c = ini; c <= fin; c++) cps.add(c);
      }
    }
  }
  return cps;
}
