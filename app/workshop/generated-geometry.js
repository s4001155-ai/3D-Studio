import { baked } from './geometry.js';

const kinds = new Set(['box', 'cylinder', 'sphere', 'profile']);
const epsilon = 1e-8;

function isName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 80 && !/[\u0000-\u001f\u007f]/u.test(value);
}

function isTuple(value, length, min, max) {
  return Array.isArray(value) && value.length === length &&
    Array.from(value).every(n => Number.isFinite(n) && n >= min && n <= max);
}

function turn(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function intersects(a, b, c, d) {
  for (const axis of [0, 1]) {
    if (Math.max(a[axis], b[axis]) < Math.min(c[axis], d[axis]) - epsilon ||
        Math.max(c[axis], d[axis]) < Math.min(a[axis], b[axis]) - epsilon) return false;
  }
  const orientation = n => Math.abs(n) <= epsilon ? 0 : Math.sign(n);
  return orientation(turn(a, b, c)) * orientation(turn(a, b, d)) <= 0 &&
    orientation(turn(c, d, a)) * orientation(turn(c, d, b)) <= 0;
}

function checkedOutline(outline) {
  if (!Array.isArray(outline) || outline.length < 3 || outline.length > 24 ||
      !Array.from(outline).every(point => isTuple(point, 2, 0, 1))) {
    throw Error('Для профиля нужны от 3 до 24 вершин с координатами от 0 до 1.');
  }
  const points = [];
  let twiceArea = 0;
  for (let i = 0; i < outline.length; i++) {
    const prev = outline[(i + outline.length - 1) % outline.length];
    const a = outline[i], b = outline[(i + 1) % outline.length];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= epsilon) throw Error('В профиле повторяются вершины.');
    twiceArea += a[0] * b[1] - a[1] * b[0];
    if (Math.abs(turn(prev, a, b)) > epsilon) {
      points.push(a);
    } else {
      // Remove redundant points on straight runs. A reversal overlaps the preceding edge.
      const direction = (a[0] - prev[0]) * (b[0] - a[0]) + (a[1] - prev[1]) * (b[1] - a[1]);
      if (direction <= 0) throw Error('В профиле накладываются соседние рёбра.');
    }
  }
  if (points.length < 3 || Math.abs(twiceArea) <= epsilon) throw Error('Слишком малая площадь профиля.');
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue; // Edges sharing a vertex are neighbours.
      if (intersects(points[i], points[i+1], points[j], points[(j+1) % points.length])) {
        throw Error('Контур профиля пересекает или касается самого себя.');
      }
    }
  }
  return points;
}

function profileGeometry(T, outline, size) {
  const xs = outline.map(p => p[0]), ys = outline.map(p => p[1]);
  const xmin = Math.min(...xs), ymin = Math.min(...ys);
  const spanX = Math.max(...xs) - xmin, spanY = Math.max(...ys) - ymin;
  const polygon = outline.map(([x, y]) => new T.Vector2(
    ((x-xmin)/spanX - 0.5) * size[0], ((y-ymin)/spanY - 0.5) * size[1]
  ));
  const extrusion = new T.ExtrudeGeometry(new T.Shape(polygon), { depth: size[2], bevelEnabled: false });
  // ObjectLoader rebuilds parametric geometries from their constructor arguments.
  const geometry = baked(extrusion);
  geometry.translate(0, 0, -size[2] / 2);
  return geometry;
}

export function buildGeneratedObject(THREE, description) {
  if (!isName(description?.name) || !Array.isArray(description.parts) ||
      description.parts.length < 1 || description.parts.length > 8) {
    throw Error('Объекту нужны название и от 1 до 8 деталей.');
  }
  // Validate the entire description before allocating any Three.js resources.
  const parts = [];
  for (const part of description.parts) {
    if (!isName(part?.name) || !kinds.has(part.kind)) throw Error('Неизвестный тип детали или отсутствует название.');
    if (!isTuple(part.size, 3, 0.1, 300)) throw Error('Каждый размер детали должен быть от 0,1 до 300 мм.');
    if (!isTuple(part.position, 3, -300, 300) || !isTuple(part.rotation, 3, -360, 360)) {
      throw Error('Допустимые координаты детали — от −300 до 300 мм, повороты — от −360 до 360°.');
    }
    let outline;
    if (part.kind === 'profile') {
      outline = checkedOutline(part.outline);
    } else if (part.outline !== undefined && !(Array.isArray(part.outline) && part.outline.length === 0)) {
      throw Error('Задать контур можно только для профиля.');
    }
    parts.push({ ...part, outline });
  }
  const group = new THREE.Group();
  group.name = description.name.trim();
  for (const part of parts) {
    const [width, height, depth] = part.size;
    let geometry;
    switch (part.kind) {
      case 'box': geometry = new THREE.BoxGeometry(width, height, depth); break;
      case 'cylinder': geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 32); break;
      case 'sphere': geometry = new THREE.SphereGeometry(0.5, 32, 16); break;
      case 'profile': geometry = profileGeometry(THREE, part.outline, part.size); break;
    }
    const material = new THREE.MeshStandardMaterial({ color: 0x59b6e8, roughness: 0.65 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = part.name.trim();
    if (part.kind === 'cylinder' || part.kind === 'sphere') mesh.scale.set(width, height, depth);
    mesh.position.fromArray(part.position);
    mesh.rotation.set(...part.rotation.map(THREE.MathUtils.degToRad));
    group.add(mesh);
  }
  return group;
}
