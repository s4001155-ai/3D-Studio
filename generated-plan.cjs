'use strict';

const partKinds = ['box', 'cylinder', 'sphere', 'profile'];
const alignments = ['min', 'max', 'both', 'center', 'before', 'after', 'offset'];
const faceAlignment = {
  top: ['center', 'after', 'center'], bottom: ['center', 'before', 'center'],
  left: ['before', 'center', 'center'], right: ['after', 'center', 'center'],
  front: ['center', 'center', 'after'], back: ['center', 'center', 'before']
};

function validVector(value, min, max) {
  return Array.isArray(value) && value.length === 3 && value.every(n => Number.isFinite(n) && n >= min && n <= max);
}

// Project the three local dimensions onto world axes using the editor's XYZ Euler order.
function rotatedBoxSize(size, rotation) {
  const [x, y, z] = rotation.map(degrees => degrees * Math.PI / 180);
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  const axes = [
    [c*e, -c*f, d],
    [a*f+b*e*d, a*e-b*f*d, -b*c],
    [b*f-a*e*d, b*e+a*f*d, a*c]
  ];
  return axes.map(axis => axis.reduce((total, coefficient, i) => total + Math.abs(coefficient) * size[i], 0));
}

function anchorCoordinate(alignment, center, parentHalf, ownHalf, offset) {
  switch (alignment) {
    case 'min': return center - parentHalf + ownHalf;
    case 'max': return center + parentHalf - ownHalf;
    case 'before': return center - parentHalf - ownHalf;
    case 'after': return center + parentHalf + ownHalf;
    case 'offset': return center + offset;
    default: return center;
  }
}

// "both" repeats the same part at opposite faces. A child of a repeated part
// is attached to each instance, so later references still use source indices.
function anchorPositions(anchor, placed, dimensions, offset, budget) {
  if (!anchor || !Number.isInteger(anchor.part) || anchor.part < 0 || anchor.part >= placed.length) return null;
  const hasFace = anchor.face !== undefined;
  if (hasFace === (anchor.align !== undefined)) return null;
  const alignment = hasFace && typeof anchor.face === 'string' && Object.hasOwn(faceAlignment, anchor.face) ? faceAlignment[anchor.face] : anchor.align;
  if (!Array.isArray(alignment) || alignment.length !== 3 || !alignment.every(v => alignments.includes(v))) return null;
  const parent = placed[anchor.part];
  const axes = alignment.map(v => v === 'both' ? ['min', 'max'] : [v]);
  const count = axes.reduce((product, options) => product * options.length, parent.positions.length);
  if (count > budget) return [];
  const positions = [];
  for (const center of parent.positions) {
    for (const x of axes[0]) for (const y of axes[1]) for (const z of axes[2]) {
      positions.push([x, y, z].map((alignment, i) =>
        anchorCoordinate(alignment, center[i], parent.dimensions[i] / 2, dimensions[i] / 2, offset[i])));
    }
  }
  return positions;
}

function geometryKey(part) {
  // A different starting point or winding describes the same closed contour.
  const edges = part.outline?.map((point, index, points) => {
    const next = points[(index + 1) % points.length];
    return JSON.stringify([point, next].sort());
  }).sort();
  return JSON.stringify([part.kind, part.size, part.position, part.rotation, edges]);
}

function resolveObjectPlan(plan) {
  if (typeof plan.name !== 'string' || !plan.name.trim() || plan.name.length > 80 ||
      !Array.isArray(plan.parts) || !plan.parts.length || plan.parts.length > 8) return { error: 'output', reason: 'Нужны короткое имя и массив от 1 до 8 описаний деталей.' };
  const parts = [], placed = [];
  const geometries = new Set();
  for (const raw of plan.parts) {
    if (!raw || typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 80 ||
        !partKinds.includes(raw.kind)) return { error: 'output', reason: 'Проверь имена деталей и виды box, cylinder, sphere или profile.' };
    const position = raw.position === undefined ? [0, 0, 0] : raw.position;
    const rotation = raw.rotation === undefined ? [0, 0, 0] : raw.rotation;
    if (!validVector(position, -300, 300) || !validVector(rotation, -360, 360)) return { error: 'output', reason: 'Положение задаётся тремя координатами от −300 до 300 мм, поворот — тремя углами от −360 до 360°.' };
    const part = { name: raw.name, kind: raw.kind, size: raw.size, position, rotation };
    if (raw.kind === 'profile') {
      const points = raw.outline;
      if (!Array.isArray(points) || points.length < 3 || points.length > 25) return { error: 'output', reason: 'У profile обязательно поле outline, от 3 до 24 вершин по внешней границе.' };
      if (!points.every(point => Array.isArray(point) && point.length === 2 &&
          point.every(v => Number.isFinite(v) && Math.abs(v) <= 300))) return { error: 'output', reason: 'Укажи координаты точек контура парами [x,y] в миллиметрах в диапазоне от −300 до 300.' };
      const first = points[0], last = points[points.length - 1];
      const contour = first[0] === last[0] && first[1] === last[1] ? points.slice(0, -1) : points;
      if (contour.length < 3 || contour.length > 24) return { error: 'output', reason: 'Проверь число вершин после удаления замыкающей точки: минимум 3 и максимум 24.' };
      if (new Set(contour.map(point => point.join(','))).size !== contour.length) {
        return { error: 'output', reason: 'Вершина контура повторяется. Обойди границу силуэта один раз, с разными вершинами, сохраняя исходные размеры.' };
      }
      const xs = contour.map(point => point[0]), ys = contour.map(point => point[1]);
      const xmin = Math.min(...xs), ymin = Math.min(...ys);
      part.size = [Math.max(...xs) - xmin, Math.max(...ys) - ymin, raw.thickness];
      if (!validVector(part.size, 0.1, 300)) return { error: 'output', reason: 'Габариты контура по X и Y и толщина thickness должны быть от 0.1 до 300 мм.' };
      part.outline = contour.map(([x, y]) => [(x - xmin) / part.size[0], (y - ymin) / part.size[1]]);
    } else {
      if (!validVector(part.size, 0.1, 300)) return { error: 'output', reason: 'Все три размера примитива должны быть положительными числами от 0.1 до 300 мм. Направление задаёт привязка или положение.' };
      if (raw.outline !== undefined && !(Array.isArray(raw.outline) && raw.outline.length === 0)) return { error: 'output', reason: 'У примитивов box, sphere и cylinder поле outline нужно опустить.' };
    }
    const dimensions = rotatedBoxSize(part.size, rotation);
    const positions = raw.anchor === undefined
      ? [[position[0], position[1] + dimensions[1] / 2, position[2]]]
      : anchorPositions(raw.anchor, placed, dimensions, position, 8 - parts.length);
    if (!positions) return { error: 'output', reason: 'anchor.part должен ссылаться на ранее заданную деталь. Для первой детали опусти anchor. Задай ровно одно: face или три значения align.' };
    if (!positions.length || parts.length + positions.length > 8) return { error: 'output', reason: 'После применения both получилось более 8 физических деталей. Одна повторяемая запись уже создаёт все свои экземпляры. Удали лишние записи, сохрани форму и количество элементов из описания.' };
    if (!positions.every(v => validVector(v, -300, 300))) return { error: 'output', reason: 'Привязки вывели центр за диапазон координат ±300 мм. Пересчитай положение деталей.' };
    for (const [index, center] of positions.entries()) {
      const name = positions.length > 1 ? part.name.slice(0, 77) + ' ' + (index + 1) : part.name;
      const instance = { ...part, name, position: center };
      const key = geometryKey(instance);
      if (geometries.has(key)) return { error: 'output', reason: 'Несколько одинаковых деталей полностью совпали в пространстве. Исправь привязки так, чтобы запрошенные экземпляры занимали разные места.' };
      geometries.add(key);
      parts.push(instance);
    }
    placed.push({ positions, dimensions });
  }
  return { name: plan.name, parts };
}

module.exports = { alignments, faceAlignment, resolveObjectPlan };
