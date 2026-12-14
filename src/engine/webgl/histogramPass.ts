import { computeHistogram } from '../../utils/adjustmentEngine';
import { FboTarget } from './types';

export interface HistogramPassDeps {
  getGl: () => WebGL2RenderingContext | null;
  isContextLost: () => boolean;
  getFinalBlitProg: () => WebGLProgram | null;
  ensureFbo: (
    existing: FboTarget | null,
    w: number,
    h: number,
    channels?: 1 | 4,
    filter?: number
  ) => FboTarget;
  deleteFbo: (target: FboTarget | null) => void;
  configureFinalBlitPassthrough: (texUnit0: WebGLTexture) => void;
  drawQuad: (
    prog: WebGLProgram,
    rect: [number, number, number, number],
    targetSize: [number, number]
  ) => void;
}

/**
 * Progressive 2x GPU downsample pyramid and reusable readback buffer for histogram analysis.
 */
export class WebGL2HistogramPass {
  private pyramidFbos: FboTarget[] = [];
  private readPx: Uint8ClampedArray<ArrayBuffer> | null = null;

  public getVramBytes(): number {
    let bytes = 0;
    for (const fbo of this.pyramidFbos) {
      bytes += fbo.w * fbo.h * (fbo.channels ?? 4);
    }
    return bytes;
  }

  public compute(
    readTarget: FboTarget | null,
    deps: HistogramPassDeps
  ): ReturnType<typeof computeHistogram> | null {
    const gl = deps.getGl();
    const blitProg = deps.getFinalBlitProg();
    if (!gl || deps.isContextLost() || !readTarget || !blitProg) return null;
    if (readTarget.w <= 0 || readTarget.h <= 0) return null;

    const scale = Math.min(1, 256 / readTarget.w, 180 / readTarget.h);
    const targetW = Math.max(1, Math.round(readTarget.w * scale));
    const targetH = Math.max(1, Math.round(readTarget.h * scale));

    gl.disable(gl.BLEND);
    let curTex = readTarget.tex;
    let curW = readTarget.w;
    let curH = readTarget.h;
    let stageIdx = 0;

    if (curW <= targetW && curH <= targetH) {
      const dst = deps.ensureFbo(this.pyramidFbos[0] ?? null, targetW, targetH);
      this.pyramidFbos[0] = dst;
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, targetW, targetH);
      deps.configureFinalBlitPassthrough(curTex);
      deps.drawQuad(blitProg, [0, 0, targetW, targetH], [targetW, targetH]);
      stageIdx = 1;
    } else {
      while (curW > targetW || curH > targetH) {
        const nextW = Math.max(targetW, Math.ceil(curW / 2));
        const nextH = Math.max(targetH, Math.ceil(curH / 2));
        const dst = deps.ensureFbo(this.pyramidFbos[stageIdx] ?? null, nextW, nextH);
        this.pyramidFbos[stageIdx] = dst;
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, nextW, nextH);
        deps.configureFinalBlitPassthrough(curTex);
        deps.drawQuad(blitProg, [0, 0, nextW, nextH], [nextW, nextH]);
        curTex = dst.tex;
        curW = nextW;
        curH = nextH;
        stageIdx++;
      }
    }

    while (this.pyramidFbos.length > stageIdx) {
      const extra = this.pyramidFbos.pop();
      if (extra) deps.deleteFbo(extra);
    }

    const neededBytes = targetW * targetH * 4;
    if (!this.readPx || this.readPx.length < neededBytes) {
      this.readPx = new Uint8ClampedArray(new ArrayBuffer(neededBytes));
    }
    const px =
      this.readPx.length === neededBytes
        ? this.readPx
        : this.readPx.subarray(0, neededBytes);

    gl.readPixels(0, 0, targetW, targetH, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3];
      if (a > 0 && a < 255) {
        px[i] = Math.min(255, Math.round((px[i] * 255) / a));
        px[i + 1] = Math.min(255, Math.round((px[i + 1] * 255) / a));
        px[i + 2] = Math.min(255, Math.round((px[i + 2] * 255) / a));
      }
    }

    return computeHistogram(new ImageData(px, targetW, targetH));
  }

  public release(deleteFbo: (target: FboTarget | null) => void): void {
    for (const fbo of this.pyramidFbos) {
      deleteFbo(fbo);
    }
    this.pyramidFbos = [];
    this.readPx = null;
  }
}
