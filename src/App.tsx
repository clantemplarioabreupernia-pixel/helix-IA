/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useState } from 'react';
import { HelixGlassAiStudio, WorkspaceStageTab } from './components/HelixGlassAiStudio';

export default function App() {
  const [activeStage, setActiveStage] = useState<WorkspaceStageTab>('project_live');
  const [resetSignal, setResetSignal] = useState(0);
  const [zipTriggerSignal, setZipTriggerSignal] = useState(0);

  const handleNewSession = useCallback(() => {
    setResetSignal((n) => n + 1);
    setActiveStage('project_live');
  }, []);

  const handleTriggerCertZip = useCallback(() => {
    setZipTriggerSignal((n) => n + 1);
  }, []);

  return (
    <div className="helix-canvas-surface flex min-h-screen flex-col text-slate-100">
      {/* Barra Superior de 3 Zonas: Marca · Navegación Limpia · Acción Primaria */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-8 border-b border-slate-800 bg-[#07090E]/95 px-6 backdrop-blur-sm lg:px-8">
        <button
          type="button"
          onClick={handleNewSession}
          title="HELIX-00-33 — Máquina Virtual Simbólica Determinista (helix-symbolic-vm v1.6.0)"
          className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-400"
        >
          HELIX-00-33
        </button>

        <nav
          aria-label="Secciones de trabajo"
          className="hidden items-center gap-6 text-sm font-medium text-slate-400 md:flex"
        >
          <button
            type="button"
            onClick={() => setActiveStage('project_live')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeStage === 'project_live'
                ? 'border-b border-cyan-400 text-white'
                : 'hover:text-slate-200'
            }`}
          >
            Proyecto en Pantalla
          </button>
          <button
            type="button"
            onClick={() => setActiveStage('code')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeStage === 'code'
                ? 'border-b border-cyan-400 text-white'
                : 'hover:text-slate-200'
            }`}
          >
            Códigos Certificables
          </button>
          <button
            type="button"
            onClick={() => setActiveStage('inspection')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeStage === 'inspection'
                ? 'border-b border-cyan-400 text-white'
                : 'hover:text-slate-200'
            }`}
          >
            Auto-Inspección
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleTriggerCertZip}
            className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-300"
          >
            Certificar .zip
          </button>
        </div>
      </header>

      {/* Espacio de Trabajo IA Único y Limpio */}
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6 lg:px-8">
        <HelixGlassAiStudio
          activeStage={activeStage}
          onChangeStage={setActiveStage}
          resetSignal={resetSignal}
          zipTriggerSignal={zipTriggerSignal}
        />
      </main>
    </div>
  );
}
