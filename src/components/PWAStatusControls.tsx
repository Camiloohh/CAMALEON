import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { Modal } from './Common/Modal';

export const PWAInstallButton: React.FC<{ accentColor?: string }> = ({ accentColor }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        data-testid="pwa-install-btn"
        title="Instalar Camaleon Studio como aplicación offline"
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border border-neutral-700 bg-neutral-800/80 hover:bg-neutral-700 text-neutral-100 transition cursor-pointer shrink-0"
      >
        <Download className="w-3.5 h-3.5" style={{ color: accentColor || 'var(--camaleon-accent)' }} />
        <span>Instalar App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          data-testid="pwa-ios-install-btn"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border border-neutral-700 bg-neutral-800/80 hover:bg-neutral-700 text-neutral-200 transition cursor-pointer shrink-0"
        >
          <Smartphone className="w-3.5 h-3.5" style={{ color: accentColor || 'var(--camaleon-accent)' }} />
          <span>Instalar en iOS</span>
        </button>

        <Modal
          isOpen={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          closeOnBackdropClick
          zIndexClass="z-[100]"
          ariaLabelledBy="pwa-ios-guide-title"
          dialogClassName="w-full max-w-sm rounded-xl bg-neutral-900 border border-neutral-700 p-5 shadow-2xl text-neutral-200"
          dialogDataAttributes={{ 'data-floating-window': 'true' }}
        >
          <div className="flex items-center justify-between mb-2">
            <h3 id="pwa-ios-guide-title" className="text-sm font-semibold text-white">
              Instalar en iPhone / iPad
            </h3>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              aria-label="Cerrar guía de instalación"
              className="p-1 rounded text-neutral-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-neutral-300 leading-relaxed">
            1. Pulsa el botón <strong>Compartir</strong> en la barra de Safari.<br />
            2. Desplázate y pulsa <strong>Añadir a pantalla de inicio</strong> para usar Camaleon sin conexión.
          </p>
          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="mt-4 w-full rounded-lg bg-neutral-800 hover:bg-neutral-700 py-2 text-xs font-medium text-white transition cursor-pointer"
          >
            Entendido
          </button>
        </Modal>
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      data-testid="pwa-offline-indicator"
      className="fixed bottom-9 left-3 z-[90] flex items-center gap-2 rounded-lg bg-amber-950/95 border border-amber-500/70 px-3 py-1.5 text-[11px] font-medium text-amber-100 shadow-lg backdrop-blur-sm"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span>Modo sin conexión — Trabajando con caché local</span>
    </div>
  );
};
