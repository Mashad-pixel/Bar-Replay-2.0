import { describe, expect, it, vi } from 'vitest';
import { buildFragmentSource, initOrbWebGL } from '../orbkit-core';
import { shdr18Orb } from '../shdr-18';

function createMockGl(overrides?: Partial<{
  failVertexCompile: boolean;
  failFragmentCompile: boolean;
  failProgramLink: boolean;
  failBuffer: boolean;
  missingAttrib: boolean;
}>) {
  let shaderSeq = 0;
  const deletedShaders: unknown[] = [];
  const deletedPrograms: unknown[] = [];
  const deletedBuffers: unknown[] = [];

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,

    createShader: vi.fn((type: number) => ({ id: ++shaderSeq, type })),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn((sh: { type: number }) => {
      if (sh.type === 0x8b31 && overrides?.failVertexCompile) return false;
      if (sh.type === 0x8b30 && overrides?.failFragmentCompile) return false;
      return true;
    }),
    getShaderInfoLog: vi.fn(() => 'mock shader error'),
    deleteShader: vi.fn((sh: unknown) => deletedShaders.push(sh)),

    createProgram: vi.fn(() => ({ progId: 1 })),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => !overrides?.failProgramLink),
    getProgramInfoLog: vi.fn(() => 'mock link failure'),
    useProgram: vi.fn(),
    deleteProgram: vi.fn((p: unknown) => deletedPrograms.push(p)),

    createBuffer: vi.fn(() => (overrides?.failBuffer ? null : { bufId: 1 })),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    deleteBuffer: vi.fn((b: unknown) => deletedBuffers.push(b)),

    getAttribLocation: vi.fn(() => (overrides?.missingAttrib ? -1 : 0)),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    getUniformLocation: vi.fn((_p: unknown, name: string) => ({ name })),
  };

  return {
    gl: gl as unknown as WebGLRenderingContext,
    deletedShaders,
    deletedPrograms,
    deletedBuffers,
  };
}

describe('SHDR-18 GLSL smoothstep & shader source validation', () => {
  it('uses inverted smoothstep with strictly ascending envelope edges instead of reversed edges', () => {
    expect(shdr18Orb.frag).not.toContain('smoothstep(uP_envRadius * 1.12, uP_envRadius * uP_envCore');
    expect(shdr18Orb.frag).toContain('float envInner = uP_envRadius * min(uP_envCore, 1.119);');
    expect(shdr18Orb.frag).toContain('float envOuter = max(uP_envRadius * 1.12, envInner + 1e-4);');
    expect(shdr18Orb.frag).toContain('float env = 1.0 - smoothstep(envInner, envOuter, length(p));');
  });

  it('guards fragment float precision fallback for mediump-only WebGL 1 GPUs', () => {
    const src = buildFragmentSource(shdr18Orb);
    expect(src).toContain('#ifdef GL_FRAGMENT_PRECISION_HIGH');
    expect(src).toContain('precision mediump float;');
    expect(src).toContain('uniform float uP_envRadius;');
    expect(src).toContain('uniform float uP_envCore;');
    expect(src).toContain('uniform vec3 uC_tint;');
  });
});

describe('initOrbWebGL error handling and GPU resource cleanup', () => {
  it('compiles and links cleanly when WebGL succeeds', () => {
    const { gl, deletedShaders, deletedPrograms } = createMockGl();
    const pipeline = initOrbWebGL(gl, shdr18Orb);
    expect(pipeline.prog).toBeTruthy();
    expect(pipeline.uParams.envRadius).toBeTruthy();
    expect(deletedShaders).toHaveLength(0);
    expect(deletedPrograms).toHaveLength(0);

    pipeline.dispose();
    expect(deletedShaders).toHaveLength(2);
    expect(deletedPrograms).toHaveLength(1);
  });

  it('cleans up vertex shader and throws descriptive error when fragment shader fails to compile', () => {
    const { gl, deletedShaders } = createMockGl({ failFragmentCompile: true });
    expect(() => initOrbWebGL(gl, shdr18Orb)).toThrow(/fragment shader compilation failed/i);
    // Failing fragment shader + already-compiled vertex shader must both be deleted
    expect(deletedShaders).toHaveLength(2);
  });

  it('checks LINK_STATUS, reports link log, and frees shaders & program on link failure', () => {
    const { gl, deletedShaders, deletedPrograms } = createMockGl({ failProgramLink: true });
    expect(() => initOrbWebGL(gl, shdr18Orb)).toThrow(/WebGL program link failed: mock link failure/i);
    expect(deletedPrograms).toHaveLength(1);
    expect(deletedShaders).toHaveLength(2);
  });

  it('cleans up all resources if buffer allocation or attribute lookup fails', () => {
    const { gl, deletedShaders, deletedPrograms, deletedBuffers } = createMockGl({ missingAttrib: true });
    expect(() => initOrbWebGL(gl, shdr18Orb)).toThrow(/aPos/i);
    expect(deletedBuffers).toHaveLength(1);
    expect(deletedPrograms).toHaveLength(1);
    expect(deletedShaders).toHaveLength(2);
  });
});
