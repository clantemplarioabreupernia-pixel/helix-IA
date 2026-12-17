/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MutableRefObject, useEffect, useRef, useState } from 'react';
import { InteractiveProjectSpec } from '../utils/helixArchitectEngine';
import { HelixStudioArtifact } from '../utils/helixMediaStudio';
import { LocalMediaPayload } from '../utils/helixModelIngestor';
import { playFrequencySequence } from '../utils/audio';
import { HelixCinema6DViewport } from './HelixCinema6DViewport';

interface HelixInteractiveProjectStageProps {
  projectSpec: InteractiveProjectSpec;
  artifact: HelixStudioArtifact;
  isPlaying: boolean;
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  activeMediaPayload?: LocalMediaPayload | null;
  onTimeSample?: (tSec: number) => void;
}

interface OrbitBody {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  color: string;
  trail: { x: number; y: number }[];
}

interface KineticOrb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
}

interface WaveSource {
  x: number;
  y: number;
  freqHz: number;
  phase: number;
}

export function HelixInteractiveProjectStage({
  projectSpec,
  artifact,
  isPlaying,
  canvasRef,
  activeMediaPayload,
  onTimeSample,
}: HelixInteractiveProjectStageProps) {
  const [probeCoords, setProbeCoords] = useState<{ x: number; y: number } | null>(null);
  const [simTimeSec, setSimTimeSec] = useState(0);
  const [hudMetric, setHudMetric] = useState<string>('');
  const [activeNoteIdx, setActiveNoteIdx] = useState<number | null>(null);

  const use3dCinemaStage =
    projectSpec.kind === 'cinema_6d' ||
    Boolean(
      activeMediaPayload &&
        (activeMediaPayload.kind === 'model3d' ||
          activeMediaPayload.kind === 'image' ||
          activeMediaPayload.kind === 'video'),
    );

  // Mutable simulation states inside refs for smooth 60 FPS loop without React churn
  const orbitsRef = useRef<OrbitBody[]>([]);
  const gameRef = useRef<{
    paddleX: number;
    paddleY: number;
    orbs: KineticOrb[];
    score: number;
    collisions: number;
  }>({
    paddleX: 400,
    paddleY: 360,
    orbs: [],
    score: 0,
    collisions: 0,
  });
  const pidRef = useRef<{
    setpoint: number;
    y: number;
    integral: number;
    prevErr: number;
    historyY: number[];
    historySp: number[];
    historyU: number[];
  }>({
    setpoint: 0.68,
    y: 0.2,
    integral: 0,
    prevErr: 0,
    historyY: [],
    historySp: [],
    historyU: [],
  });
  const waveSourcesRef = useRef<WaveSource[]>([]);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 400,
    y: 210,
    active: false,
  });

  // Reset physics/simulation state when project changes
  useEffect(() => {
    const colors = artifact.colorsHex.length > 0 ? artifact.colorsHex : ['#06b6d4', '#38bdf8', '#f59e0b'];
    const count = Math.max(4, Math.min(8, artifact.primes.length + 2));

    orbitsRef.current = Array.from({ length: count }, (_, idx) => {
      const r = 75 + idx * 24;
      const angle = (idx * Math.PI * 2) / count;
      const speed = Math.sqrt(185000 / r);
      return {
        x: Math.cos(angle) * r,
        y: Math.sin(angle) * r * 0.72,
        z: Math.sin(angle * 2) * 38,
        vx: -Math.sin(angle) * speed,
        vy: Math.cos(angle) * speed * 0.72,
        vz: Math.cos(angle * 2) * 14,
        color: colors[idx % colors.length],
        trail: [],
      };
    });

    gameRef.current = {
      paddleX: 400,
      paddleY: 356,
      orbs: Array.from({ length: 6 }, (_, idx) => ({
        x: 110 + idx * 115,
        y: 70 + (idx % 3) * 55,
        vx: (idx % 2 === 0 ? 1 : -1) * (115 + idx * 18),
        vy: 130 + idx * 16,
        r: 9 + (idx % 3) * 2,
        color: colors[idx % colors.length],
      })),
      score: 0,
      collisions: 0,
    };

    pidRef.current = {
      setpoint: 0.68,
      y: 0.18,
      integral: 0,
      prevErr: 0,
      historyY: Array.from({ length: 140 }, () => 0.18),
      historySp: Array.from({ length: 140 }, () => 0.68),
      historyU: Array.from({ length: 140 }, () => 0),
    };

    waveSourcesRef.current = [
      { x: 290, y: 210, freqHz: projectSpec.parameters.baseFreqHz, phase: 0 },
      { x: 510, y: 210, freqHz: artifact.frequenciesHz[1] ?? projectSpec.parameters.baseFreqHz * 1.25, phase: Math.PI / 3 },
    ];
  }, [projectSpec, artifact]);

  // Main animation loop tailored to projectSpec.kind (2D interactive domains)
  useEffect(() => {
    if (use3dCinemaStage) return;
    let rafId = 0;
    let disposed = false;
    let lastTs = performance.now();
    let elapsed = 0;

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.033, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;
      if (isPlaying) elapsed += dt;

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.fillStyle = '#05070C';
          ctx.fillRect(0, 0, w, h);

          // Subtle calibrated scientific grid
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
          ctx.lineWidth = 1;
          for (let gx = 40; gx < w; gx += 40) {
            ctx.beginPath();
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, h);
            ctx.stroke();
          }
          for (let gy = 40; gy < h; gy += 40) {
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.lineTo(w, gy);
            ctx.stroke();
          }

          if (projectSpec.kind === 'audio_synth') {
            const freqs = artifact.frequenciesHz.slice(0, 6);
            const activeFreq =
              activeNoteIdx !== null && freqs[activeNoteIdx]
                ? freqs[activeNoteIdx]
                : projectSpec.parameters.baseFreqHz;

            // Oscilloscope waveform
            ctx.strokeStyle = '#06b6d4';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            for (let x = 0; x < w; x += 2) {
              const tNorm = x / w;
              let ySum = 0;
              for (let k = 0; k < freqs.length; k++) {
                const boost = activeNoteIdx === k ? 1.8 : 0.75;
                ySum +=
                  boost *
                  Math.sin(
                    2 * Math.PI * (freqs[k] / 85) * tNorm + elapsed * (4 + k * 0.9),
                  );
              }
              const py = h * 0.44 + (ySum / Math.max(1, freqs.length)) * 78;
              if (x === 0) ctx.moveTo(x, py);
              else ctx.lineTo(x, py);
            }
            ctx.stroke();

            // Harmonic spectrum bars at bottom
            const barW = (w - 120) / Math.max(1, freqs.length);
            freqs.forEach((f, idx) => {
              const mag =
                0.35 +
                0.55 * Math.abs(Math.sin(elapsed * 2.5 + idx * 0.8)) +
                (activeNoteIdx === idx ? 0.35 : 0);
              const bh = Math.min(115, mag * 88);
              const bx = 60 + idx * barW + 8;
              const by = h - 38 - bh;
              ctx.fillStyle = activeNoteIdx === idx ? '#22d3ee' : 'rgba(6, 182, 212, 0.45)';
              ctx.fillRect(bx, by, barW - 16, bh);
              ctx.fillStyle = '#94a3b8';
              ctx.font = '11px JetBrains Mono, monospace';
              ctx.fillText(`${Math.round(f)}Hz`, bx + 4, h - 18);
            });

            setHudMetric(`f₀=${Math.round(activeFreq)} Hz · ${freqs.length} armónicos P₃₃`);
          } else if (projectSpec.kind === 'orbital_3d') {
            const cx = w / 2;
            const cy = h / 2;
            const mu = 195000;

            // Central Cauchy-bounded attractor
            ctx.beginPath();
            ctx.arc(cx, cy, 18, 0, Math.PI * 2);
            ctx.fillStyle = '#06b6d4';
            ctx.fill();
            ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
            ctx.beginPath();
            ctx.arc(cx, cy, 34, 0, Math.PI * 2);
            ctx.stroke();

            let totalKe = 0;
            for (const body of orbitsRef.current) {
              if (isPlaying) {
                const r2 = body.x * body.x + body.y * body.y + body.z * body.z + 220;
                const r = Math.sqrt(r2);
                const acc = -mu / (r2 * r);
                body.vx += body.x * acc * dt;
                body.vy += body.y * acc * dt;
                body.vz += body.z * acc * dt;
                body.x += body.vx * dt;
                body.y += body.vy * dt;
                body.z += body.vz * dt;
                body.trail.push({ x: cx + body.x, y: cy + body.y - body.z * 0.25 });
                if (body.trail.length > 55) body.trail.shift();
              }
              totalKe += 0.5 * (body.vx * body.vx + body.vy * body.vy);

              if (body.trail.length > 1) {
                ctx.strokeStyle = body.color;
                ctx.globalAlpha = 0.55;
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                body.trail.forEach((pt, idx) => {
                  if (idx === 0) ctx.moveTo(pt.x, pt.y);
                  else ctx.lineTo(pt.x, pt.y);
                });
                ctx.stroke();
                ctx.globalAlpha = 1;
              }

              const scale = Math.max(0.55, 1 + body.z / 260);
              ctx.beginPath();
              ctx.arc(cx + body.x, cy + body.y - body.z * 0.25, 5.5 * scale, 0, Math.PI * 2);
              ctx.fillStyle = body.color;
              ctx.fill();
            }

            setHudMetric(`${orbitsRef.current.length} cuerpos · E_c=${Math.round(totalKe)} (Q16)`);
          } else if (projectSpec.kind === 'physics_game') {
            const g = gameRef.current;
            if (pointerRef.current.active) {
              g.paddleX += (pointerRef.current.x - g.paddleX) * 0.28;
            }
            const paddleW = 112;
            const paddleH = 12;
            const px = Math.max(paddleW / 2 + 8, Math.min(w - paddleW / 2 - 8, g.paddleX));
            const py = g.paddleY;

            // Deflector paddle
            ctx.fillStyle = '#06b6d4';
            ctx.fillRect(px - paddleW / 2, py - paddleH / 2, paddleW, paddleH);

            for (const orb of g.orbs) {
              if (isPlaying) {
                orb.x += orb.vx * dt;
                orb.y += orb.vy * dt;
                if (orb.x - orb.r < 6 || orb.x + orb.r > w - 6) orb.vx = -orb.vx;
                if (orb.y - orb.r < 6) orb.vy = Math.abs(orb.vy);
                if (
                  orb.vy > 0 &&
                  orb.y + orb.r >= py - paddleH / 2 &&
                  orb.y - orb.r <= py + paddleH / 2 &&
                  orb.x >= px - paddleW / 2 - 6 &&
                  orb.x <= px + paddleW / 2 + 6
                ) {
                  orb.vy = -Math.abs(orb.vy) * 1.015;
                  orb.vx += (orb.x - px) * 2.2;
                  g.score += 10;
                  g.collisions += 1;
                }
                if (orb.y - orb.r > h) {
                  orb.y = 26;
                  orb.vy = Math.abs(orb.vy) * 0.92;
                }
              }

              ctx.beginPath();
              ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
              ctx.fillStyle = orb.color;
              ctx.fill();
            }

            ctx.fillStyle = '#e2e8f0';
            ctx.font = '12px JetBrains Mono, monospace';
            ctx.fillText(`SCORE ${g.score} · IMPACTOS ${g.collisions}`, 18, 26);
            setHudMetric(`Puntaje=${g.score} · Colisiones=${g.collisions}`);
          } else if (projectSpec.kind === 'embedded_pid') {
            const pid = pidRef.current;
            if (isPlaying) {
              const kp = 2.6;
              const ki = 0.85;
              const kd = 0.32;
              const err = pid.setpoint - pid.y;
              pid.integral = Math.max(-1.5, Math.min(1.5, pid.integral + err * dt));
              const deriv = (err - pid.prevErr) / dt;
              const u = Math.max(-2.5, Math.min(2.5, kp * err + ki * pid.integral + kd * deriv));
              pid.prevErr = err;
              // First-order + damping plant in Q16.16 spirit
              pid.y += (u - 0.85 * pid.y) * dt * 1.8;

              pid.historyY.push(Math.max(0.02, Math.min(0.98, pid.y)));
              pid.historySp.push(pid.setpoint);
              pid.historyU.push(u);
              if (pid.historyY.length > 160) {
                pid.historyY.shift();
                pid.historySp.shift();
                pid.historyU.shift();
              }
            }

            // Plot Setpoint dashed
            ctx.strokeStyle = '#f59e0b';
            ctx.setLineDash([5, 5]);
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            pid.historySp.forEach((sp, idx) => {
              const x = (idx / Math.max(1, pid.historySp.length - 1)) * (w - 40) + 20;
              const y = h - 30 - sp * (h - 70);
              if (idx === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            });
            ctx.stroke();
            ctx.setLineDash([]);

            // Plot Plant response
            ctx.strokeStyle = '#06b6d4';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            pid.historyY.forEach((yv, idx) => {
              const x = (idx / Math.max(1, pid.historyY.length - 1)) * (w - 40) + 20;
              const y = h - 30 - yv * (h - 70);
              if (idx === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            });
            ctx.stroke();

            const errPct = Math.abs(pid.setpoint - pid.y) * 100;
            const yQ16 = Math.round(pid.y * 65536);
            setHudMetric(`Ref=${pid.setpoint.toFixed(2)} · Salida=${pid.y.toFixed(3)} (Q16=${yQ16}) · Err=${errPct.toFixed(1)}%`);
          } else if (projectSpec.kind === 'chemistry_wave') {
            const sources = waveSourcesRef.current;
            const step = 10;
            for (let py = 0; py < h; py += step) {
              for (let px = 0; px < w; px += step) {
                let amp = 0;
                for (const s of sources) {
                  const dist = Math.hypot(px - s.x, py - s.y);
                  const k = (s.freqHz / 432) * 0.095;
                  amp += Math.sin(dist * k - elapsed * 6.5 + s.phase) / (1 + dist * 0.004);
                }
                const norm = Math.max(0, Math.min(1, 0.5 + amp * 0.36));
                const g = Math.round(45 + norm * 165);
                const b = Math.round(90 + norm * 165);
                ctx.fillStyle = `rgb(6, ${g}, ${b})`;
                ctx.fillRect(px, py, step, step);
              }
            }
            for (const s of sources) {
              ctx.beginPath();
              ctx.arc(s.x, s.y, 6, 0, Math.PI * 2);
              ctx.fillStyle = '#f8fafc';
              ctx.fill();
            }
            setHudMetric(`${sources.length} fuentes coherentes · Splitting Trotter–Suzuki`);
          } else {
            // general_kernel: Unified phase attractor with pointer perturbation
            const cx = w / 2;
            const cy = h / 2;
            const pts = projectSpec.parameters.particleCount;
            for (let i = 0; i < pts; i++) {
              const baseAngle = (i * 2.399963) + elapsed * (0.45 + (i % 5) * 0.12);
              const radius = 38 + ((i * 19) % 145) + Math.sin(elapsed * 2 + i) * 14;
              const px =
                cx +
                Math.cos(baseAngle) * radius +
                (pointerRef.current.active ? (pointerRef.current.x - cx) * 0.12 : 0);
              const py =
                cy +
                Math.sin(baseAngle * 1.15) * radius * 0.78 +
                (pointerRef.current.active ? (pointerRef.current.y - cy) * 0.12 : 0);

              ctx.beginPath();
              ctx.arc(px, py, 3.5 + (i % 3), 0, Math.PI * 2);
              ctx.fillStyle =
                artifact.colorsHex[i % artifact.colorsHex.length] || '#06b6d4';
              ctx.fill();
            }
            setHudMetric(`${pts} nodos Ω_TOTAL · P₃₃=[${artifact.primes.join(',')}]`);
          }
        }
      }

      if (isPlaying) {
        setSimTimeSec(elapsed);
        if (onTimeSample) onTimeSample(elapsed);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
    };
  }, [projectSpec, artifact, isPlaying, canvasRef, onTimeSample, activeNoteIdx, use3dCinemaStage]);

  if (use3dCinemaStage) {
    return (
      <HelixCinema6DViewport
        projectSpec={projectSpec}
        artifact={artifact}
        isPlaying={isPlaying}
        canvasRef={canvasRef}
        activeMediaPayload={activeMediaPayload}
        onTimeSample={onTimeSample}
      />
    );
  }

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 800;
    const y = ((e.clientY - rect.top) / rect.height) * 420;

    if (projectSpec.kind === 'orbital_3d') {
      const dx = x - 400;
      const dy = y - 210;
      const dist = Math.max(36, Math.hypot(dx, dy));
      const speed = Math.sqrt(185000 / dist);
      orbitsRef.current.push({
        x: dx,
        y: dy,
        z: 12,
        vx: (-dy / dist) * speed,
        vy: (dx / dist) * speed,
        vz: 8,
        color: '#22d3ee',
        trail: [],
      });
      if (orbitsRef.current.length > 14) orbitsRef.current.shift();
    } else if (projectSpec.kind === 'embedded_pid') {
      const sp = Math.max(0.1, Math.min(0.92, (420 - 30 - y) / (420 - 70)));
      pidRef.current.setpoint = sp;
    } else if (projectSpec.kind === 'chemistry_wave') {
      waveSourcesRef.current.push({
        x,
        y,
        freqHz: projectSpec.parameters.baseFreqHz,
        phase: simTimeSec,
      });
      if (waveSourcesRef.current.length > 6) waveSourcesRef.current.shift();
    } else if (projectSpec.kind === 'audio_synth') {
      const idx = Math.floor((x / 800) * Math.min(6, artifact.frequenciesHz.length));
      const f = artifact.frequenciesHz[idx] ?? projectSpec.parameters.baseFreqHz;
      setActiveNoteIdx(idx);
      playFrequencySequence([f], 0.25);
    }
  };

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-lg border border-slate-800 bg-[#05070C]">
        <canvas
          ref={canvasRef}
          width={800}
          height={420}
          onClick={handleCanvasClick}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const x = Math.round(((e.clientX - rect.left) / rect.width) * 800);
            const y = Math.round(((e.clientY - rect.top) / rect.height) * 420);
            pointerRef.current = { x, y, active: true };
            setProbeCoords({ x, y });
          }}
          onMouseLeave={() => {
            pointerRef.current.active = false;
            setProbeCoords(null);
          }}
          className="block aspect-video w-full cursor-crosshair"
        />

        <div className="pointer-events-none absolute left-3 top-3 rounded border border-slate-700/80 bg-[#07090E]/85 px-2.5 py-1 font-mono text-[11px] text-slate-200 tabular-nums">
          {hudMetric}
        </div>

        {probeCoords && (
          <div className="pointer-events-none absolute right-3 top-3 rounded border border-slate-700/80 bg-[#07090E]/85 px-2.5 py-1 font-mono text-[11px] text-cyan-300 tabular-nums">
            x={probeCoords.x} · y={probeCoords.y} · t={simTimeSec.toFixed(2)} s
          </div>
        )}
      </div>

      {/* Teclado interactivo cuando el proyecto creado es de síntesis acústica */}
      {projectSpec.kind === 'audio_synth' && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {artifact.frequenciesHz.slice(0, 6).map((freq, idx) => (
            <button
              key={`${freq}-${idx}`}
              type="button"
              onClick={() => {
                setActiveNoteIdx(idx);
                playFrequencySequence([freq], 0.35);
              }}
              className={`rounded-md border px-2.5 py-2 text-center font-mono text-xs transition-colors tabular-nums ${
                activeNoteIdx === idx
                  ? 'border-cyan-400 bg-cyan-500/20 text-white'
                  : 'border-slate-800 bg-[#090D16] text-slate-300 hover:border-slate-600'
              }`}
            >
              <div className="font-semibold text-white">
                {artifact.musicalNotes[idx] ?? `N${idx + 1}`}
              </div>
              <div className="text-[11px] text-cyan-400">{Math.round(freq)} Hz</div>
            </button>
          ))}
        </div>
      )}

      <p className="text-xs text-slate-400">{projectSpec.interactionHint}</p>
    </div>
  );
}
