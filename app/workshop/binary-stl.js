import { STLExporter } from 'three/addons/exporters/STLExporter.js';

// A negative world determinant reverses triangle winding. Three.js compensates
// when rendering, but STLExporter 0.161 writes the reflected order unchanged.
// Fix only the exported bytes. Original and mirrored meshes may share geometry.
export function binarySTL(root) {
  root.updateWorldMatrix(true, true);
  const data = new STLExporter().parse(root, { binary: true });
  // STLExporter writes one contiguous range per mesh, in traversal order.
  // Binary STL starts with an 80-byte header and a four-byte face count.
  const faceBytes = 50;
  let offset = 84;
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry;
    const count = (geometry.index ?? geometry.getAttribute('position')).count / 3;
    const end = offset + count * faceBytes;
    if (mesh.matrixWorld.determinant() < 0) {
      for (let face = offset; face < end; face += faceBytes) {
        // Each record contains a normal, vertices A/B/C and two attribute bytes.
        for (let axis = 0; axis < 12; axis += 4) {
          const n = face + axis, b = n + 24, c = n + 36;
          data.setFloat32(n, -data.getFloat32(n, true), true);
          const tmp = data.getUint32(b, true);
          data.setUint32(b, data.getUint32(c, true), true);
          data.setUint32(c, tmp, true);
        }
      }
    }
    offset = end;
  });
  return data;
}
