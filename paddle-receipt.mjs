// Client-only inference. All model and executable URLs are same-origin.
import { paddleRows } from './paddle-rows.mjs';
const base = new URL('./vendor/paddle/', import.meta.url);
let engine;
async function loadEngine() {
  const { PaddleOCR } = await import(new URL('sdk.mjs', base).href);
  return PaddleOCR.create({
    textDetectionModelName: 'PP-OCRv6_small_det',
    textRecognitionModelName: 'PP-OCRv6_small_rec',
    textDetectionModelAsset: { url: new URL('det.tar', base).href },
    textRecognitionModelAsset: { url: new URL('rec.tar', base).href },
    textDetectionBatchSize: 1, textRecognitionBatchSize: 1, worker: true,
    ortOptions: { backend: 'wasm', wasmPaths: base.href, numThreads: 1 },
  });
}
export async function readPaddle(file, progress) {
  progress?.('paddle-loading', 0);
  engine ??= loadEngine().catch((error) => { engine = undefined; throw error; });
  const ocr = await engine;
  progress?.('paddle-running', 0);
  const [result] = await ocr.predict(file, { textDetLimitSideLen: 1536, textDetLimitType: 'max', textDetMaxSideLimit: 2048 });
  return paddleRows(result?.items);
}
