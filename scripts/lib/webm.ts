// scripts/lib/webm.ts — monta un vídeo lado a lado SIN ffmpeg: Chrome codifica (WebCodecs, VP9) y
// aquí se escribe el contenedor WebM. Nace en exp-preloader-pill (Fase 1) porque en esta máquina no
// hay ffmpeg instalado. Cada cuadro lleva su marca de tiempo exacta, así que la cadencia no depende
// de lo rápido que codifique.
import { readFileSync, writeFileSync } from 'node:fs';
import type { Browser } from 'playwright';

export interface Panel {
  rotulo: string;
  /** Un JPG por cuadro del vídeo (se puede repetir la misma ruta). */
  cuadros: string[];
}

// ---------------------------------------------------------------- contenedor (EBML mínimo)
const bytes = (n: number): Buffer => {
  let h = n.toString(16);
  if (h.length % 2) h = `0${h}`;
  return Buffer.from(h, 'hex');
};
/** Elemento EBML: identificador, tamaño en 8 bytes y contenido. */
const el = (id: number, ...c: Buffer[]): Buffer => {
  const d = Buffer.concat(c);
  const t = Buffer.alloc(8);
  t.writeBigUInt64BE((1n << 56n) | BigInt(d.length));
  return Buffer.concat([bytes(id), t, d]);
};
const u = (id: number, n: number): Buffer => el(id, bytes(n));
const s = (id: number, v: string): Buffer => el(id, Buffer.from(v, 'latin1'));
const f = (id: number, n: number): Buffer => {
  const b = Buffer.alloc(8);
  b.writeDoubleBE(n);
  return el(id, b);
};

function contenedor(
  chunks: Array<{ t: number; key: boolean; d: Buffer }>,
  w: number,
  h: number,
  ms: number,
): Buffer {
  const cabecera = el(
    0x1a45dfa3,
    ...[u(0x4286, 1), u(0x42f7, 1), u(0x42f2, 4), u(0x42f3, 8)],
    ...[s(0x4282, 'webm'), u(0x4287, 4), u(0x4285, 2)],
  );
  const info = el(
    0x1549a966,
    u(0x2ad7b1, 1_000_000),
    f(0x4489, ms),
    s(0x4d80, 'webm.ts'),
    s(0x5741, 'webm.ts'),
  );
  const pista = el(
    0x1654ae6b,
    el(
      0xae,
      ...[u(0xd7, 1), u(0x73c5, 1), u(0x9c, 0), u(0x83, 1), s(0x86, 'V_VP9')],
      el(0xe0, u(0xb0, w), u(0xba, h)),
    ),
  );
  // Un clúster por cuadro clave: los bloques llevan el tiempo relativo en 16 bits.
  const clusters: Buffer[] = [];
  const claves: Array<{ t: number; i: number }> = [];
  for (let i = 0; i < chunks.length;) {
    const t0 = chunks[i]!.t;
    claves.push({ t: t0, i: clusters.length });
    const b = [u(0xe7, t0)];
    do {
      const c = chunks[i]!;
      const cab = Buffer.alloc(4);
      cab.writeUInt8(0x81, 0);
      cab.writeInt16BE(c.t - t0, 1);
      cab.writeUInt8(c.key ? 0x80 : 0, 3);
      b.push(el(0xa3, cab, c.d));
      i++;
    } while (i < chunks.length && !chunks[i]!.key);
    clusters.push(el(0x1f43b675, ...b));
  }
  // Índice al final, para poder saltar por el vídeo.
  let pos = info.length + pista.length;
  const sitio = clusters.map((c) => {
    const p = pos;
    pos += c.length;
    return p;
  });
  const cues = el(
    0x1c53bb6b,
    ...claves.map((k) => el(0xbb, u(0xb3, k.t), el(0xb7, u(0xf7, 1), u(0xf1, sitio[k.i]!)))),
  );
  return Buffer.concat([cabecera, el(0x18538067, info, pista, ...clusters, cues)]);
}

/** Codifica los paneles lado a lado, cada uno a `alto` px, con su rótulo, a `fps` exactos. */
export async function ladoALadoWebm(
  browser: Browser,
  paneles: Panel[],
  destino: string,
  alto: number,
  fps = 60,
): Promise<void> {
  const page = await browser.newPage();
  // WebCodecs exige contexto seguro: localhost lo es, y las rutas las sirve Playwright.
  await page.route('http://localhost/**', (r) => {
    const m = /\/c\/(\d+)\/(\d+)$/.exec(r.request().url());
    return m
      ? r.fulfill({ body: readFileSync(paneles[+m[1]!]!.cuadros[+m[2]!]!), contentType: 'image/jpeg' })
      : r.fulfill({ body: '<!doctype html>', contentType: 'text/html' });
  });
  await page.goto('http://localhost/');
  const r = await page.evaluate(
    async ({ rotulos, n, alto, fps }) => {
      const img = async (p: number, i: number): Promise<ImageBitmap> =>
        createImageBitmap(await (await fetch(`/c/${p}/${i}`)).blob());
      const par = (x: number): number => Math.ceil(x / 2) * 2;
      const pri = await Promise.all(rotulos.map((_, p) => img(p, 0)));
      const an = pri.map((b) => par((b.width / b.height) * alto));
      const W = par(an.reduce((a, b) => a + b, 0) + 8 * (rotulos.length + 1));
      const H = par(alto + 42);
      const cv = new OffscreenCanvas(W, H);
      const g = cv.getContext('2d')!;
      const chunks: Array<{ t: number; key: boolean; d: string }> = [];
      let fallo: unknown = null;
      const enc = new VideoEncoder({
        output: (c) => {
          const b = new Uint8Array(c.byteLength);
          c.copyTo(b);
          let q = '';
          for (let i = 0; i < b.length; i += 8192) q += String.fromCharCode(...b.subarray(i, i + 8192));
          chunks.push({ t: Math.round(c.timestamp / 1000), key: c.type === 'key', d: btoa(q) });
        },
        error: (e) => {
          fallo = e;
        },
      });
      enc.configure({ codec: 'vp09.00.41.08', width: W, height: H, bitrate: 12_000_000, framerate: fps });
      for (let i = 0; i < n; i++) {
        const bs = await Promise.all(rotulos.map((_, p) => img(p, i)));
        g.fillStyle = '#333';
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#fff';
        g.font = '18px Consolas, monospace';
        let x = 8;
        bs.forEach((b, p) => {
          g.fillText(rotulos[p]!, x, 24);
          g.drawImage(b, x, 34, an[p]!, alto);
          x += an[p]! + 8;
          b.close();
        });
        const vf = new VideoFrame(cv, { timestamp: (i * 1e6) / fps, duration: 1e6 / fps });
        enc.encode(vf, { keyFrame: i % 60 === 0 });
        vf.close();
        if (enc.encodeQueueSize > 8) await new Promise((ok) => setTimeout(ok, 5));
      }
      await enc.flush();
      if (fallo) throw new Error(String(fallo));
      return { chunks, W, H };
    },
    {
      rotulos: paneles.map((p) => p.rotulo),
      n: Math.min(...paneles.map((p) => p.cuadros.length)),
      alto,
      fps,
    },
  );
  await page.close();
  const cs = r.chunks.map((c) => ({ t: c.t, key: c.key, d: Buffer.from(c.d, 'base64') }));
  writeFileSync(destino, contenedor(cs, r.W, r.H, (cs.length * 1000) / fps));
}

/** Abre el vídeo en el navegador y devuelve duración, tamaño y si llega a decodificar el final. */
export async function comprobarWebm(browser: Browser, ruta: string): Promise<string> {
  const page = await browser.newPage();
  await page.route('http://localhost/**', (r) =>
    r.request().url().endsWith('.webm')
      ? r.fulfill({ body: readFileSync(ruta), contentType: 'video/webm' })
      : r.fulfill({ body: '<!doctype html><video muted src="/v.webm"></video>', contentType: 'text/html' }),
  );
  await page.goto('http://localhost/');
  const r = await page.evaluate(async () => {
    const v = document.querySelector('video')!;
    if (v.readyState < 1)
      await new Promise((ok, ko) => {
        v.onloadedmetadata = ok;
        v.onerror = () => ko(new Error(v.error?.message ?? 'no se decodifica'));
      });
    v.playbackRate = 4;
    await v.play();
    await new Promise((ok) => (v.onended = ok));
    return `${v.duration.toFixed(2)} s, ${v.videoWidth}×${v.videoHeight}, ${v.getVideoPlaybackQuality().totalVideoFrames} cuadros vistos a ×4`;
  });
  await page.close();
  return r;
}
