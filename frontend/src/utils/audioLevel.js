const METER_FLOOR_DB = -60;
const METER_CEIL_DB = -10;

const timeBuffers = new WeakMap();

// Mức âm thanh hiện tại của analyser
function analyserDb(analyser) {
  let buffer = timeBuffers.get(analyser);
  if (!buffer) {
    buffer = new Float32Array(analyser.fftSize);
    timeBuffers.set(analyser, buffer);
  }
  analyser.getFloatTimeDomainData(buffer);
  let sum = 0;
  for (let i = 0; i < buffer.length; i += 1) sum += buffer[i] * buffer[i];
  return 10 * Math.log10(sum / buffer.length);
}

// Mức âm thanh 0..1 cho thanh đo
export function analyserLevel(analyser) {
  const db = analyserDb(analyser);
  if (!Number.isFinite(db)) return 0;
  return Math.min(1, Math.max(0, (db - METER_FLOOR_DB) / (METER_CEIL_DB - METER_FLOOR_DB)));
}
