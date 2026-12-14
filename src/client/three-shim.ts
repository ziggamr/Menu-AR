// @ts-expect-error three-real is resolved via Vite alias to node_modules/three/build/three.module.js
export * from 'three-real';

// Legacy Three.js encoding constants expected by mind-ar@1.2.5
export const LinearEncoding = 3000;
export const sRGBEncoding = 3001;
