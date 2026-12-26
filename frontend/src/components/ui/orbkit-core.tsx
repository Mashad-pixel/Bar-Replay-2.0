"use client";

import React, { useEffect, useRef, useState } from "react";

export type OrbState = "idle" | "thinking" | "speaking";
export type OrbWrapper =
  | "none"
  | "glass"
  | "ring"
  | "dotted"
  | "ticks"
  | "reticle"
  | "grid"
  | "halftone"
  | "scanlines";

export interface OrbParamSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  integrate?: boolean;
}

export interface OrbColorSpec {
  key: string;
  label: string;
  default: string;
}

export interface OrbVariant {
  key: string;
  label: string;
  note: string;
  frag: string;
  params: OrbParamSpec[];
  colors: OrbColorSpec[];
  statePresets: Record<OrbState, Record<string, number>>;
  stateColors?: Partial<Record<OrbState, Record<string, string>>>;
}

export interface ShaderOrbProps {
  variant: OrbVariant;
  size?: number;
  state?: OrbState;
  params?: Partial<Record<string, number>>;
  colors?: Partial<Record<string, string>>;
  statePresets?: Partial<Record<OrbState, Record<string, number>>>;
  stateColors?: Partial<Record<OrbState, Record<string, string>>>;
  stateVolumes?: Partial<Record<OrbState, { input: number; output: number }>>;
  volumes?: { input?: number; output?: number };
  wrapper?: OrbWrapper;
  wrapperColor?: string;
  paused?: boolean;
  pauseOffscreen?: boolean;
  maxDpr?: number;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  onError?: (error: Error) => void;
}

export interface CompiledOrbPipeline {
  vs: WebGLShader;
  fs: WebGLShader;
  prog: WebGLProgram;
  buf: WebGLBuffer;
  uRes: WebGLUniformLocation | null;
  uInput: WebGLUniformLocation | null;
  uOutput: WebGLUniformLocation | null;
  uParams: Record<string, WebGLUniformLocation | null>;
  uColors: Record<string, WebGLUniformLocation | null>;
  dispose: () => void;
}

const VERT_SRC = `
attribute vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

function hexToRgb01(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [1, 1, 1];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function buildFragmentSource(variant: OrbVariant): string {
  const paramUniforms = variant.params
    .map((p) => `uniform float uP_${p.key};`)
    .join("\n");
  const colorUniforms = variant.colors
    .map((c) => `uniform vec3 uC_${c.key};`)
    .join("\n");

  return `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;
uniform float uInput;
uniform float uOutput;
${paramUniforms}
${colorUniforms}

vec2 orbUV() {
  return (2.0 * gl_FragCoord.xy - uRes) / min(uRes.x, uRes.y);
}

vec3 tanh3(vec3 x) {
  vec3 e = exp(2.0 * clamp(x, -10.0, 10.0));
  return (e - 1.0) / (e + 1.0);
}

${variant.frag}
`;
}

/**
 * Compiles vertex & fragment shaders, links the WebGL program, and uploads quad geometry.
 * Automatically frees any partially allocated WebGL handles if compilation, linking, or
 * buffer initialization fails.
 */
export function initOrbWebGL(gl: WebGLRenderingContext, variant: OrbVariant): CompiledOrbPipeline {
  let vs: WebGLShader | null = null;
  let fs: WebGLShader | null = null;
  let prog: WebGLProgram | null = null;
  let buf: WebGLBuffer | null = null;

  const dispose = () => {
    try {
      if (buf) {
        gl.deleteBuffer(buf);
        buf = null;
      }
      if (prog) {
        gl.deleteProgram(prog);
        prog = null;
      }
      if (vs) {
        gl.deleteShader(vs);
        vs = null;
      }
      if (fs) {
        gl.deleteShader(fs);
        fs = null;
      }
    } catch {
      // Ignore cleanup errors when context is already lost.
    }
  };

  try {
    const compile = (type: number, source: string, label: string): WebGLShader => {
      const sh = gl.createShader(type);
      if (!sh) {
        throw new Error(`Failed to create ${label} shader`);
      }
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh) || `${label} shader compile error`;
        gl.deleteShader(sh);
        throw new Error(`${label} shader compilation failed: ${log}`);
      }
      return sh;
    };

    vs = compile(gl.VERTEX_SHADER, VERT_SRC, "vertex");
    fs = compile(gl.FRAGMENT_SHADER, buildFragmentSource(variant), "fragment");

    prog = gl.createProgram();
    if (!prog) {
      throw new Error("Failed to create WebGL shader program");
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const linkLog = gl.getProgramInfoLog(prog) || "Program linking failed";
      throw new Error(`WebGL program link failed: ${linkLog}`);
    }

    gl.useProgram(prog);

    buf = gl.createBuffer();
    if (!buf) {
      throw new Error("Failed to allocate WebGL vertex buffer");
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const loc = gl.getAttribLocation(prog, "aPos");
    if (loc < 0) {
      throw new Error("Vertex attribute aPos missing from linked WebGL program");
    }
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, "uRes");
    const uInput = gl.getUniformLocation(prog, "uInput");
    const uOutput = gl.getUniformLocation(prog, "uOutput");
    const uParams: Record<string, WebGLUniformLocation | null> = {};
    const uColors: Record<string, WebGLUniformLocation | null> = {};

    for (const p of variant.params) {
      uParams[p.key] = gl.getUniformLocation(prog, `uP_${p.key}`);
    }
    for (const c of variant.colors) {
      uColors[c.key] = gl.getUniformLocation(prog, `uC_${c.key}`);
    }

    return { vs, fs, prog, buf, uRes, uInput, uOutput, uParams, uColors, dispose };
  } catch (err) {
    dispose();
    throw err;
  }
}

function resolveFallbackTint(
  variant: OrbVariant,
  state: OrbState,
  colors?: Partial<Record<string, string>>,
  stateColors?: Partial<Record<OrbState, Record<string, string>>>
): string {
  const primaryKey = variant.colors[0]?.key ?? "tint";
  const candidate =
    colors?.[primaryKey] ??
    stateColors?.[state]?.[primaryKey] ??
    variant.stateColors?.[state]?.[primaryKey] ??
    variant.colors[0]?.default;
  if (candidate && candidate.toLowerCase() !== "#ffffff") {
    return candidate;
  }
  if (state === "thinking") return "#9db8ff";
  if (state === "speaking") return "#ffc492";
  return "#67e8f9";
}

export function ShaderOrb({
  variant,
  size = 280,
  state = "idle",
  params,
  colors,
  statePresets,
  stateColors,
  stateVolumes,
  volumes,
  wrapper = "none",
  wrapperColor = "currentColor",
  paused = false,
  pauseOffscreen = true,
  maxDpr = 2,
  className = "",
  style,
  ariaLabel,
  onError,
}: ShaderOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [restoreCount, setRestoreCount] = useState(0);

  const propsRef = useRef({
    state,
    params,
    colors,
    statePresets,
    stateColors,
    stateVolumes,
    volumes,
    paused,
    maxDpr,
    size,
    onError,
  });
  propsRef.current = {
    state,
    params,
    colors,
    statePresets,
    stateColors,
    stateVolumes,
    volumes,
    paused,
    maxDpr,
    size,
    onError,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let pipeline: CompiledOrbPipeline | null = null;
    let observer: IntersectionObserver | null = null;
    let rafId = 0;
    let disposed = false;

    const failGracefully = (err: unknown) => {
      cancelAnimationFrame(rafId);
      observer?.disconnect();
      pipeline?.dispose();
      pipeline = null;
      const error = err instanceof Error ? err : new Error(String(err || "WebGL initialization error"));
      if (!disposed) {
        setWebglError(error.message);
        propsRef.current.onError?.(error);
      }
    };

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      failGracefully(new Error("WebGL context lost"));
    };

    const handleContextRestored = () => {
      if (!disposed) {
        setWebglError(null);
        setRestoreCount((c) => c + 1);
      }
    };

    canvas.addEventListener("webglcontextlost", handleContextLost, false);
    canvas.addEventListener("webglcontextrestored", handleContextRestored, false);

    try {
      const ctxAttrs: WebGLContextAttributes = {
        alpha: true,
        premultipliedAlpha: true,
        antialias: true,
      };
      const gl =
        (canvas.getContext("webgl", ctxAttrs) as WebGLRenderingContext | null) ||
        (canvas.getContext("experimental-webgl", ctxAttrs) as WebGLRenderingContext | null);

      if (!gl) {
        throw new Error("WebGL context unavailable in this browser or GPU.");
      }

      const compiled = initOrbWebGL(gl, variant);
      pipeline = compiled;
      setWebglError(null);

      const currentParams: Record<string, number> = {};
      const integrated: Record<string, number> = {};
      for (const p of variant.params) {
        currentParams[p.key] = p.default;
        if (p.integrate) integrated[p.key] = 0;
      }

      const currentColors: Record<string, [number, number, number]> = {};
      for (const c of variant.colors) {
        currentColors[c.key] = hexToRgb01(c.default);
      }

      let liveIn = 0;
      let liveOut = 0.2;
      let inView = true;
      if (pauseOffscreen && typeof IntersectionObserver !== "undefined") {
        observer = new IntersectionObserver(
          (entries) => {
            inView = entries[0]?.isIntersecting ?? true;
          },
          { threshold: 0.01 }
        );
        observer.observe(canvas);
      }

      let lastTs = 0;

      const frame = (now: number) => {
        if (disposed) return;
        if (typeof gl.isContextLost === "function" && gl.isContextLost()) {
          failGracefully(new Error("WebGL context lost during render"));
          return;
        }
        rafId = requestAnimationFrame(frame);
        if (!lastTs) lastTs = now;
        const dt = Math.min((now - lastTs) / 1000, 0.05);
        lastTs = now;

        const cur = propsRef.current;
        if (cur.paused || !inView) return;

        const dpr = Math.min(window.devicePixelRatio || 1, cur.maxDpr);
        const px = Math.max(1, Math.round(cur.size * dpr));
        if (canvas.width !== px || canvas.height !== px) {
          canvas.width = px;
          canvas.height = px;
        }

        const k = 1 - Math.exp(-dt * 7.5);
        const basePreset = variant.statePresets[cur.state] || {};
        const customPreset = cur.statePresets?.[cur.state] || {};

        for (const p of variant.params) {
          const target =
            cur.params?.[p.key] ??
            customPreset[p.key] ??
            basePreset[p.key] ??
            p.default;
          currentParams[p.key] += (target - currentParams[p.key]) * k;
          if (p.integrate) {
            integrated[p.key] += dt * currentParams[p.key];
          }
        }

        const baseCol = variant.stateColors?.[cur.state] || {};
        const customCol = cur.stateColors?.[cur.state] || {};
        for (const c of variant.colors) {
          const hex = cur.colors?.[c.key] ?? customCol[c.key] ?? baseCol[c.key] ?? c.default;
          const rgb = hexToRgb01(hex);
          for (let i = 0; i < 3; i++) {
            currentColors[c.key][i] += (rgb[i] - currentColors[c.key][i]) * k;
          }
        }

        const sec = now * 0.001;
        const sv = cur.stateVolumes?.[cur.state];
        const synthIn =
          cur.state === "speaking"
            ? 0.2 + 0.08 * Math.sin(sec * 3.0)
            : cur.state === "thinking"
            ? 0.12 + 0.06 * Math.sin(sec * 2.1)
            : 0.02 * (0.5 + 0.5 * Math.sin(sec));
        const synthOut =
          cur.state === "speaking"
            ? Math.max(0.15, Math.min(1, 0.7 + 0.2 * Math.sin(sec * 7.2)))
            : cur.state === "thinking"
            ? 0.4 + 0.15 * Math.sin(sec * 2.8)
            : 0.16 + 0.06 * Math.sin(sec * 1.1);

        const tIn = cur.volumes?.input ?? sv?.input ?? synthIn;
        const tOut = cur.volumes?.output ?? sv?.output ?? synthOut;
        liveIn += (tIn - liveIn) * (1 - Math.exp(-dt * 12));
        liveOut += (tOut - liveOut) * (1 - Math.exp(-dt * 12));

        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        gl.uniform2f(compiled.uRes, canvas.width, canvas.height);
        gl.uniform1f(compiled.uInput, liveIn);
        gl.uniform1f(compiled.uOutput, liveOut);

        for (const p of variant.params) {
          gl.uniform1f(compiled.uParams[p.key], p.integrate ? integrated[p.key] : currentParams[p.key]);
        }
        for (const c of variant.colors) {
          gl.uniform3fv(compiled.uColors[c.key], currentColors[c.key]);
        }

        gl.drawArrays(gl.TRIANGLES, 0, 6);
      };

      rafId = requestAnimationFrame(frame);
    } catch (err) {
      failGracefully(err);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      observer?.disconnect();
      canvas.removeEventListener("webglcontextlost", handleContextLost, false);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored, false);
      pipeline?.dispose();
      pipeline = null;
    };
  }, [variant, pauseOffscreen, restoreCount]);

  const fallbackTint = resolveFallbackTint(variant, state, colors, stateColors);
  const pulseLevel = Math.min(
    1,
    Math.max(0, (volumes?.input ?? 0) * 0.75 + (volumes?.output ?? 0.2) * 0.55)
  );
  const fallbackScale = 0.92 + pulseLevel * 0.14;

  return (
    <div
      className={className}
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
      style={{
        position: "relative",
        width: size,
        height: size,
        borderRadius: "9999px",
        color: wrapperColor,
        boxShadow:
          wrapper === "ring"
            ? `0 0 0 1.5px ${wrapperColor}`
            : wrapper === "glass"
            ? "inset 0 1px 18px rgba(255,255,255,0.18), 0 16px 40px rgba(0,0,0,0.4)"
            : undefined,
        ...style,
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          display: webglError ? "none" : "block",
          width: "100%",
          height: "100%",
          borderRadius: "9999px",
        }}
      />
      {webglError && (
        <div
          data-testid="orb-webgl-fallback"
          data-orb-state={state}
          title={ariaLabel || variant.label}
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "9999px",
            overflow: "hidden",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transform: `scale(${fallbackScale.toFixed(3)})`,
            transition: "transform 120ms ease-out, box-shadow 250ms ease",
            background: `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.92) 0%, ${fallbackTint} 36%, rgba(37,99,235,0.55) 68%, rgba(12,15,20,0.15) 100%)`,
            boxShadow: `0 0 ${Math.round(size * 0.28)}px ${fallbackTint}66, inset 0 0 ${Math.round(size * 0.18)}px rgba(255,255,255,0.45)`,
          }}
        />
      )}
    </div>
  );
}
