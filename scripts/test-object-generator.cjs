'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const T = require('three');
const electron = require('./hidden-electron.cjs');

const cases = {
  snowman: 'Сделай снеговика из двух шаров. Диаметр нижнего шара 30 мм, верхнего 20 мм. Шары стоят один на другом, голова сверху по центру.',
  arrow: 'Сделай цельную пластину толщиной 3 мм. Силуэт — стрелка вправо; точки контура в мм по порядку: (0,5), (30,5), (30,0), (50,10), (30,20), (30,15), (0,15).'
};
const near = (a, b) => assert(Math.abs(a - b) < 0.1, 'Unexpected dimension or position');
function checkGeometry(key, scene) {
  const root = new T.ObjectLoader().parse(scene);
  root.updateMatrixWorld(true);
  assert(root.children.every(part => part.isMesh), 'Parts must be editable meshes');
  const boxes = root.children.map(part => new T.Box3().setFromObject(part));
  if (key === 'snowman') {
    assert.equal(boxes.length, 2);
    assert(root.children.every(part => part.geometry.type === 'SphereGeometry'), 'Expected two balls');
    const [base, head] = boxes.sort((a, b) => a.min.y - b.min.y);
    for (const [box, size] of [[base, 30], [head, 20]]) box.getSize(new T.Vector3()).toArray().forEach(n => near(n, size));
    const offset = base.getCenter(new T.Vector3()).sub(head.getCenter(new T.Vector3()));
    near(offset.x, 0); near(offset.z, 0); near(base.max.y, head.min.y);
    return;
  }
  assert.equal(boxes.length, 1);
  const box = boxes[0], size = box.getSize(new T.Vector3()).toArray();
  [50, 20, 3].forEach((n, i) => near(size[i], n));
  const mesh = root.children[0], geometry = mesh.geometry;
  const occupied = (x, y) => new T.Raycaster(new T.Vector3(box.min.x + x, box.min.y + y, box.max.z + 1),
    new T.Vector3(0, 0, -1)).intersectObject(mesh).length > 0;
  assert(occupied(3, 10.1) && occupied(35, 10.1) && occupied(46, 10.1), 'Expected shaft and arrowhead');
  assert(!occupied(4, 1) && !occupied(45, 19), 'Expected notches and pointed tip');
  const positions = geometry.attributes.position, indices = geometry.index;
  const vertex = i => new T.Vector3().fromBufferAttribute(positions, indices ? indices.getX(i) : i).applyMatrix4(mesh.matrixWorld);
  let volume = 0;
  for (let i = 0; i < (indices?.count ?? positions.count); i += 3) volume += vertex(i).dot(vertex(i + 1).cross(vertex(i + 2))) / 6;
  near(Math.abs(volume), 1500);
}

async function downloadSTL(app, page, target) {
  await app.evaluate(({ BrowserWindow }, file) => {
    globalThis.smokeDownload = null;
    BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_event, item) => {
      item.setSavePath(file);
      item.once('done', (_event, state) => { globalThis.smokeDownload = state; });
    });
  }, target);
  if (!await page.locator('#export3dChooser').isVisible()) await page.locator('#export').evaluate(el => el.click());
  await page.locator('#export3dFormat').selectOption('stl');
  await page.locator('#export3dDownload').click();
  let state;
  for (let i = 0; i < 80 && !state; i++) {
    state = await app.evaluate(() => globalThis.smokeDownload);
    if (!state) await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.equal(state, 'completed', 'Native STL download');
  await page.locator('#export3dCancel').evaluate(el => el.click());
  const bytes = await fs.readFile(target), triangles = bytes.readUInt32LE(80);
  assert(triangles > 0); assert.equal(bytes.length, 84 + 50 * triangles, 'Binary STL length');
  return bytes;
}

async function run() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), '3d-studio-generator-'));
  let app;
  try {
    const packaged = process.env.STUDIO_TEST_EXE;
    app = await electron.launch({
      executablePath: packaged || require('electron'), cwd: path.join(__dirname, '..'),
      args: [...(packaged ? [] : ['.']), '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        '--user-data-dir=' + path.join(dir, 'profile')]
    });
    const page = await app.firstWindow(), ui = id => page.locator('#' + id);
    const fire = id => ui(id).evaluate(el => el.click());
    const scene = name => page.evaluate(name => JSON.parse(localStorage.getItem('3dstudio.projects.v1')).find(p => p.name === name).data.scene, name);
    await page.waitForURL('studio://editor/');
    await page.waitForFunction(() => document.getElementById('newProject')?.onclick);
    await page.evaluate(() => localStorage.setItem('3dstudio.beginner-guide.v1', 'done'));
    for (const [key, prompt] of Object.entries(cases)) {
      await ui('newProjectName').fill(key);
      await ui('newProject').click();
      await fire('clear');
      await fire('generateObjectOpen');
      await ui('generateObjectPrompt').fill(prompt);
      await ui('generateObjectPreview').click();
      await page.waitForFunction(() => !document.getElementById('generateObjectPreview').disabled, null, {timeout: 750000});
      assert(await ui('generateObjectAdd').isEnabled(), key + ': valid preview expected');
      assert(await page.locator('#generateObjectDialog canvas').isVisible());
      assert.equal(await page.locator('#objects button').count(), 0, 'Preview modified the project');
      await ui('generateObjectAdd').click();
      await fire('saveProject');
      checkGeometry(key, await scene(key));
      await page.locator('#objects button').first().evaluate(el=>el.click());
      const input = page.locator('#position input').first(), newX = Math.round(Number(await input.inputValue())) + 9;
      await input.evaluate((el, x) => { el.focus(); el.value = x; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); }, newX);
      await fire('saveProject');
      near((await scene(key)).object.children[0].matrix[12], newX);
      const before = await downloadSTL(app, page, path.join(dir, key + '.stl'));
      await fire('homeProject');
      const row = page.locator('#projectList .project-row').filter({ has: page.locator('strong', { hasText: key }) });
      await row.locator('.project-thumbnail').click();
      assert.equal(await page.locator('#objects button').count(), key === 'snowman' ? 2 : 1);
      const after = await downloadSTL(app, page, path.join(dir, key + '-reopened.stl'));
      assert(before.equals(after), 'STL changed after reopening');
      console.log(key + ': geometry, edit, save, reopen and STL passed');
      await fire('homeProject');
    }
  } finally {
    try { if (app) await app.close(); }
    finally { await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
