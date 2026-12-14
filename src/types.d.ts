declare module 'gltf-validator' {
  export function validateBytes(
    bytes: Uint8Array,
    options?: Record<string, unknown>,
  ): Promise<{
    issues: {
      numErrors: number;
      numWarnings: number;
      messages: { code: string; message: string; severity: number; pointer?: string }[];
    };
  }>;
  const _default: { validateBytes: typeof validateBytes };
  export default _default;
}

declare module 'meshoptimizer/meshopt_decoder.mjs' {
  export const MeshoptDecoder: typeof import('meshoptimizer').MeshoptDecoder;
}
