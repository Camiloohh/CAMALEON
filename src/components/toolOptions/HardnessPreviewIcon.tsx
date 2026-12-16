import React from 'react';
export const HardnessPreviewIcon: React.FC<{ hardness: number }> = ({ hardness }) => {
  const h = Math.max(0, Math.min(100, hardness));
  // Match evaluateHardnessAlpha core stop and softer low-hardness fade
  const coreStop = Math.round(h * 0.85);
  const midStop = Math.round(coreStop + (100 - coreStop) * 0.48);
  const midAlpha = (0.2 + 0.55 * (h / 100)).toFixed(2);
  return (
    <div
      data-testid="hardness-preview-icon"
      title={`Vista previa de dureza: ${Math.round(h)}%`}
      className="w-5 h-5 rounded border border-neutral-700 bg-neutral-950 flex items-center justify-center shrink-0 overflow-hidden"
    >
      <div
        className="w-4 h-4 rounded-full"
        style={{
          background: `radial-gradient(circle, rgba(255,255,255,0.96) 0%, rgba(255,255,255,0.96) ${coreStop}%, rgba(255,255,255,${midAlpha}) ${midStop}%, rgba(255,255,255,0) 100%)`,
        }}
      />
    </div>
  );
};
