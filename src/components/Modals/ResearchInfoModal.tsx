import React from 'react';
import { ARCHITECTURE_RECOMMENDATION, OPEN_SOURCE_EVALUATION } from '../../constants/research';
import { BookOpen, Code2, ShieldCheck, X, GripHorizontal } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { useI18n } from '../../i18n/useI18n';

interface ResearchInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ResearchInfoModal: React.FC<ResearchInfoModalProps> = ({ isOpen, onClose }) => {
  const { tr } = useI18n();
  if (!isOpen) return null;

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-50"
      maxWidthClass="max-w-5xl"
      extraCardClass="max-h-[88vh] flex flex-col"
      testId="research-info-modal"
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-6 py-4 border-b border-neutral-800 bg-neutral-950/70 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-3">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-8 h-8 rounded-lg bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] flex items-center justify-center">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">
              {tr(
                'Fase 1: Investigación Open Source & Arquitectura Técnica',
                'Phase 1: Open Source Research & Technical Architecture'
              )}
            </h2>
            <p className="text-xs text-neutral-400">
              {tr(
                'Evaluación comparativa de motores gráficos web, licencias y diseño del núcleo de Camaleon',
                'Comparative evaluation of web graphics engines, licenses, and Camaleon core design'
              )}
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label={tr('Cerrar modal', 'Close modal')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Executive Architecture Rationale */}
          <div className="bg-[var(--camaleon-accent)]/10 border border-[var(--camaleon-accent)]/40 rounded-xl p-4">
            <div className="flex items-center gap-2 text-[var(--camaleon-accent)] text-sm font-semibold mb-1">
              <ShieldCheck className="w-4 h-4" />
              {ARCHITECTURE_RECOMMENDATION.title}
            </div>
            <p className="text-xs text-neutral-300 leading-relaxed mb-3">
              {ARCHITECTURE_RECOMMENDATION.summary}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {ARCHITECTURE_RECOMMENDATION.subsystems.map(sub => (
                <div key={sub.name} className="bg-neutral-900/80 p-3 rounded-lg border border-neutral-800">
                  <div className="text-xs font-semibold text-[var(--camaleon-accent)] mb-1">{sub.name}</div>
                  <div className="text-[11px] text-neutral-400 leading-relaxed">{sub.description}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Comparative Table */}
          <div>
            <h3 className="text-sm font-semibold text-neutral-200 mb-2 flex items-center gap-2">
              <Code2 className="w-4 h-4 text-[var(--camaleon-accent)]" />
              {tr(
                'Tabla Comparativa de Proyectos Open Source Evaluados',
                'Comparative Table of Evaluated Open Source Projects'
              )}
            </h3>
            <div className="overflow-x-auto border border-neutral-800 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-neutral-950 text-neutral-300 border-b border-neutral-800">
                    <th className="p-3 font-semibold">{tr('Proyecto', 'Project')}</th>
                    <th className="p-3 font-semibold">{tr('Categoría / Rol', 'Category / Role')}</th>
                    <th className="p-3 font-semibold">{tr('Licencia', 'License')}</th>
                    <th className="p-3 font-semibold">{tr('Puntos Fuertes', 'Strengths')}</th>
                    <th className="p-3 font-semibold">{tr('Limitaciones', 'Limitations')}</th>
                    <th className="p-3 font-semibold">{tr('Adopción en Camaleon', 'Role in Camaleon')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/60 bg-neutral-900/60">
                  {OPEN_SOURCE_EVALUATION.map(item => (
                    <tr key={item.name} className="hover:bg-neutral-800/40 transition">
                      <td className="p-3 font-medium text-[var(--camaleon-accent)] whitespace-nowrap">{item.name}</td>
                      <td className="p-3 text-neutral-300">{item.category}</td>
                      <td className="p-3 text-neutral-400 font-mono text-[11px]">{item.license}</td>
                      <td className="p-3 text-neutral-300 max-w-xs">{item.strengths}</td>
                      <td className="p-3 text-neutral-400 max-w-xs">{item.limitations}</td>
                      <td className="p-3 text-neutral-200 font-medium max-w-xs">{item.roleInCamaleon}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Project File Format Specification */}
          <div className="bg-neutral-950/60 p-4 rounded-xl border border-neutral-800 text-xs">
            <h4 className="font-semibold text-neutral-200 mb-2">
              {tr('Especificación del Formato de Archivo Editable:', 'Editable Project File Format Specification:')}{' '}
              <code className="text-[var(--camaleon-accent)]">.cami</code>
            </h4>
            <p className="text-neutral-400 leading-relaxed mb-3">
              {tr(
                'Inspirado en la especificación OpenRaster (.ora) y adaptado a estándares web modernos. El archivo es un contenedor ZIP que contiene:',
                'Inspired by the OpenRaster (.ora) specification and adapted to modern web standards. The file is a ZIP container holding:'
              )}
            </p>
            <ul className="space-y-1.5 font-mono text-[11px] text-neutral-300">
              <li className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[var(--camaleon-accent)]"></span>
                <span>manifest.json</span> — {tr('Metadatos (dimensiones, PPP, espacio de color), árbol de capas, objetos vectoriales, textos y propiedades de fusión.', 'Metadata (dimensions, DPI, color space), layer tree, vector objects, text, and blending properties.')}
              </li>
              <li className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                <span>layers/layer_{'{id}'}.png</span> — {tr('Datos binarios de alta fidelidad sin pérdidas para cada capa rasterizada.', 'Lossless high-fidelity binary data for each rasterized layer.')}
              </li>
              <li className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                <span>thumbnail.png + preview-icon.svg</span> — {tr('Miniatura compuesta con el emblema verde Camaleon e ícono vectorial oficial embebido.', 'Composite thumbnail with the Camaleon green emblem and embedded official vector icon.')}
              </li>
            </ul>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-6 py-3 border-t border-neutral-800 bg-neutral-950/50">
          <button
            onClick={onClose}
            className="px-5 py-2 text-xs font-semibold bg-neutral-800 hover:bg-neutral-700 text-white rounded-lg transition"
          >
            {tr('Entendido / Continuar Editando', 'Got it / Continue Editing')}
          </button>
        </div>
    </DraggableFloatingWindow>
  );
};
