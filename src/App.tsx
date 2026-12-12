/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Binary,
  BookOpen,
  Box,
  ChevronDown,
  Code2,
  Cpu,
  Download,
  FileCode2,
  Globe,
  Grid3x3,
  Layers,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { HELIX_OPERATORS, RUNES } from './data/runes';
import { CompoundWord, INITIAL_COMPOUND_VOCABULARY } from './data/vocabulary';
import { HelixGlassAiStudio } from './components/HelixGlassAiStudio';
import { VocabularyView } from './components/VocabularyView';
import { SyntaxParserView } from './components/SyntaxParserView';
import { GeneratorView } from './components/GeneratorView';
import { SpecificationView } from './components/SpecificationView';
import { RunesTableView } from './components/RunesTableView';
import { TranspilerView } from './components/TranspilerView';
import { VmShellView } from './components/VmShellView';
import { MeshStudio3DView } from './components/MeshStudio3DView';
import { AiProtocolView } from './components/AiProtocolView';
import { IndustrialReportView } from './components/IndustrialReportView';
import { UniversalStudioView } from './components/UniversalStudioView';
import { DEFAULT_HELIX_PROGRAM } from './utils/helixVm';
import { DEFAULT_HELIX_CELLS, HelixCell, verifyCellsForProgram } from './utils/helixCells';

type TechnicalModuleId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'runes';

const STORAGE_KEY = 'helix_os_custom_vocabulary_v1';
const CELLS_STORAGE_KEY = 'helix_os_custom_cells_v1';

const TECHNICAL_MODULES: {
  id: TechnicalModuleId;
  label: string;
  description: string;
  icon: typeof BookOpen;
}[] = [
  { id: 'A', label: 'A · Léxico compuesto', description: 'Instrucciones binarias P₃₃', icon: BookOpen },
  { id: 'B', label: 'B · Sintaxis y Parser', description: 'Gramática EBNF y AST canónico', icon: Code2 },
  { id: 'C', label: 'C · Síntesis y Gödel', description: 'Factorización combinatoria prima', icon: Cpu },
  { id: 'D', label: 'D · Especificación', description: 'Arquitectura y células .hlx', icon: FileCode2 },
  { id: 'E', label: 'E · Transpilador', description: 'Transpilación bidireccional determinista', icon: ArrowLeftRight },
  { id: 'F', label: 'F · VM y Shell Go', description: 'Máquina virtual Q16.16 y código Go', icon: Terminal },
  { id: 'G', label: 'G · Estudio 3D y WS', description: 'Escena glTF/ORM y reloj Z₄', icon: Box },
  { id: 'H', label: 'H · Protocolo IA', description: 'Decodificación restringida SMT', icon: Binary },
  { id: 'I', label: 'I · Informe e Industria', description: 'Auditoría Merkle y 10 métodos × 23 leyes', icon: ShieldCheck },
  { id: 'J', label: 'J · Web Sin-HTML & Compilador', description: 'UI GPU Canvas y 8 compiladores', icon: Globe },
  { id: 'runes', label: '33 Primitivas P₃₃', description: 'Tabla periódica acusto-óptica 33×6', icon: Grid3x3 },
];

export default function App() {
  const initialTvMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('screen') === 'tv';

  const [activeDrawerModule, setActiveDrawerModule] = useState<TechnicalModuleId | null>(null);
  const [modulesMenuOpen, setModulesMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const [parserExpression, setParserExpression] = useState('ᚠᚢᚦ');
  const [vmScript, setVmScript] = useState(DEFAULT_HELIX_PROGRAM);

  const [customWords, setCustomWords] = useState<CompoundWord[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as CompoundWord[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [helixCells, setHelixCells] = useState<HelixCell[]>(() => {
    try {
      const raw = localStorage.getItem(CELLS_STORAGE_KEY);
      if (!raw) return DEFAULT_HELIX_CELLS;
      const parsed = JSON.parse(raw) as HelixCell[];
      if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_HELIX_CELLS;
      const validStored = parsed.filter((c) => verifyCellsForProgram([c]).length === 0);
      return [
        ...validStored,
        ...DEFAULT_HELIX_CELLS.filter(
          (base) => !validStored.some((c) => c.fileName === base.fileName),
        ),
      ];
    } catch {
      return DEFAULT_HELIX_CELLS;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(customWords));
    } catch {
      // Ignore storage quota errors
    }
  }, [customWords]);

  useEffect(() => {
    try {
      localStorage.setItem(CELLS_STORAGE_KEY, JSON.stringify(helixCells));
    } catch {
      // Ignore storage quota errors
    }
  }, [helixCells]);

  useEffect(() => {
    if (!modulesMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setModulesMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [modulesMenuOpen]);

  const fullVocabulary: CompoundWord[] = [
    ...customWords,
    ...INITIAL_COMPOUND_VOCABULARY.filter(
      (base) => !customWords.some((c) => c.glyphs === base.glyphs),
    ),
  ];

  const handleAddWord = (word: CompoundWord) => {
    setCustomWords((prev) => [word, ...prev.filter((w) => w.glyphs !== word.glyphs)]);
  };

  const handleRemoveWord = (id: string) => {
    setCustomWords((prev) => prev.filter((w) => w.id !== id));
  };

  const handleOpenInParser = (glyphs: string) => {
    setParserExpression(glyphs);
    setActiveDrawerModule('B');
  };

  const handleOpenInVm = (nextScript: string) => {
    setVmScript(nextScript);
    setActiveDrawerModule('F');
  };

  const handleOpenIn3DStudio = (nextScript: string) => {
    setVmScript(nextScript);
    setActiveDrawerModule('G');
  };

  const handleSaveHelixCell = (nextCell: HelixCell) => {
    setHelixCells((prev) => {
      const exists = prev.some(
        (c) => c.fileName === nextCell.fileName || c.opcode === nextCell.opcode,
      );
      if (exists) {
        return prev.map((c) =>
          c.fileName === nextCell.fileName || c.opcode === nextCell.opcode ? nextCell : c,
        );
      }
      return [nextCell, ...prev];
    });
  };

  const handleDeleteHelixCell = (fileName: string) => {
    setHelixCells((prev) => prev.filter((c) => c.fileName !== fileName));
  };

  const handleResetHelixCells = () => {
    setHelixCells(DEFAULT_HELIX_CELLS);
  };

  const handleExportJson = () => {
    const payload = {
      language: 'HELIX Deterministic Procedural Language',
      version: '1.6',
      tokenCount: RUNES.length,
      tokens: RUNES,
      operators: HELIX_OPERATORS,
      lexicon: fullVocabulary,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'helix-language-spec.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const activeModuleMeta = TECHNICAL_MODULES.find((m) => m.id === activeDrawerModule);

  return (
    <div className="helix-cosmic-bg flex min-h-screen flex-col text-slate-100">
      {/* Barra Superior Glasmórfica estilo Google AI Studio */}
      <header className="helix-glass sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-white/10 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-2.5 text-sm">
          <button
            type="button"
            onClick={() => {
              setActiveDrawerModule(null);
              setModulesMenuOpen(false);
            }}
            className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap"
          >
            HELIX AI Studio
          </button>
          <span className="text-white/25" aria-hidden="true">/</span>
          <span className="truncate text-xs font-medium text-sky-200/80 sm:text-sm">
            {activeModuleMeta
              ? activeModuleMeta.label
              : 'Semilla HELIX — Arquitectura Neuro-Simbólica Abierta · Anillo Cube6F (±) & Media P₃₃'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0" ref={menuContainerRef}>
          <div className="relative">
            <button
              type="button"
              onClick={() => setModulesMenuOpen((o) => !o)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeDrawerModule || modulesMenuOpen
                  ? 'border-sky-400/50 bg-sky-500/20 text-white'
                  : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Layers className="h-3.5 w-3.5 text-sky-400" />
              <span>Módulos Desplegables (A–J)</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {modulesMenuOpen && (
              <div className="helix-glass absolute right-0 z-40 mt-2 w-80 rounded-xl p-2 shadow-2xl">
                <div className="flex items-center justify-between border-b border-white/10 px-2 py-1.5 text-[11px] font-medium text-slate-400">
                  <span>Módulos Técnicos e Informe</span>
                  {activeDrawerModule && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveDrawerModule(null);
                        setModulesMenuOpen(false);
                      }}
                      className="text-sky-300 hover:underline"
                    >
                      Volver al Studio
                    </button>
                  )}
                </div>
                <div className="mt-1 max-h-96 space-y-0.5 overflow-y-auto">
                  {TECHNICAL_MODULES.map((mod) => {
                    const Icon = mod.icon;
                    const active = activeDrawerModule === mod.id;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => {
                          setActiveDrawerModule(mod.id);
                          setModulesMenuOpen(false);
                        }}
                        className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                          active
                            ? 'bg-sky-500/25 text-white'
                            : 'text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold">{mod.label}</div>
                          <div className="truncate text-[11px] text-slate-400">{mod.description}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/15 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar Spec
          </button>
        </div>
      </header>

      {/* Workspace Principal Glasmórfico */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6 lg:px-8">
        {activeDrawerModule === null ? (
          <HelixGlassAiStudio
            initialTvMode={initialTvMode}
            onSyncVmScript={(code) => setVmScript(code)}
            onOpenModule={(id) => setActiveDrawerModule(id)}
          />
        ) : (
          <div className="space-y-4">
            <div className="helix-glass flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-2.5">
              <button
                type="button"
                onClick={() => setActiveDrawerModule(null)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Volver al Estudio IA Glasmórfico
              </button>
              <span className="text-xs text-slate-300">
                Página desplegable abierta: <strong className="text-white">{activeModuleMeta?.label}</strong>
              </span>
            </div>

            {/* Marco claro legible para sub-herramientas heredadas de ingeniería */}
            <div className="rounded-2xl border border-white/15 bg-slate-50/95 p-4 text-slate-900 shadow-2xl backdrop-blur-xl sm:p-6">
              {activeDrawerModule === 'A' && (
                <VocabularyView
                  vocabulary={fullVocabulary}
                  onAddWord={handleAddWord}
                  onRemoveWord={handleRemoveWord}
                  onOpenInParser={handleOpenInParser}
                />
              )}

              {activeDrawerModule === 'B' && (
                <SyntaxParserView
                  expression={parserExpression}
                  onChangeExpression={setParserExpression}
                  vocabulary={fullVocabulary}
                />
              )}

              {activeDrawerModule === 'C' && (
                <GeneratorView
                  vocabulary={fullVocabulary}
                  onAddWord={handleAddWord}
                  onOpenInParser={handleOpenInParser}
                />
              )}

              {activeDrawerModule === 'D' && (
                <SpecificationView
                  vocabulary={fullVocabulary}
                  onExportJson={handleExportJson}
                  cells={helixCells}
                  currentVmScript={vmScript}
                  onSaveCell={handleSaveHelixCell}
                  onDeleteCell={handleDeleteHelixCell}
                  onResetAllCells={handleResetHelixCells}
                  onTestCellInVm={handleOpenInVm}
                />
              )}

              {activeDrawerModule === 'E' && (
                <TranspilerView
                  onOpenInParser={handleOpenInParser}
                  onOpenInVm={handleOpenInVm}
                />
              )}

              {activeDrawerModule === 'F' && (
                <VmShellView
                  vocabulary={fullVocabulary}
                  script={vmScript}
                  onChangeScript={setVmScript}
                  cells={helixCells}
                  onChangeCells={setHelixCells}
                  onResetCells={handleResetHelixCells}
                  onOpenIn3DStudio={(nextScript) => {
                    setVmScript(nextScript);
                    setActiveDrawerModule('G');
                  }}
                />
              )}

              {activeDrawerModule === 'G' && (
                <MeshStudio3DView
                  vocabulary={fullVocabulary}
                  script={vmScript}
                  onChangeScript={setVmScript}
                />
              )}

              {activeDrawerModule === 'H' && (
                <AiProtocolView
                  vocabulary={fullVocabulary}
                  cells={helixCells}
                  onOpenInVm={handleOpenInVm}
                  onOpenIn3DStudio={handleOpenIn3DStudio}
                />
              )}

              {activeDrawerModule === 'I' && (
                <IndustrialReportView
                  vocabulary={fullVocabulary}
                  activeScript={vmScript}
                  onOpenInVm={handleOpenInVm}
                  onOpenIn3DStudio={handleOpenIn3DStudio}
                />
              )}

              {activeDrawerModule === 'J' && (
                <UniversalStudioView
                  activeVmScript={vmScript}
                  onOpenInVm={handleOpenInVm}
                  onOpenIn3DStudio={handleOpenIn3DStudio}
                />
              )}

              {activeDrawerModule === 'runes' && <RunesTableView />}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
