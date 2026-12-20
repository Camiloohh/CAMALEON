/**
 * WGSL Compute Shaders for heavy image-processing and large-scene compositing tasks.
 * Used when WebGPU is available; mirrored by identical deterministic CPU/WebGL2 fallbacks.
 */

export const WGSL_GAUSSIAN_BLUR_SHADER = /* wgsl */ `
struct BlurParams {
  width: u32,
  height: u32,
  radius: i32,
  horizontal: u32,
};

@group(0) @binding(0) var<uniform> params: BlurParams;
@group(0) @binding(1) var<storage, read> srcPixels: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> dstPixels: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> weights: array<f32>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= params.width || gid.y >= params.height) {
    return;
  }
  var acc = vec4<f32>(0.0);
  var wSum = 0.0;
  let r = params.radius;
  for (var k = -r; k <= r; k = k + 1) {
    let sx = select(i32(gid.x), clamp(i32(gid.x) + k, 0, i32(params.width) - 1), params.horizontal == 1u);
    let sy = select(clamp(i32(gid.y) + k, 0, i32(params.height) - 1), i32(gid.y), params.horizontal == 1u);
    let w = weights[u32(k + r)];
    let idx = u32(sy) * params.width + u32(sx);
    acc = acc + srcPixels[idx] * w;
    wSum = wSum + w;
  }
  let outIdx = gid.y * params.width + gid.x;
  dstPixels[outIdx] = acc / max(wSum, 1e-6);
}
`;

export const WGSL_MASK_MORPHOLOGY_SHADER = /* wgsl */ `
struct MorphParams {
  width: u32,
  height: u32,
  radius: i32,
  dilate: u32,
};

@group(0) @binding(0) var<uniform> params: MorphParams;
@group(0) @binding(1) var<storage, read> srcMask: array<f32>;
@group(0) @binding(2) var<storage, read_write> dstMask: array<f32>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= params.width || gid.y >= params.height) {
    return;
  }
  let r = params.radius;
  let r2 = r * r;
  var best = select(1.0, 0.0, params.dilate == 1u);
  for (var dy = -r; dy <= r; dy = dy + 1) {
    let sy = clamp(i32(gid.y) + dy, 0, i32(params.height) - 1);
    for (var dx = -r; dx <= r; dx = dx + 1) {
      if (dx * dx + dy * dy > r2) { continue; }
      let sx = clamp(i32(gid.x) + dx, 0, i32(params.width) - 1);
      let v = srcMask[u32(sy) * params.width + u32(sx)];
      best = select(min(best, v), max(best, v), params.dilate == 1u);
    }
  }
  dstMask[gid.y * params.width + gid.x] = best;
}
`;

export const WGSL_LIQUIFY_WARP_SHADER = /* wgsl */ `
struct LiquifyParams {
  width: u32,
  height: u32,
  maxDisplacementPx: f32,
  intensity: f32,
};

@group(0) @binding(0) var<uniform> params: LiquifyParams;
@group(0) @binding(1) var<storage, read> srcPixels: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> fieldVec: array<vec2<f32>>;
@group(0) @binding(3) var<storage, read_write> dstPixels: array<vec4<f32>>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= params.width || gid.y >= params.height) {
    return;
  }
  let idx = gid.y * params.width + gid.x;
  let d = fieldVec[idx] * params.maxDisplacementPx * params.intensity;
  let sx = clamp(f32(gid.x) - d.x, 0.0, f32(params.width - 1u));
  let sy = clamp(f32(gid.y) - d.y, 0.0, f32(params.height - 1u));
  let x0 = u32(floor(sx));
  let y0 = u32(floor(sy));
  let x1 = min(x0 + 1u, params.width - 1u);
  let y1 = min(y0 + 1u, params.height - 1u);
  let fx = sx - f32(x0);
  let fy = sy - f32(y0);
  let c00 = srcPixels[y0 * params.width + x0];
  let c10 = srcPixels[y0 * params.width + x1];
  let c01 = srcPixels[y1 * params.width + x0];
  let c11 = srcPixels[y1 * params.width + x1];
  let top = mix(c00, c10, fx);
  let bot = mix(c01, c11, fx);
  dstPixels[idx] = mix(top, bot, fy);
}
`;

export const WGSL_TILE_COMPOSITE_SHADER = /* wgsl */ `
struct CompositeParams {
  pixelCount: u32,
  opacity: f32,
};

@group(0) @binding(0) var<uniform> params: CompositeParams;
@group(0) @binding(1) var<storage, read> dstBase: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> srcOver: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> outPixels: array<vec4<f32>>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= params.pixelCount) {
    return;
  }
  let d = dstBase[gid.x];
  let s = srcOver[gid.x] * params.opacity;
  let invA = 1.0 - s.a;
  outPixels[gid.x] = vec4<f32>(s.rgb + d.rgb * invA, s.a + d.a * invA);
}
`;
