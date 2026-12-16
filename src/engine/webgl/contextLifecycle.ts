interface ContextHandlers {
  onLoss: () => void;
  onRestore: () => void;
  onFontsReady: () => void;
  onDispose: () => void;
}

/** Restoration keeps the subscriptions alive. Unmount permanently detaches them. */
export class ContextLifecycle {
  private disposed = false;
  private lost = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly handlers: ContextHandlers,
    private readonly fonts: EventTarget | undefined = canvas.ownerDocument?.fonts
  ) {
    canvas.addEventListener('webglcontextlost', this.handleLoss);
    canvas.addEventListener('webglcontextrestored', this.handleRestore);
    fonts?.addEventListener('loadingdone', this.handleFonts);
  }

  get isLost() { return this.lost; }

  private handleLoss = (event: Event) => {
    event.preventDefault();
    if (this.lost || this.disposed) return;
    this.lost = true;
    this.handlers.onLoss();
  };

  private handleRestore = () => {
    if (!this.lost || this.disposed) return;
    this.lost = false;
    this.handlers.onRestore();
  };

  private handleFonts = () => {
    if (!this.lost && !this.disposed) this.handlers.onFontsReady();
  };

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.handleLoss);
    this.canvas.removeEventListener('webglcontextrestored', this.handleRestore);
    this.fonts?.removeEventListener('loadingdone', this.handleFonts);
    this.handlers.onDispose();
  }
}
