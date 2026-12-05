// Shared, DOM-free helpers for the Thingiverse multipart importer.
export const IMPORT_LIMITS = Object.freeze({
  maxFiles: 40,
  maxFileBytes: 45 * 1024 * 1024,
  maxTotalBytes: 128 * 1024 * 1024,
  maxTriangles: 1_000_000,
  requestTimeoutMs: 60_000,
  manifestBytes: 4 * 1024 * 1024,
});

const abortError = () => new DOMException('Импорт отменён.', 'AbortError');
const timeoutError = () => new DOMException('Сервер не ответил вовремя. Повторите импорт.', 'TimeoutError');

function abortReason(signal) {
  return ['AbortError', 'TimeoutError'].includes(signal?.reason?.name)
    ? signal.reason
    : abortError();
}

export function throwIfAborted(signal) {
  if (signal?.aborted) throw abortReason(signal);
}

function limitError(message) {
  const error = new Error(message);
  error.name = 'ImportLimitError';
  return error;
}

function checkPositiveInteger(value, name) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError('Некорректное ограничение импорта: ' + name);
  }
}

// Also works with a mocked or custom stream that does not observe fetch's signal.
async function abortable(promise, signal) {
  let onAbort;
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(abortReason(signal));
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([promise, aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

function cancelBody(reader, body) {
  try {
    // Never let an unresponsive source's cancellation delay the UI.
    Promise.resolve(reader ? reader.cancel() : body?.cancel()).catch(() => {});
  } catch {}
}

/** Read a bounded response. The deadline covers both response headers and body. */
export async function fetchBytes(url, {
  signal,
  timeoutMs = IMPORT_LIMITS.requestTimeoutMs,
  maxBytes = IMPORT_LIMITS.maxFileBytes,
  onProgress = () => {},
  fetchImpl = globalThis.fetch,
} = {}) {
  checkPositiveInteger(maxBytes, 'maxBytes');
  checkPositiveInteger(timeoutMs, 'timeoutMs');
  throwIfAborted(signal);

  const controller = new AbortController();
  const onAbort = () => controller.abort(abortReason(signal));
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(timeoutError()), timeoutMs);
  let response, reader, completed = false;
  const stopBody = () => cancelBody(reader, response?.body);
  controller.signal.addEventListener('abort', stopBody, { once: true });

  try {
    response = await abortable(fetchImpl(url, { signal: controller.signal }), controller.signal);
    throwIfAborted(controller.signal);
    const header = response.headers.get('content-length');
    const encoding = response.headers.get('content-encoding');
    const declared = header !== null && /^\d+$/.test(header) ? Number(header) : null;
    // A compressed Content-Length cannot describe the decoded response stream.
    const total = (!encoding || encoding.toLowerCase() === 'identity') &&
      Number.isSafeInteger(declared) && declared >= 0 ? declared : null;
    const bodyLimit = response.ok ? maxBytes : Math.min(maxBytes, 16 * 1024);
    if (response.ok && total !== null && total > maxBytes) {
      throw limitError('Размер файла превышает разрешённый лимит. Выберите меньше деталей.');
    }
    if (!response.body?.getReader) {
      throw new Error('Сервер вернул пустой ответ или поток загрузки недоступен.');
    }
    reader = response.body.getReader();
    const chunks = [];
    let loaded = 0;
    if (response.ok) onProgress({ loaded, total });
    while (true) {
      throwIfAborted(controller.signal);
      const { done, value } = await abortable(reader.read(), controller.signal);
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new Error('Некорректный поток загрузки.');
      if (loaded + value.byteLength > bodyLimit) {
        if (!response.ok) throw new Error('Сервер вернул ошибку HTTP ' + response.status);
        throw limitError('Размер файла превышает разрешённый лимит. Выберите меньше деталей.');
      }
      loaded += value.byteLength;
      chunks.push(value);
      if (response.ok) onProgress({ loaded, total });
    }
    throwIfAborted(controller.signal);
    // A mismatched length indicates a truncated/corrupt transfer. Compressed
    // bodies intentionally skip this check because their decoded length differs.
    if (response.ok && total !== null && loaded !== total) {
      throw new Error('Файл загружен не полностью: размер ответа не совпадает.');
    }
    const bytes = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    if (!response.ok) {
      let detail = '';
      try {
        const data = JSON.parse(new TextDecoder().decode(bytes));
        if (typeof data.error === 'string') detail = data.error.slice(0, 240);
      } catch {}
      throw new Error('Ошибка сервера HTTP ' + response.status + (detail ? ': ' + detail : ''));
    }
    completed = true;
    return bytes.buffer;
  } catch (error) {
    if (controller.signal.aborted) throw abortReason(controller.signal);
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
    controller.signal.removeEventListener('abort', stopBody);
    if (!completed) stopBody();
    try { reader?.releaseLock(); } catch {}
  }
}

/** File names are displayed with textContent by the caller, never as markup. */
export function validateManifest(manifest) {
  if (!manifest || !Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error('В этой модели нет доступных STL-деталей.');
  }
  if (manifest.files.length > IMPORT_LIMITS.maxFiles) {
    throw limitError('В модели слишком много STL-деталей (максимум 40).');
  }
  const ids = new Set();
  return manifest.files.map(file => {
    const id = String(file?.id ?? '');
    const name = typeof file?.name === 'string' ? file.name.trim() : '';
    if (!/^\d{1,16}$/.test(id) || ids.has(id) || !name || name.length > 240 || !/\.stl$/i.test(name)) {
      throw new Error('Каталог вернул некорректный список STL-деталей.');
    }
    ids.add(id);
    const candidate = typeof file.size === 'number' || typeof file.size === 'string'
      ? Number(file.size) : NaN;
    const size = Number.isSafeInteger(candidate) && candidate > 0 ? candidate : null;
    return { id, name, size };
  });
}

const floatPattern = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const normalLine = new RegExp('^facet\\s+normal\\s+(' + floatPattern + ')\\s+(' + floatPattern + ')\\s+(' + floatPattern + ')$');
const vertexLine = new RegExp('^vertex\\s+(' + floatPattern + ')\\s+(' + floatPattern + ')\\s+(' + floatPattern + ')$');

function finiteVector(values) {
  const vector = values.map(value => Math.fround(Number(value)));
  if (vector.some(value => !Number.isFinite(value))) {
    throw new Error('STL содержит некорректные координаты или нормали.');
  }
  return vector;
}

function hasTriangleArea(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  return uy * vz - uz * vy !== 0 || uz * vx - ux * vz !== 0 || ux * vy - uy * vx !== 0;
}

function exactBinaryTriangleCount(buffer) {
  if (buffer.byteLength < 84) return null;
  const count = new DataView(buffer).getUint32(80, true);
  return 84 + count * 50 === buffer.byteLength ? count : null;
}

function loaderBuffer(buffer, triangleCount) {
  const binaryCount = exactBinaryTriangleCount(buffer);
  if (binaryCount !== null) {
    if (binaryCount !== triangleCount) throw new Error('Некорректное число треугольников STL.');
    return buffer;
  }
  // THREE 0.161 only looks for "solid" within the first five byte offsets.
  // A validated ASCII file with more leading whitespace would otherwise enter
  // its binary parser and allocate arrays from arbitrary bytes at offset 80.
  // UTF-8 round-tripping after trimStart also handles BOM and Unicode spaces
  // without changing coordinates or using STLLoader's lossy string->byte path.
  // Remove solid names as well: STLLoader scans them for facet/endfacet tokens,
  // which could create unvalidated triangles or make an embedded endsolid name
  // truncate the mesh. The editor uses the manifest's filename for each object.
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).trimStart()
    .replace(/(^|[\r\n])[^\S\r\n]*(solid|endsolid)(?=\s|$)[^\r\n]*/g, '$1$2');
  const normalized = new TextEncoder().encode(text).buffer;
  if (normalized.byteLength > buffer.byteLength || !text.startsWith('solid') ||
      exactBinaryTriangleCount(normalized) !== null) {
    throw new Error('Неоднозначный или повреждённый формат STL.');
  }
  return normalized;
}

/** Validate structure and budgets before STLLoader allocates its geometry arrays. */
export function validateStlBytes(buffer, { maxTriangles = IMPORT_LIMITS.maxTriangles } = {}) {
  if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength) throw new Error('STL-файл пуст.');
  if (!Number.isSafeInteger(maxTriangles) || maxTriangles < 0) throw new TypeError('Некорректный лимит треугольников.');
  const view = new DataView(buffer);
  if (buffer.byteLength >= 84) {
    const count = view.getUint32(80, true);
    if (84 + count * 50 === buffer.byteLength) {
      if (!count) throw new Error('STL не содержит треугольников.');
      if (count > maxTriangles) throw limitError('Слишком сложная модель: превышен общий лимит треугольников.');
      let hasArea = false;
      for (let triangle = 0; triangle < count; triangle++) {
        const base = 84 + triangle * 50;
        for (let offset = 0; offset < 48; offset += 4) {
          if (!Number.isFinite(view.getFloat32(base + offset, true))) {
            throw new Error('STL содержит некорректные координаты или нормали.');
          }
        }
        if (!hasArea) {
          const vertices = [12, 24, 36].map(offset => [0, 4, 8].map(axis => view.getFloat32(base + offset + axis, true)));
          hasArea = hasTriangleArea(...vertices);
        }
      }
      if (!hasArea) throw new Error('STL не содержит треугольников с ненулевой площадью.');
      return count;
    }
  }

  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch { throw new Error('STL повреждён или загружен не полностью.'); }
  if (!/^\s*solid(?:\s|$)/.test(text)) throw new Error('STL повреждён или имеет неизвестный формат.');

  // Line-by-line validation avoids allocating a large array of split lines and
  // rejects incomplete facets that STLLoader's permissive regex parser ignores.
  const lines = /[^\r\n]+/g;
  let state = 'solid', count = 0, lineNumber = 0, match, vertices = [], hasArea = false;
  const invalid = () => new Error('Нарушена структура ASCII STL (строка ' + lineNumber + ').');
  while ((match = lines.exec(text)) !== null) {
    lineNumber++;
    const line = match[0].trim();
    if (!line) continue;
    if (state === 'solid') {
      if (!/^solid(?:\s+.*)?$/.test(line)) throw invalid();
      state = 'facet';
    } else if (state === 'facet') {
      if (/^endsolid(?:\s+.*)?$/.test(line)) { state = 'solid'; continue; }
      const normal = normalLine.exec(line);
      if (!normal) throw invalid();
      finiteVector(normal.slice(1));
      if (count >= maxTriangles) throw limitError('Слишком сложная модель: превышен общий лимит треугольников.');
      vertices = [];
      state = 'loop';
    } else if (state === 'loop') {
      if (!/^outer\s+loop$/.test(line)) throw invalid();
      state = 'vertex';
    } else if (state === 'vertex') {
      const vertex = vertexLine.exec(line);
      if (!vertex) throw invalid();
      vertices.push(finiteVector(vertex.slice(1)));
      if (vertices.length === 3) state = 'endloop';
    } else if (state === 'endloop') {
      if (line !== 'endloop') throw invalid();
      state = 'endfacet';
    } else if (state === 'endfacet') {
      if (line !== 'endfacet') throw invalid();
      hasArea ||= hasTriangleArea(...vertices);
      count++;
      state = 'facet';
    }
  }
  if (state !== 'solid') throw new Error('ASCII STL загружен не полностью.');
  if (!count || !hasArea) throw new Error('STL не содержит треугольников с ненулевой площадью.');
  return count;
}

export function disposeMeshes(meshes) {
  const geometries = new Set(), materials = new Set();
  const collect = object => {
    if (object.geometry) geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material) materials.add(material);
    }
  };
  for (const mesh of meshes) {
    if (mesh?.traverse) mesh.traverse(collect);
    else if (mesh) collect(mesh);
  }
  for (const resource of [...geometries, ...materials]) {
    try { resource.dispose(); } catch {}
  }
}

function validateGeometry(geometry, triangleCount) {
  const position = geometry.getAttribute('position');
  if (!position || position.itemSize !== 3 || position.count !== triangleCount * 3) {
    throw new Error('STL содержит неполную или некорректную геометрию.');
  }
  for (const name of ['position', 'normal']) {
    const attribute = geometry.getAttribute(name);
    if (!attribute || attribute.itemSize !== 3 || attribute.count !== position.count) {
      throw new Error('STL содержит некорректные координаты или нормали.');
    }
    for (const value of attribute.array) {
      if (!Number.isFinite(value)) throw new Error('STL содержит некорректные координаты или нормали.');
    }
  }
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box || box.isEmpty() || ![...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite)) {
    throw new Error('Не удалось определить габариты STL.');
  }
}

const nextTask = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * Stage every mesh without changing the editor or its undo history.
 * On success ownership passes to the caller, including cleanup if it cancels
 * before committing the returned meshes to the scene.
 */
export async function prepareStlParts({ model, files, THREE, STLLoader, signal,
  onProgress = () => {}, fetchImpl = globalThis.fetch, limits = {} }) {
  const budget = { ...IMPORT_LIMITS, ...limits };
  for (const [name, value] of Object.entries(budget)) checkPositiveInteger(value, name);
  throwIfAborted(signal);
  if (!/^\d{1,16}$/.test(String(model?.id ?? ''))) throw new Error('Некорректный номер модели.');
  files = validateManifest({ files });
  if (files.length > budget.maxFiles) throw limitError('Выбрано слишком много STL-деталей.');
  let knownBytes = 0;
  for (const file of files) {
    if (file.size > budget.maxFileBytes) throw limitError(file.name + ': размер файла превышает разрешённый лимит.');
    knownBytes += file.size || 0;
    if (knownBytes > budget.maxTotalBytes) throw limitError('Общий размер деталей превышает лимит. Выберите меньше деталей.');
  }

  const meshes = [];
  let totalBytes = 0, triangles = 0;
  try {
    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      const notify = (phase, extra = {}) => onProgress({ phase, file, index,
        count: files.length, loaded: 0, total: null, totalBytes, triangles, ...extra });
      let geometry, material;
      try {
        throwIfAborted(signal);
        if (totalBytes >= budget.maxTotalBytes) throw limitError('Исчерпан общий лимит размера STL-деталей.');
        notify('waiting');
        throwIfAborted(signal);
        const bytes = await fetchBytes('/studio-v5/part/thingiverse/' + encodeURIComponent(model.id) + '?file=' + encodeURIComponent(file.id), {
          signal, timeoutMs: budget.requestTimeoutMs,
          maxBytes: Math.min(budget.maxFileBytes, budget.maxTotalBytes - totalBytes), fetchImpl,
          onProgress: progress => notify('download', { ...progress, totalBytes: totalBytes + progress.loaded }),
        });
        totalBytes += bytes.byteLength;
        notify('validate', { loaded: bytes.byteLength, total: bytes.byteLength });
        await nextTask();
        throwIfAborted(signal);
        const count = validateStlBytes(bytes, { maxTriangles: budget.maxTriangles - triangles });
        // Keep the loader's format decision aligned with the validated format
        // before it is allowed to allocate position/normal arrays.
        geometry = new STLLoader().parse(loaderBuffer(bytes, count));
        validateGeometry(geometry, count);
        await nextTask();
        throwIfAborted(signal);
        material = new THREE.MeshStandardMaterial({ color: 0x69b9ec, roughness: .7, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = file.name;
        Object.assign(mesh.userData, {
          sourceURL: model.url, source: 'thingiverse', modelId: String(model.id), fileId: file.id,
          license: model.license, author: model.author,
          importScale: 'Original STL coordinates; assumed mm; verify dimensions',
        });
        meshes.push(mesh);
        geometry = material = null; // These resources are now owned by meshes.
        triangles += count;
      } catch (error) {
        if (error?.name === 'AbortError') throw error;
        const detail = new Error(file.name + ': ' + (error?.message || String(error)), { cause: error });
        detail.name = error?.name || 'Error';
        throw detail;
      } finally {
        disposeMeshes([{ geometry, material }]);
      }
    }
    const bounds = new THREE.Box3();
    for (const mesh of meshes) bounds.expandByObject(mesh);
    const center = bounds.getCenter(new THREE.Vector3());
    const offset = new THREE.Vector3(-center.x, -bounds.min.y, -center.z);
    for (const mesh of meshes) mesh.position.copy(offset);
    onProgress({ phase: 'ready', file: files[files.length - 1], index: files.length - 1,
      count: files.length, loaded: totalBytes, total: totalBytes, totalBytes, triangles });
    await nextTask();
    throwIfAborted(signal);
    return { meshes, totalBytes, triangles };
  } catch (error) {
    disposeMeshes(meshes);
    throw error;
  }
}
