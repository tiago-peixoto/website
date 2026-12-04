// Run with chrome-devtools-axi on a fresh built /play/ page or standalone preview.
console.log(JSON.stringify(await page.eval(async () => {
  const w = document.querySelector('iframe')?.contentWindow || window, d = w.document;
  const check = (value, message) => { if (!value) throw new Error(message); };
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async condition => {
    for (let i = 0; i < 250; i++) { if (condition()) return; await wait(20); }
    throw new Error('Courtyard browser condition timed out');
  };
  d.querySelector('#enter').click();
  await until(() => w.Phaser);
  const prototype = w.Phaser.GameObjects.Sprite.prototype, original = prototype.preUpdate;
  let walker;
  prototype.preUpdate = function (time, delta) {
    original.call(this, time, delta);
    if (this.name === 'walker') walker = this;
  };
  try { await until(() => walker); } finally { prototype.preUpdate = original; }
  const scene = walker.scene, game = scene.game, canvas = game.canvas, camera = scene.cameras.main;
  const callback = game.loop.callback;
  game.loop.stop();
  let time = 0;
  const key = (type, direction, shiftKey = false) => (type === 'keyup' ? w : canvas).dispatchEvent(
    new w.KeyboardEvent(type, { key: direction, code: direction, shiftKey, bubbles: true }),
  );
  const advance = (delta = 20) => { time += delta; walker.preUpdate(time, delta); scene.update(time, delta); };
  const render = () => { game.renderer.preRender(); scene.sys.render(game.renderer); game.events.emit('postrender'); };
  const reset = async (area = 'plaza') => {
    if (d.querySelector('dialog').open) d.querySelector('dialog').close();
    d.querySelector(`[data-travel="${area}"]`).click();
    await wait(20);
    canvas.focus(); advance(0);
  };
  const move = (direction, distance) => {
    key('keydown', direction);
    for (let remaining = distance; remaining > 1e-8; remaining -= 3) advance(Math.min(remaining, 3) / 60 * 1000);
    key('keyup', direction); advance(0);
  };
  const toX = x => move(x < walker.x ? 'ArrowLeft' : 'ArrowRight', Math.abs(x - walker.x));
  const toY = y => move(y < walker.y ? 'ArrowUp' : 'ArrowDown', Math.abs(y - walker.y));
  const inspect = (row, facing = row < 193 ? 'up' : 'down') => {
    toX(158); toY(row); toX(158 + (row - 139) / 93 * 34);
    key('keydown', facing === 'up' ? 'ArrowUp' : 'ArrowDown'); advance(0);
    key('keyup', facing === 'up' ? 'ArrowUp' : 'ArrowDown'); advance(0); render();
    check(Math.abs(walker.y - row) < 1e-7, `reachable inspection row ${row}`);
  };
  const inspectRun = (row, facing) => {
    inspect(row);
    const directions = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
    const opposite = { up: 'down', down: 'up', left: 'right', right: 'left' };
    move(directions[opposite[facing]], 1);
    key('keydown', directions[facing], true); advance(1000 / 102);
    key('keyup', directions[facing]); render();
    check(Math.abs(walker.y - row) < 1e-7, `running inspection row ${row}`);
  };
  const results = [];
  try {
    check(walker.texture.key.startsWith('walker-approved'), 'current approved walker loaded');
    for (const direction of ['Left', 'Right', 'Up', 'Down']) {
      await reset();
      const start = { x: walker.x, y: walker.y };
      key('keydown', `Arrow${direction}`);
      for (let i = 0; i < 10; i++) advance();
      check(Math.abs(Math.hypot(walker.x - start.x, walker.y - start.y) - 12) < 1e-7, `${direction} walking speed`);
      check(walker.anims.currentAnim.key === `approved-walk-${direction.toLowerCase()}`, `${direction} approved animation`);
      const frames = walker.anims.currentAnim.frames.map(frame => Number(frame.textureFrame) % 4);
      check(JSON.stringify(frames) === '[1,2,3,2]', `${direction} approved sequence`);
      key('keyup', `Arrow${direction}`); advance(0);
      check(!walker.anims.isPlaying && Number(walker.frame.name) % 4 === 0, `${direction} idle`);
    }
    results.push('four approved walking cycles, idle and 60-pixel/second speed');
    for (const direction of ['Left', 'Right', 'Up', 'Down']) {
      await reset();
      const start = { x: walker.x, y: walker.y };
      key('keydown', `Arrow${direction}`, true);
      const seen = new Set();
      for (let i = 0; i < 10; i++) { advance(); seen.add(walker.frame.name); }
      check(Math.abs(Math.hypot(walker.x - start.x, walker.y - start.y) - 20.4) < 1e-7, `${direction} running speed`);
      check(walker.anims.currentAnim.key === `approved-run-${direction.toLowerCase()}`, `${direction} approved running animation`);
      check(walker.anims.currentAnim.frameRate === 16 && seen.size > 1, `${direction} running playback`);
      const frames = walker.anims.currentAnim.frames.map(frame => Number(frame.textureFrame) % 8);
      check(JSON.stringify(frames) === '[0,1,2,3,4,5,6,7]', `${direction} running sequence`);
      key('keyup', 'Shift'); advance();
      check(walker.anims.currentAnim.key === `approved-walk-${direction.toLowerCase()}`, `${direction} run-to-walk transition`);
      key('keyup', `Arrow${direction}`); advance(0);
      check(!walker.anims.isPlaying && walker.texture.key.startsWith('walker-approved-') && !walker.texture.key.includes('run'), `${direction} returns to approved idle`);
    }
    results.push('four approved running cycles, 16-frame/second playback, 102-pixel/second speed and gait transitions');
    await reset();
    for (const row of [139, 188, 198, 232]) {
      inspect(row);
      check(walker.displayWidth === Math.round(64 * 1.1 * (row - 46) / 186), `depth size at ${row}`);
      scene.children.depthSort();
      const lamp = scene.children.getByName('lamp');
      check((scene.children.getIndex(walker) < scene.children.getIndex(lamp)) === (row < 193), `lamp order at ${row}`);
    }
    inspect(250);
    check(walker.displayWidth === 70, 'depth size stays at 110% below row 232');
    const glow = scene.children.getByName('lamp-glow').getBounds();
    check(glow.x === 164 && glow.right === 196, 'lamp glow sits on whole pixels around x 180');
    results.push('four depth positions, the near-end size cap, both lamp overlap orders and the lamp glow position');
    for (const row of [139, 188, 198, 232]) {
      inspectRun(row, row < 193 ? 'up' : 'down');
      check(walker.texture.key.startsWith('walker-approved-run-'), `running texture at ${row}`);
      check(walker.displayWidth === Math.round(64 * 1.1 * (row - 46) / 186), `running depth size at ${row}`);
      scene.children.depthSort();
      check((scene.children.getIndex(walker) < scene.children.getIndex(scene.children.getByName('lamp'))) === (row < 193), `running lamp order at ${row}`);
    }
    results.push('running uses the walking depth rule and lamp order');
    toX(158); toY(192); move('ArrowRight', 100);
    check(Math.abs(walker.x - 171) < 1e-7, 'lamp base blocks feet');
    toX(158); toY(122);
    check(!d.querySelector('#interact').disabled && d.querySelector('#interact').textContent === d.querySelector('[data-action="university"]').textContent, 'smaller door remains reachable');
    d.querySelector('#interact').click(); render();
    check(d.querySelector('dialog').open, 'door opens university speech');
    const before = walker.y; move('ArrowDown', 20);
    check(walker.y === before, 'speech freezes movement');
    await reset(); toY(220); move('ArrowRight', 190);
    check(d.querySelector('#location').textContent === d.querySelector('[data-travel="outside"]').textContent, 'right edge travels to university courtyard');
    results.push('lamp collision, smaller door speech, movement lock and edge travel');
    await reset('study');
    check(walker.texture.key === 'walker' && walker.scaleX === 1 && walker.displayHeight === 48, 'study keeps fixed legacy art');
    move('ArrowUp', 40);
    check(walker.scaleX === 1 && walker.displayHeight === 48, 'study size does not vary with row');
    await reset('study'); move('ArrowDown', 40);
    check(d.querySelector('#location').textContent === d.querySelector('[data-travel="outside"]').textContent, 'study doorway exit');
    results.push('fixed study walker and study doorway exit');
    await reset();
    const button = d.querySelector('[data-direction="left"]'), startX = walker.x;
    button.click();
    check(walker.x === startX - 4, 'keyboard activation of touch control');
    key('keydown', 'ArrowLeft'); advance(); w.dispatchEvent(new w.Event('blur'));
    const stopped = walker.x; advance(); check(walker.x === stopped, 'blur releases movement');
    results.push('direction control activation and blur');
    await reset();
    w.courtyardInspection = { walker, scene, inspect, inspectRun, advance, render, reset, move, key, callback };
    return { passed: true, checks: results, texture: walker.texture.key, viewport: [w.innerWidth, w.innerHeight] };
  } finally {
    game.loop.start(callback);
  }
}), null, 2));
