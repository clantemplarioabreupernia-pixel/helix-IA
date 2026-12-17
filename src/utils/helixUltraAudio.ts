/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { P33_PHONEME_FORMANT_TABLE } from './helixCinemaPipeline';
import { HelixStudioArtifact } from './helixMediaStudio';
import { computeCauchySpectralTriple } from './helixPhysics';

export interface HelixUltraStereoWavResult {
  wavBytes: Uint8Array;
  sampleRate: number;
  channels: number;
  durationSec: number;
  byteLength: number;
  peakAmplitude: number;
  stereoCorrelation: number;
  cauchyDispersionIndices: [number, number, number];
}

export interface HelixLiveAudioSession {
  audioContext: AudioContext;
  mediaStream: MediaStream;
  stop: () => void;
}

/**
 * Síntesis Espacial Stereo 48 kHz de Ultra Calidad:
 * Combina frecuencias portadoras P₃₃, síntesis substractiva de formantes vocales (F1, F2, F3),
 * dispersión espectral de Cauchy (700 / 546.1 / 435.8 nm) entre canales L/R y retardo Haas de 0.35 ms.
 */
export function synthesizeHelixUltraStereoWav(
  artifact: HelixStudioArtifact,
  sampleRate = 48000,
): HelixUltraStereoWavResult {
  const channels = 2;
  const durationSec = Math.max(2, Math.min(8, artifact.durationSec));
  const numFrames = Math.floor(sampleRate * durationSec);
  const freqs = artifact.frequenciesHz.length > 0 ? artifact.frequenciesHz : [261.63, 392.44, 432.0];
  const primes = artifact.primes.length > 0 ? artifact.primes : [2, 7, 37];
  const cauchy = computeCauchySpectralTriple();
  const haasSamples = Math.max(8, Math.round(sampleRate * 0.00035)); // ~17 muestras @ 48 kHz

  const stepDur = durationSec / freqs.length;
  const leftBuf = new Float32Array(numFrames);
  const rightBuf = new Float32Array(numFrames);

  // Resonadores formánticos bicuadráticos simples para esculpir timbre orgánico cinematográfico
  let f1L = 0, f1LPrev = 0;
  let f2R = 0, f2RPrev = 0;
  let peak = 0;
  let dotLR = 0;
  let normL = 0;
  let normR = 0;

  for (let i = 0; i < numFrames; i++) {
    const t = i / sampleRate;
    const stepIdx = Math.min(freqs.length - 1, Math.floor(t / stepDur));
    const localT = t - stepIdx * stepDur;
    const f0 = freqs[stepIdx];
    const fNext = freqs[(stepIdx + 1) % freqs.length];
    const prime = primes[stepIdx % primes.length];
    const formant =
      P33_PHONEME_FORMANT_TABLE.find((entry) => entry.prime === prime) ??
      P33_PHONEME_FORMANT_TABLE[0];

    // Envolvente cinematográfica suave (cero clics)
    const atk = Math.min(1, localT / 0.055);
    const rel = Math.min(1, (stepDur - localT) / 0.11);
    const masterFade = Math.min(1, t / 0.04) * Math.min(1, (durationSec - t) / 0.12);
    const env = Math.max(0, atk * rel * masterFade);

    // Modulación de fase acoplada a dispersión óptica de Cauchy (rojo vs azul)
    const phaseDispL = (cauchy.nRed - 1.5) * 2.4 * Math.sin(2 * Math.PI * 0.45 * t);
    const phaseDispR = (cauchy.nBlue - 1.5) * 2.4 * Math.cos(2 * Math.PI * 0.45 * t);

    // Capas armónicas: sub-bajo cálido, fundamental, quinta justa y brillo Bessel/formante
    const sub = 0.28 * Math.sin(2 * Math.PI * (f0 * 0.5) * t);
    const fundL = 0.52 * Math.sin(2 * Math.PI * f0 * t + phaseDispL);
    const fundR = 0.52 * Math.sin(2 * Math.PI * f0 * t + phaseDispR);
    const fifthL = 0.26 * Math.sin(2 * Math.PI * (fNext * 0.75) * t + 0.35);
    const fifthR = 0.26 * Math.sin(2 * Math.PI * (fNext * 0.75) * t - 0.35);

    // Excitación formántica (F1/F2) modulada por el fonema AFI activo
    const formOscL = 0.18 * Math.sin(2 * Math.PI * formant.f1Hz * t) * Math.exp(-localT * 3.5);
    const formOscR = 0.15 * Math.sin(2 * Math.PI * formant.f2Hz * 0.5 * t) * Math.exp(-localT * 4.0);

    // Filtro resonante suave IIR de primer/segundo orden para redondez analógica
    const alpha1 = Math.min(0.45, (2 * Math.PI * Math.min(3600, formant.f1Hz * 1.4)) / sampleRate);
    const rawL = sub + fundL + fifthL + formOscL;
    f1L = f1L + alpha1 * (rawL - f1L);
    const shapedL = 0.72 * rawL + 0.28 * (f1L + f1LPrev) * 0.5;
    f1LPrev = f1L;

    const alpha2 = Math.min(0.45, (2 * Math.PI * Math.min(5400, formant.f2Hz * 1.2)) / sampleRate);
    const rawR = sub + fundR + fifthR + formOscR;
    f2R = f2R + alpha2 * (rawR - f2R);
    const shapedR = 0.72 * rawR + 0.28 * (f2R + f2RPrev) * 0.5;
    f2RPrev = f2R;

    // Limitador suave analógico (tanh)
    const outL = Math.tanh(shapedL * env * 0.92) * 0.89;
    const outR = Math.tanh(shapedR * env * 0.92) * 0.89;

    leftBuf[i] = outL;
    // Efecto Haas microespacial en canal derecho
    const delayedIdx = Math.max(0, i - haasSamples);
    rightBuf[i] = 0.86 * outR + 0.14 * rightBuf[delayedIdx];

    peak = Math.max(peak, Math.abs(leftBuf[i]), Math.abs(rightBuf[i]));
    dotLR += leftBuf[i] * rightBuf[i];
    normL += leftBuf[i] * leftBuf[i];
    normR += rightBuf[i] * rightBuf[i];
  }

  const pcm = new Int16Array(numFrames * channels);
  for (let i = 0; i < numFrames; i++) {
    pcm[i * 2] = Math.round(Math.max(-1, Math.min(1, leftBuf[i])) * 32767);
    pcm[i * 2 + 1] = Math.round(Math.max(-1, Math.min(1, rightBuf[i])) * 32767);
  }

  const headerBytes = 44;
  const dataBytes = pcm.byteLength;
  const wav = new Uint8Array(headerBytes + dataBytes);
  const view = new DataView(wav.buffer);

  const writeStr = (offset: number, s: string) => {
    for (let j = 0; j < s.length; j++) wav[offset + j] = s.charCodeAt(j);
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true); // Estéreo
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  wav.set(new Uint8Array(pcm.buffer), headerBytes);

  const denom = Math.sqrt(normL * normR) || 1;
  const stereoCorrelation = Number((dotLR / denom).toFixed(4));

  return {
    wavBytes: wav,
    sampleRate,
    channels,
    durationSec,
    byteLength: wav.byteLength,
    peakAmplitude: Number(peak.toFixed(3)),
    stereoCorrelation,
    cauchyDispersionIndices: [cauchy.nRed, cauchy.nGreen, cauchy.nBlue],
  };
}

/**
 * Crea un grafo de audio espacial Web Audio API en tiempo real (48 kHz) con destino
 * `MediaStreamAudioDestinationNode` listo para mezclarse directamente con video WebGL2.
 */
export function createHelixLiveAudioSession(
  artifact: HelixStudioArtifact,
  options?: { muteSpeakers?: boolean },
): HelixLiveAudioSession | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;

  const ctx = new AudioCtor({ sampleRate: 48000 });
  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.28;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -12;
  compressor.knee.value = 18;
  compressor.ratio.value = 6;

  const dest = ctx.createMediaStreamDestination();
  masterGain.connect(compressor);
  compressor.connect(dest);
  if (!options?.muteSpeakers) {
    compressor.connect(ctx.destination);
  }

  const freqs = (artifact.frequenciesHz.length > 0 ? artifact.frequenciesHz : [432, 528, 648]).slice(0, 4);
  const nodesToStop: OscillatorNode[] = [];

  freqs.forEach((hz, idx) => {
    const osc = ctx.createOscillator();
    const pan = ctx.createStereoPanner();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
    osc.frequency.value = hz;
    pan.pan.value = freqs.length > 1 ? -0.65 + (idx / (freqs.length - 1)) * 1.3 : 0;

    filter.type = 'bandpass';
    filter.frequency.value = Math.min(3600, hz * 1.6);
    filter.Q.value = 2.4;

    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.24 / freqs.length, ctx.currentTime + 0.14);

    osc.connect(filter);
    filter.connect(pan);
    pan.connect(gain);
    gain.connect(masterGain);
    osc.start();
    nodesToStop.push(osc);
  });

  return {
    audioContext: ctx,
    mediaStream: dest.stream,
    stop: () => {
      nodesToStop.forEach((o) => {
        try {
          o.stop();
        } catch {
          // Ignore already stopped
        }
      });
      ctx.close().catch(() => undefined);
    },
  };
}
