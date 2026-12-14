import React, { useEffect, useId, useRef, useState } from 'react';

const openModalStack: symbol[] = [];

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter(el => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false;
    }
    return el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0;
  });
}

export interface ModalProps {
  isOpen: boolean;
  onClose?: () => void;
  closeOnEscape?: boolean;
  closeOnBackdropClick?: boolean;
  backdropMode?: 'transparent' | 'dimmed';
  zIndexClass?: string;
  role?: 'dialog' | 'alertdialog';
  ariaModal?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  testId?: string;
  backdropClassName?: string;
  dialogClassName?: string;
  dialogStyle?: React.CSSProperties;
  dialogRef?: React.MutableRefObject<HTMLDivElement | null>;
  backdropDataAttributes?: Record<string, string | undefined>;
  dialogDataAttributes?: Record<string, string | undefined>;
  onPointerDown?: React.PointerEventHandler<HTMLDivElement>;
  onDoubleClick?: React.MouseEventHandler<HTMLDivElement>;
  onClick?: React.MouseEventHandler<HTMLDivElement>;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  closeOnEscape = true,
  closeOnBackdropClick = false,
  backdropMode = 'dimmed',
  zIndexClass = 'z-[130]',
  role = 'dialog',
  ariaModal = true,
  ariaLabel,
  ariaLabelledBy,
  testId,
  backdropClassName = '',
  dialogClassName = '',
  dialogStyle,
  dialogRef: externalDialogRef,
  backdropDataAttributes,
  dialogDataAttributes,
  onPointerDown,
  onDoubleClick,
  onClick,
  children,
}) => {
  const internalDialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const modalTokenRef = useRef<symbol>(Symbol('modal'));
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const autoHeadingId = useId();
  const [resolvedHeadingId, setResolvedHeadingId] = useState<string | undefined>(undefined);

  const setCombinedRef = (node: HTMLDivElement | null) => {
    internalDialogRef.current = node;
    if (externalDialogRef) {
      externalDialogRef.current = node;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setResolvedHeadingId(undefined);
      return;
    }

    const dialogEl = internalDialogRef.current;
    if (!dialogEl) return;

    // Auto-wire aria-labelledby to the first heading if neither ariaLabel nor ariaLabelledBy was given
    if (!ariaLabelledBy && !ariaLabel) {
      const heading = dialogEl.querySelector<HTMLElement>('h1, h2, h3');
      if (heading) {
        if (heading.id) {
          setResolvedHeadingId(heading.id);
        } else {
          heading.id = autoHeadingId;
          setResolvedHeadingId(autoHeadingId);
        }
      }
    }
  }, [isOpen, ariaLabelledBy, ariaLabel, autoHeadingId]);

  useEffect(() => {
    if (!isOpen) return;

    const token = modalTokenRef.current;
    const dialogEl = internalDialogRef.current;
    const prevActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousFocusRef.current = prevActive && (!dialogEl || !dialogEl.contains(prevActive)) ? prevActive : null;

    if (!openModalStack.includes(token)) {
      openModalStack.push(token);
    }

    const rafId = window.requestAnimationFrame(() => {
      const el = internalDialogRef.current;
      if (!el) return;
      const active = document.activeElement;
      if (!active || !el.contains(active)) {
        el.focus({ preventScroll: true });
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (openModalStack[openModalStack.length - 1] !== token) return;
      const el = internalDialogRef.current;
      if (!el) return;

      if (e.key === 'Escape' && closeOnEscape && onCloseRef.current && !e.defaultPrevented) {
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab') return;

      const focusables = getFocusableElements(el);
      if (focusables.length === 0) {
        e.preventDefault();
        el.focus({ preventScroll: true });
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!active || !el.contains(active) || active === el || active === first) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else {
        if (!active || !el.contains(active) || active === last) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', handleKeyDown);

      const idx = openModalStack.lastIndexOf(token);
      if (idx !== -1) {
        openModalStack.splice(idx, 1);
      }

      const toRestore = previousFocusRef.current;
      previousFocusRef.current = null;
      if (toRestore) {
        window.queueMicrotask(() => {
          if (openModalStack.length === 0 && toRestore.isConnected) {
            toRestore.focus({ preventScroll: true });
          }
        });
      }
    };
  }, [isOpen, closeOnEscape]);

  if (!isOpen) return null;

  const effectiveAriaLabelledBy = ariaLabelledBy || (ariaLabel ? undefined : resolvedHeadingId);
  const backdropBase =
    backdropMode === 'transparent'
      ? `fixed inset-0 ${zIndexClass} flex items-center justify-center p-4 pointer-events-none`
      : `fixed inset-0 ${zIndexClass} flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4`;

  return (
    <div
      className={`${backdropBase} ${backdropClassName}`.trim()}
      onMouseDown={e => {
        if (closeOnBackdropClick && onCloseRef.current && e.target === e.currentTarget) {
          onCloseRef.current();
        }
      }}
      {...backdropDataAttributes}
    >
      <div
        ref={setCombinedRef}
        role={role}
        aria-modal={ariaModal}
        aria-label={ariaLabel}
        aria-labelledby={effectiveAriaLabelledBy}
        tabIndex={-1}
        data-testid={testId}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
        onClick={onClick}
        style={dialogStyle}
        className={`outline-none ${dialogClassName}`.trim()}
        {...dialogDataAttributes}
      >
        {children}
      </div>
    </div>
  );
};
