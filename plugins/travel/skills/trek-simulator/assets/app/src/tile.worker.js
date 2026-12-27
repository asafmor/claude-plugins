// Fetches and decodes tile packs off the main thread.
const inflate = async buf =>
  new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
/** undo the 2-D delta: byte planes -> u16 -> running sums */
export function undelta(b, w, h, scale, offset) {
  const n = w * h,
    out = new Float32Array(n),
    prev = new Uint16Array(w);
  for (let y = 0, i = 0; y < h; y++) {
    let d = 0;
    for (let x = 0; x < w; x++, i++) {
      d = (d + b[i] + (b[i + n] << 8)) & 65535;
      prev[x] = (prev[x] + d) & 65535;
      out[i] = prev[x] * scale + offset;
    }
  }
  return out;
}
const N = 259,
  bmp = (b, o) => createImageBitmap(new Blob([b], { type: 'image/webp' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', ...o });
onmessage = async ({ data: { id, url, kind, st, lo } }) => {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status + ' ' + url);
    const buf = await r.arrayBuffer();
    if (kind === 'overview') {
      const h = undelta(await inflate(buf), 4096, 4096, st, lo);
      postMessage({ id, h }, [h.buffer]);
      return;
    }
    const hl = new DataView(buf).getUint32(0, true),
      m = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    let o = 4 + hl;
    const cut = n => {
      const v = new Uint8Array(buf, o, n);
      o += n;
      return v;
    };
    const cb = cut(m.c),
      ab = cut(m.a),
      hb = cut(m.h),
      sb = cut(m.s);
    const [col, aux, hz, sd] = await Promise.all([bmp(cb), bmp(ab), inflate(hb), m.s ? inflate(sb) : null]);
    // aux is four stacked 256^2 greyscale images -> one RGBA texture (vegetation, sky view, canopy, footpaths)
    const cv = new OffscreenCanvas(256, 1024),
      cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(aux, 0, 0);
    aux.close();
    const p = cx.getImageData(0, 0, 256, 1024).data,
      A = new Uint8Array(256 * 256 * 4),
      K = 65536 * 4;
    for (let i = 0; i < K; i += 4) {
      A[i] = p[i];
      A[i + 1] = p[i + K];
      A[i + 2] = p[i + 2 * K];
      A[i + 3] = p[i + 3 * K];
    }
    const h = undelta(hz, N, N, m.st, m.lo);
    postMessage({ id, m, col, aux: A, h, sdf: sd && new Int8Array(sd.buffer) }, [col, A.buffer, h.buffer, ...(sd ? [sd.buffer] : [])]);
  } catch (e) {
    postMessage({ id, err: String(e) });
  }
};
