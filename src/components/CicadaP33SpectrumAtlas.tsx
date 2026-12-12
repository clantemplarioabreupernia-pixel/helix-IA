/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import {
  CicadaP33SpectrumChannel,
  Total33UnificationBridgeReport,
} from '../utils/helixGrandUnification';
import { playFrequencySequence } from '../utils/audio';

interface ChannelThumbProps {
  channel: CicadaP33SpectrumChannel;
  selected: boolean;
  onSelect: () => void;
}

function SpectrumChannelTile({ channel, selected, onSelect }: ChannelThumbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(channel.imageWidth, channel.imageHeight);
    img.data.set(channel.imageRgba);
    ctx.putImageData(img, 0, 0);
  }, [channel]);

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group flex flex-col overflow-hidden rounded-lg border text-left transition-colors ${
        selected
          ? 'border-sky-400 bg-sky-500/15'
          : 'border-white/10 bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.05]'
      }`}
    >
      <div className="relative aspect-square w-full overflow-hidden bg-black/50">
        <canvas
          ref={canvasRef}
          width={channel.imageWidth}
          height={channel.imageHeight}
          className="h-full w-full object-cover"
        />
      </div>
      <div className="space-y-0.5 p-1.5 font-mono text-[10px]">
        <div className="flex items-center justify-between text-white">
          <span className="font-semibold">
            {channel.glyph} p={channel.prime}
          </span>
          <span className="text-sky-300 tabular-nums">{channel.musicalNote}</span>
        </div>
        <div className="flex items-center justify-between text-slate-400 tabular-nums">
          <span>{channel.frequencyHz.toFixed(0)} Hz</span>
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm border border-white/20"
            style={{ backgroundColor: channel.colorHex }}
            title={channel.colorHex}
          />
        </div>
      </div>
    </button>
  );
}

interface CicadaP33SpectrumAtlasProps {
  bridge: Total33UnificationBridgeReport;
}

export function CicadaP33SpectrumAtlas({ bridge }: CicadaP33SpectrumAtlasProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const selectedChannel = useMemo(
    () => bridge.spectrum33[selectedIndex] ?? bridge.spectrum33[0],
    [bridge.spectrum33, selectedIndex],
  );

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !selectedChannel) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const off = document.createElement('canvas');
    off.width = selectedChannel.imageWidth;
    off.height = selectedChannel.imageHeight;
    const octx = off.getContext('2d');
    if (!octx) return;
    const img = octx.createImageData(selectedChannel.imageWidth, selectedChannel.imageHeight);
    img.data.set(selectedChannel.imageRgba);
    octx.putImageData(img, 0, 0);

    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
  }, [selectedChannel]);

  const handlePlayScale33 = () => {
    const freqs = bridge.spectrum33.map((c) => c.frequencyHz);
    playFrequencySequence(freqs, 0.08);
  };

  const handlePlayChannel = (ch: CicadaP33SpectrumChannel) => {
    setSelectedIndex(ch.index);
    playFrequencySequence([ch.frequencyHz], 0.25);
  };

  return (
    <div className="space-y-4">
      {/* Resumen Matemático Único del Puente Ω_TOTAL */}
      <div className="rounded-xl border border-white/10 bg-black/35 p-3.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-white">
            Puente Matemático Único Ω_TOTAL · 33 Leyes × 10 Métodos → Espectro Completo 33×
          </div>
          <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
            {bridge.totalFusionsExecuted} fusiones · 0 sueltas · P₃₃={String(bridge.totalLagrangianDenominatorInP33)}
          </span>
        </div>
        <div className="mt-1.5 font-mono text-[11px] text-sky-300 tabular-nums">
          ℒ_TOTAL = {bridge.totalLagrangianFraction} = {bridge.totalLagrangianDecimal24} · Q16={bridge.totalBridgeQ16Hex}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
          <span>
            33 Primos · 33 Colores · 33 Notas · 33 Frecuencias Hz · 33 Imágenes Espectrales acopladas
          </span>
          <button
            type="button"
            onClick={handlePlayScale33}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/20 px-2.5 py-1 text-[11px] font-medium text-sky-100 hover:bg-sky-500/30"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Reproducir Escala 33×
          </button>
        </div>
      </div>

      {/* Inspector Ampliado del Canal Seleccionado */}
      {selectedChannel && (
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3 sm:grid-cols-12">
          <div className="flex items-center justify-center sm:col-span-4">
            <canvas
              ref={previewCanvasRef}
              width={160}
              height={160}
              className="h-36 w-36 rounded-lg border border-white/15 bg-black/60"
            />
          </div>
          <div className="space-y-1.5 text-xs sm:col-span-8">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-white">
                Canal #{selectedChannel.index + 1}/33 · {selectedChannel.glyph} {selectedChannel.osTag}
              </span>
              <span
                className="font-mono text-[11px] font-semibold"
                style={{ color: selectedChannel.colorHex }}
              >
                {selectedChannel.colorHex}
              </span>
            </div>
            <div className="text-[11px] text-slate-300">
              Ley acoplada: <span className="font-medium text-white">{selectedChannel.lawName}</span> ({selectedChannel.domain})
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px] tabular-nums sm:grid-cols-3">
              <div className="rounded border border-white/10 bg-black/30 px-2 py-1">
                <div className="text-[10px] text-slate-400">Primo P₃₃</div>
                <div className="text-white">{selectedChannel.prime}</div>
              </div>
              <div className="rounded border border-white/10 bg-black/30 px-2 py-1">
                <div className="text-[10px] text-slate-400">Nota / Hz</div>
                <div className="text-sky-300">
                  {selectedChannel.musicalNote} · {selectedChannel.frequencyHz} Hz
                </div>
              </div>
              <div className="rounded border border-white/10 bg-black/30 px-2 py-1">
                <div className="text-[10px] text-slate-400">Fonema / Q16</div>
                <div className="text-emerald-300">
                  {selectedChannel.phoneme} · {selectedChannel.q16CouplingHex}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Rejilla Completa de las 33 Imágenes × 33 Colores × 33 Notas × 33 Primos */}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {bridge.spectrum33.map((ch) => (
          <SpectrumChannelTile
            key={ch.prime}
            channel={ch}
            selected={ch.index === selectedIndex}
            onSelect={() => handlePlayChannel(ch)}
          />
        ))}
      </div>
    </div>
  );
}
