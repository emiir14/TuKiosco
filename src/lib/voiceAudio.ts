export const TARGET_SAMPLE_RATE = 16000;
export const MAX_RECORDING_SECONDS = 180; // 3 minutos
export const MIN_ACTIVE_AUDIO_SECONDS = 0.6; // Evita gastar mínimo de 10s en toques accidentales
export const DEFAULT_MAX_CHUNK_SECONDS = 120; // 2 minutos
export const DEFAULT_MAX_CHUNK_BYTES = 3_800_000; // 3.8 MB (< 4.5 MB proxy limit)

export interface AudioChunkPayload {
  wavBlob: Blob;
  durationSeconds: number;
  byteSize: number;
  startOffsetSeconds: number;
}

export interface PreprocessAudioResult {
  chunks: AudioChunkPayload[];
  totalDurationSeconds: number;
  trimmedDurationSeconds: number;
  isSilentOrMuted: boolean;
  isTooShort?: boolean;
  peakDbfs: number;
}

export function computeRms(samples: Float32Array, start = 0, end = samples.length): number {
  const len = Math.max(0, Math.min(end, samples.length) - Math.max(0, start));
  if (len === 0) return 0;
  let sumSq = 0;
  const s = Math.max(0, start);
  const e = Math.min(samples.length, end);
  for (let i = s; i < e; i++) {
    const v = samples[i];
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / len);
}

export function linearToDbfs(amp: number): number {
  if (amp <= 1e-7) return -120;
  return 20 * Math.log10(amp);
}

export function dbfsToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Normalize peak gain to ~-1 dBFS (~0.89125). Caps max gain at 16x (~24 dB)
 * so silent recordings don't amplify ambient hiss into clipping.
 */
export function normalizeGainMinus1Dbfs(samples: Float32Array): {
  normalized: Float32Array;
  peakBeforeDbfs: number;
  gainApplied: number;
} {
  let maxPeak = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > maxPeak) maxPeak = abs;
  }
  const peakBeforeDbfs = linearToDbfs(maxPeak);
  const out = new Float32Array(samples.length);
  if (maxPeak < 1e-5) {
    out.set(samples);
    return { normalized: out, peakBeforeDbfs, gainApplied: 1 };
  }

  const targetPeak = dbfsToLinear(-1); // ~0.89125
  const rawGain = targetPeak / maxPeak;
  const gain = Math.min(16, Math.max(0.2, rawGain));

  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] * gain;
    out[i] = v > 0.99 ? 0.99 : v < -0.99 ? -0.99 : v;
  }

  return { normalized: out, peakBeforeDbfs, gainApplied: gain };
}

/**
 * Trim leading/trailing silence using 20ms RMS windows calibrated from local noise floor + ~6 dB,
 * preserving 0.2s margin at both edges.
 */
export function trimSilenceDynamicRms(
  samples: Float32Array,
  sampleRate: number = TARGET_SAMPLE_RATE,
  options: { marginSeconds?: number; marginAboveFloorDb?: number; windowMs?: number } = {}
): {
  trimmed: Float32Array;
  isSilent: boolean;
  noiseFloorDb: number;
  thresholdDb: number;
} {
  if (samples.length === 0) {
    return {
      trimmed: new Float32Array(0),
      isSilent: true,
      noiseFloorDb: -120,
      thresholdDb: -114,
    };
  }

  const windowMs = options.windowMs ?? 20;
  const marginAboveFloorDb = options.marginAboveFloorDb ?? 6;
  const marginSeconds = options.marginSeconds ?? 0.35;
  const winLen = Math.max(1, Math.round((sampleRate * windowMs) / 1000));
  const windowCount = Math.max(1, Math.floor(samples.length / winLen));

  const rmsDbWindows: number[] = [];
  for (let w = 0; w < windowCount; w++) {
    const start = w * winLen;
    const end = Math.min(samples.length, start + winLen);
    rmsDbWindows.push(linearToDbfs(computeRms(samples, start, end)));
  }

  const sortedDbs = [...rmsDbWindows].sort((a, b) => a - b);
  const floorIdx = Math.max(0, Math.floor(sortedDbs.length * 0.2) - 1);
  const noiseFloorDb = sortedDbs[floorIdx] ?? -70;
  const maxDb = sortedDbs[sortedDbs.length - 1] ?? -120;

  // Guard if entire recording is nearly digital dead air
  if (maxDb < -52) {
    return {
      trimmed: new Float32Array(0),
      isSilent: true,
      noiseFloorDb,
      thresholdDb: noiseFloorDb + marginAboveFloorDb,
    };
  }

  const thresholdDb = Math.max(-50, noiseFloorDb + marginAboveFloorDb);
  let firstActiveWin = -1;
  let lastActiveWin = -1;

  for (let w = 0; w < rmsDbWindows.length; w++) {
    if (rmsDbWindows[w] >= thresholdDb) {
      if (firstActiveWin === -1) firstActiveWin = w;
      lastActiveWin = w;
    }
  }

  if (firstActiveWin === -1) {
    return {
      trimmed: new Float32Array(0),
      isSilent: true,
      noiseFloorDb,
      thresholdDb,
    };
  }

  const padSamples = Math.round(marginSeconds * sampleRate);
  const startSample = Math.max(0, firstActiveWin * winLen - padSamples);
  const endSample = Math.min(samples.length, (lastActiveWin + 1) * winLen + padSamples);

  return {
    trimmed: samples.slice(startSample, endSample),
    isSilent: false,
    noiseFloorDb,
    thresholdDb,
  };
}

/**
 * Splits Float32 audio into contiguous chunks <= maxSeconds & <= maxBytes (including 44B WAV header).
 * Cuts at the lowest-energy 20ms RMS window within ±5 seconds of the target boundary.
 */
export function splitAudioAtLowestEnergy(
  samples: Float32Array,
  sampleRate: number = TARGET_SAMPLE_RATE,
  maxSeconds: number = DEFAULT_MAX_CHUNK_SECONDS,
  maxBytes: number = DEFAULT_MAX_CHUNK_BYTES
): Array<{ samples: Float32Array; startOffsetSeconds: number; durationSeconds: number }> {
  if (samples.length === 0) return [];

  // PCM 16-bit mono: 2 bytes/sample + 44 byte WAV header
  const maxSamplesByBytes = Math.max(sampleRate * 5, Math.floor((maxBytes - 44) / 2));
  const maxSamplesByDuration = Math.max(sampleRate * 5, Math.floor(maxSeconds * sampleRate));
  const limitSamples = Math.min(maxSamplesByBytes, maxSamplesByDuration);

  if (samples.length <= limitSamples) {
    return [
      {
        samples,
        startOffsetSeconds: 0,
        durationSeconds: samples.length / sampleRate,
      },
    ];
  }

  const searchRadius = Math.round(5 * sampleRate); // ±5s
  const winLen = Math.max(1, Math.round(0.02 * sampleRate)); // 20ms
  const chunks: Array<{
    samples: Float32Array;
    startOffsetSeconds: number;
    durationSeconds: number;
  }> = [];

  let cursor = 0;
  while (cursor < samples.length) {
    const remaining = samples.length - cursor;
    if (remaining <= limitSamples) {
      chunks.push({
        samples: samples.slice(cursor),
        startOffsetSeconds: cursor / sampleRate,
        durationSeconds: remaining / sampleRate,
      });
      break;
    }

    const targetEnd = cursor + limitSamples;
    const windowStart = Math.max(cursor + Math.floor(limitSamples * 0.5), targetEnd - searchRadius);
    const windowEnd = Math.min(samples.length - winLen, targetEnd); // never exceed max chunk size

    let bestCut = targetEnd;
    let bestRms = Number.POSITIVE_INFINITY;

    for (let pos = windowStart; pos <= windowEnd; pos += winLen) {
      const r = computeRms(samples, pos, pos + winLen);
      if (r < bestRms) {
        bestRms = r;
        bestCut = pos + Math.floor(winLen / 2);
      }
    }

    bestCut = Math.max(cursor + winLen, Math.min(targetEnd, bestCut));
    chunks.push({
      samples: samples.slice(cursor, bestCut),
      startOffsetSeconds: cursor / sampleRate,
      durationSeconds: (bestCut - cursor) / sampleRate,
    });
    cursor = bestCut;
  }

  return chunks;
}

export function encodeWav16kMono(
  samples: Float32Array,
  sampleRate: number = TARGET_SAMPLE_RATE
): ArrayBuffer {
  const byteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + byteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + byteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, byteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

export function downsampleTo16kMono(
  inputSamples: Float32Array,
  inputRate: number
): Float32Array {
  if (inputRate === TARGET_SAMPLE_RATE) {
    return inputSamples;
  }
  const ratio = inputRate / TARGET_SAMPLE_RATE;
  const outLength = Math.max(1, Math.round(inputSamples.length / ratio));
  const out = new Float32Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(inputSamples.length, Math.floor((i + 1) * ratio));
    if (end <= start) {
      out[i] = inputSamples[Math.min(inputSamples.length - 1, start)] || 0;
    } else {
      let acc = 0;
      for (let j = start; j < end; j++) acc += inputSamples[j];
      out[i] = acc / (end - start);
    }
  }
  return out;
}

export async function decodeAndPreprocessBlob(
  blob: Blob,
  options: { maxChunkSeconds?: number; maxChunkBytes?: number } = {}
): Promise<PreprocessAudioResult> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();

  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const totalDurationSeconds = decoded.duration;

    // Mix down to mono Float32
    const channelCount = decoded.numberOfChannels;
    const mono = new Float32Array(decoded.length);
    for (let ch = 0; ch < channelCount; ch++) {
      const chData = decoded.getChannelData(ch);
      for (let i = 0; i < decoded.length; i++) {
        mono[i] += chData[i] / channelCount;
      }
    }

    const resampled = downsampleTo16kMono(mono, decoded.sampleRate);
    const { normalized, peakBeforeDbfs } = normalizeGainMinus1Dbfs(resampled);
    const { trimmed, isSilent } = trimSilenceDynamicRms(normalized, TARGET_SAMPLE_RATE);

    if (isSilent || trimmed.length === 0) {
      return {
        chunks: [],
        totalDurationSeconds,
        trimmedDurationSeconds: 0,
        isSilentOrMuted: true,
        isTooShort: false,
        peakDbfs: peakBeforeDbfs,
      };
    }

    const trimmedDurationSeconds = trimmed.length / TARGET_SAMPLE_RATE;
    if (trimmedDurationSeconds < MIN_ACTIVE_AUDIO_SECONDS) {
      return {
        chunks: [],
        totalDurationSeconds,
        trimmedDurationSeconds,
        isSilentOrMuted: false,
        isTooShort: true,
        peakDbfs: peakBeforeDbfs,
      };
    }

    const rawChunks = splitAudioAtLowestEnergy(
      trimmed,
      TARGET_SAMPLE_RATE,
      options.maxChunkSeconds ?? DEFAULT_MAX_CHUNK_SECONDS,
      options.maxChunkBytes ?? DEFAULT_MAX_CHUNK_BYTES
    );

    const chunks: AudioChunkPayload[] = rawChunks.map((c) => {
      const wavBuf = encodeWav16kMono(c.samples, TARGET_SAMPLE_RATE);
      const wavBlob = new Blob([wavBuf], { type: 'audio/wav' });
      return {
        wavBlob,
        durationSeconds: c.durationSeconds,
        byteSize: wavBlob.size,
        startOffsetSeconds: c.startOffsetSeconds,
      };
    });

    return {
      chunks,
      totalDurationSeconds,
      trimmedDurationSeconds: trimmed.length / TARGET_SAMPLE_RATE,
      isSilentOrMuted: false,
      peakDbfs: peakBeforeDbfs,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function playEndCaptureFeedback(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(40);
    }
  } catch {
    // ignore vibration restriction
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.13);
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 220);
  } catch {
    // ignore autoplay restriction
  }
}
