// Распознаватель строк в отдельном потоке, чтобы камера и фигура не подтормаживали, пока он читает.
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
let ort, session;
async function file(url) {      // модель храним в кэше браузера: скачивается один раз
  let c = null;
  try { c = await caches.open('argeometry-ocr-1'); const r = await c.match(url); if (r) return r.arrayBuffer(); } catch {}
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  try { await c?.put(url, r.clone()); } catch {}
  return r.arrayBuffer();
}
onmessage = async ({ data: { id, op, x, W, H, base } }) => {
  try {
    if (op === 'load') {
      ort = await import(ORT + 'ort.wasm.bundle.min.mjs');
      ort.env.wasm.wasmPaths = ORT;
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      const [model, dict] = await Promise.all([file(base + 'rec.onnx'), file(base + 'dict.txt')]);
      session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      postMessage({ id, dict: new TextDecoder().decode(dict) });
    } else {
      const o = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, H, W]) });
      const y = o[session.outputNames[0]], p = new Float32Array(y.data);
      postMessage({ id, p, T: y.dims[1], C: y.dims[2] }, [p.buffer]);
    }
  } catch (e) { postMessage({ id, err: String(e?.message || e) }); }
};
