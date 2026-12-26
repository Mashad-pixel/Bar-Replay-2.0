/*
 * Shader by XorDev (https://x.com/XorDev), ported for Orbkit with the author's
 * permission. Non-commercial use only, with attribution to XorDev; keep this
 * notice with the file. Orbkit's runtime (orbkit-core.tsx) is MIT-licensed.
 */
import { ShaderOrb, type OrbVariant, type ShaderOrbProps } from "./orbkit-core";

const OCTANT_FRAG = `
#define STEPS 50
#define AA 1

float octantFold;
float octantFreq;
float octantExposure;

vec3 octantRender(vec2 fragCoord) {
  vec2 uv = (2.0 * fragCoord - uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(0.0, 0.0, uP_camDist);
  vec3 rd = normalize(vec3(uv, -uP_focal));
  float wander = uP_wander;
  vec3 axis = normalize(cos(wander + vec3(0.0, 2.0, 4.0)));
  vec3 acc = vec3(0.0);
  float T = 1.0;
  float z = max(uP_camDist - uP_envRadius * 1.3, 0.0);
  float zEnd = uP_camDist + uP_envRadius * 1.3;

  for (int it = 0; it < STEPS; it++) {
    vec3 p = ro + rd * z;
    vec3 a = dot(axis, p) * axis - cross(axis, p);
    a = mix(a, abs(a), octantFold);
    a = mix(a, max(a, a.yzx), uP_crease);
    float d = uP_stepScale * length(cos(a * octantFreq));
    d = max(d, uP_envRadius * 0.004);

    float zRel = z - (uP_camDist - uP_envRadius);
    vec3 w = cos(uP_hue * zRel + vec3(0.0, 2.0, 3.0) * uP_spread) + 1.0;
    w /= d * max(z, 0.05);
    w = min(w, vec3(uP_stepClamp));

    float envInner = uP_envRadius * min(uP_envCore, 1.119);
    float envOuter = max(uP_envRadius * 1.12, envInner + 1e-4);
    float env = 1.0 - smoothstep(envInner, envOuter, length(p));
    w = (w + uP_fill) * env;
    acc += T * w;
    T *= exp(-dot(w, vec3(0.299, 0.587, 0.114)) * uP_scatter);
    z += d;
    if (T < 0.004 || z > zEnd) break;
  }
  return acc;
}

void main() {
  octantFold = clamp(uP_fold * (1.0 + 0.3 * uInput), 0.0, 1.0);
  octantFreq = uP_freq * (1.0 + 0.25 * uInput);
  octantExposure = uP_exposure * (1.0 - 0.35 * uOutput);
  vec3 acc = octantRender(gl_FragCoord.xy);

  vec3 col = tanh3(acc / max(octantExposure, 0.01));
  col = pow(clamp(col, 0.0, 1.0), vec3(uP_contrast));
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, uP_saturation);
  col *= uC_tint;

  float peak = max(col.r, max(col.g, col.b));
  float a = clamp(peak * uP_alphaGain, 0.0, 1.0);

  vec3 mrd = normalize(vec3(orbUV(), -uP_focal));
  float closest = length(cross(vec3(0.0, 0.0, uP_camDist), mrd));
  float band = mix(0.35, 0.012, clamp(uP_edge, 0.0, 1.0));
  float mask = 1.0 - smoothstep(uP_envRadius * (1.0 - band), uP_envRadius * 1.005, closest);
  col *= mask;
  a *= mask;

  float r2d = length(orbUV());
  float fade = 1.0 - smoothstep(min(uP_edgeFade, 0.999), max(1.0, uP_edgeFade + 0.02), r2d);
  col *= fade;
  a *= fade;

  gl_FragColor = vec4(col, a);
}
`;

export const shdr18Orb: OrbVariant = {
  key: "shdr-18",
  label: "SHDR-18",
  note: "a crystal folded out of one eighth of space, tumbling",
  frag: OCTANT_FRAG,
  params: [
    { key: "wander", label: "Tumble", min: 0, max: 5, step: 0.02, default: 0.5, integrate: true },
    { key: "camDist", label: "Camera distance", min: 1, max: 50, step: 0.3, default: 4 },
    { key: "focal", label: "Lens", min: 0.15, max: 15, step: 0.05, default: 1.5 },
    { key: "fold", label: "Octant fold", min: 0, max: 1, step: 0.01, default: 1 },
    { key: "crease", label: "Diagonal crease", min: 0, max: 1, step: 0.01, default: 1 },
    { key: "freq", label: "Crystal frequency", min: 0.1, max: 20, step: 0.05, default: 5 },
    { key: "stepScale", label: "Step scale", min: 0.02, max: 2, step: 0.01, default: 0.3 },
    { key: "hue", label: "Depth hue", min: 0, max: 4, step: 0.01, default: 1.5 },
    { key: "spread", label: "Colour spread", min: 0, max: 3, step: 0.02, default: 1 },
    { key: "envRadius", label: "Envelope radius", min: 0.15, max: 15, step: 0.1, default: 2.1 },
    { key: "envCore", label: "Envelope core", min: 0.3, max: 1.02, step: 0.01, default: 0.9 },
    { key: "fill", label: "Body fill", min: 0, max: 20, step: 0.01, default: 0.02 },
    { key: "stepClamp", label: "Step clamp", min: 1, max: 2000, step: 1, default: 40 },
    { key: "scatter", label: "Diffusion", min: 0, max: 0.2, step: 0.001, default: 0.004 },
    { key: "exposure", label: "Exposure", min: 0.2, max: 500, step: 0.5, default: 18 },
    { key: "contrast", label: "Contrast", min: 0.15, max: 15, step: 0.05, default: 1.2 },
    { key: "saturation", label: "Saturation", min: 0, max: 4, step: 0.02, default: 1.25 },
    { key: "alphaGain", label: "Alpha gain", min: 0.05, max: 15, step: 0.1, default: 2 },
    { key: "edge", label: "Edge sharpness", min: 0, max: 1, step: 0.01, default: 1 },
    { key: "edgeFade", label: "Halo falloff", min: 0.1, max: 3, step: 0.015, default: 0.98 }
  ],
  colors: [{ key: "tint", label: "Tint", default: "#ffffff" }],
  statePresets: {
    idle: { wander: 0.5, fold: 1, crease: 1, freq: 5, exposure: 18, scatter: 0.004, alphaGain: 2 },
    thinking: { wander: 1.08, focal: 2.7, fold: 0.91, crease: 1, freq: 4.1, stepClamp: 1200, scatter: 0.02, exposure: 26, alphaGain: 2 },
    speaking: { wander: 0.7, fold: 1, crease: 1, freq: 6.05, stepScale: 0.51, hue: 2, envCore: 0.49, exposure: 8, scatter: 0.002, saturation: 2, alphaGain: 2.7 }
  },
  stateColors: {
    idle: { tint: "#ffffff" },
    thinking: { tint: "#9db8ff" },
    speaking: { tint: "#ffc492" }
  }
};

export type Shdr18Props = Omit<ShaderOrbProps, "variant">;
export function Shdr18({ size = 280, ...rest }: Shdr18Props) {
  return <ShaderOrb variant={shdr18Orb} size={size} {...rest} />;
}
export default Shdr18;
