import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { DIRECTIONS, navigation, cameraZoom, depthRule, depthScale } from "./src/assets/plaza-map.js";
import { createState, changeState } from "./src/assets/plaza-state.js";
import { BOARD_INPUTS, startChallenge, chooseChallenge, moveChallenge } from "./src/assets/plaza-challenges.js";

const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const courtyard = json("src/assets/plaza-art/courtyard.tmj");
const plazaMap = json("src/assets/plaza-navigation.tmj");
const outside = json("src/assets/plaza-art/outside.tmj");
const study = json("src/assets/plaza-art/interior.tmj");
const layout = json("tools/walker-art/model-layout.json");
const motion = json("src/assets/plaza-art/walker-motion.json");
const areas = { plaza: [courtyard, plazaMap], outside: [outside, outside], study: [study, study] };
assert.equal(depthScale(139, depthRule(courtyard)), 0.55);
assert.equal(depthScale(232, depthRule(courtyard)), 1.1);
assert.equal(depthScale(255, depthRule(courtyard)), 1.1, "the walker never draws larger than the approved 110%");
assert.equal(depthScale(122, depthRule(courtyard)), 1.1 * (122 - 46) / 186, "rows above 139 keep following the rule");
for (const map of [outside, study]) {
  assert.equal(depthScale(139, depthRule(map)), 1);
  assert.equal(depthScale(232, depthRule(map)), 1);
}
assert.equal(depthScale(100, { horizon: 0, referenceRow: 200, referenceScale: 2 }), 1, "each scene can use its own rule");
const expectedActions = {
  plaza: ["university", "lamp", "pond"], outside: ["study", "university"],
  study: ["paper", "notebook", "sensor", "robot", "computer", "board", "light", "studyLamp", "welding", "tools", "parts"],
};
const expectedExits = { plaza: ["outside"], outside: ["plaza"], study: ["outside"] };
const expectedFacings = {
  plaza: { university: ["up"], lamp: ["up", "down", "left", "right"], pond: ["up", "right"] },
  outside: { study: ["up"], university: ["up"] },
  study: { paper: ["up", "down", "left", "right"], notebook: ["up", "down", "left"], sensor: ["up", "down", "right"],
    robot: ["up", "down", "left", "right"], computer: ["up", "left", "right"], board: ["up"], light: ["left"], studyLamp: ["down", "right"],
    welding: ["up", "down", "left", "right"], tools: ["up", "down", "left", "right"], parts: ["up", "down", "left", "right"] },
};
const allActions = new Set();
let totalReachable = 0;
for (const [name, [art, map]] of Object.entries(areas)) {
  const rules = navigation(map);
  const objects = art.layers.flatMap((layer) => layer.objects || []);
  const legacySpawn = objects.find((object) => object.name === "walker");
  const spawns = [...(legacySpawn ? [{
    x: legacySpawn.x + legacySpawn.width / 2,
    y: legacySpawn.properties.find((p) => p.name === "feetY").value,
  }] : []), ...map.layers.find((layer) => layer.name === "spawns").objects];
  const start = { x: spawns[0].x, y: spawns[0].y, facing: "down" };
  const width = map.width * map.tilewidth, height = map.height * map.tileheight;
  assert.deepEqual([map.width, map.height, map.tilewidth, map.tileheight], [art.width, art.height, 16, 16]);
  assert(rules.walkable(start.x, start.y), `${name} spawn`);
  for (const layer of [...art.layers, ...map.layers].filter((layer) => layer.type === "tilelayer")) {
    assert.equal(layer.data.length, layer.width * layer.height);
    assert(layer.data.every(Number.isInteger));
  }
  for (const tileset of art.tilesets) {
    const images = tileset.image ? [tileset.image] : tileset.tiles.map((tile) => tile.image);
    for (const image of images) assert(existsSync(`src/assets/plaza-art/${image}`), image);
  }
  const terrain = art.tilesets.find((set) => set.image);
  assert(art.layers.find((layer) => layer.name === "ground").data.every((gid) => gid >= terrain.firstgid && gid < terrain.firstgid + terrain.tilecount));
  const collection = art.tilesets.find((set) => set.tiles);
  for (const object of objects.filter((o) => o.gid)) assert(collection.tiles.some((tile) => tile.id + collection.firstgid === object.gid), object.name);
  const blocked = map.layers.find((layer) => layer.name === "blocked");
  blocked.data.forEach((tile, index) => {
    if (tile) assert(!rules.walkable((index % map.width) * 16 + 8, Math.floor(index / map.width) * 16 + 8), `${name} blocked tile ${index}`);
  });
  for (const object of map.layers.find((layer) => layer.name === "obstacles").objects) {
    assert(!rules.walkable(object.x + object.width / 2, object.y + object.height / 2), object.name);
  }
  for (const [x, y] of [[-1, 200], [width, 200], [200, -1], [200, height]]) assert(!rules.walkable(x, y));
  const seen = new Set([`${start.x},${start.y}`]), queue = [start], reachableActions = new Set(), reachableExits = new Set();
  const sides = {};
  for (const current of queue) {
    for (const direction of Object.keys(DIRECTIONS)) {
      const interaction = rules.nearby({ ...current, facing: direction });
      if (interaction) {
        reachableActions.add(interaction.name);
        (sides[interaction.name] ??= new Set()).add(direction);
        const [dx, dy] = DIRECTIONS[direction];
        const away = Object.keys(DIRECTIONS).find((key) => DIRECTIONS[key][0] === -dx && DIRECTIONS[key][1] === -dy);
        assert.notEqual(rules.nearby({ ...current, facing: away })?.name, interaction.name, `${name}/${interaction.name}: facing away cannot activate`);
      }
      const exit = rules.exit({ ...current, facing: direction });
      if (exit) reachableExits.add(exit.name);
      const next = rules.move(current, direction, 1);
      const key = `${next.x},${next.y}`;
      assert(rules.walkable(next.x, next.y));
      if (!seen.has(key)) { seen.add(key); queue.push(next); }
    }
  }
  let walkablePixels = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (rules.walkable(x, y)) walkablePixels++;
  assert.equal(seen.size, walkablePixels, `${name}: every walkable foot position is reachable`);
  for (const spawn of spawns) assert(seen.has(`${spawn.x},${spawn.y}`), `${name}: return spawn reachable`);
  for (const spawn of map.layers.find((layer) => layer.name === "spawns").objects) {
    const facing = spawn.properties.find((p) => p.name === "facing").value;
    assert.equal(rules.exit({ x: spawn.x, y: spawn.y, facing }), undefined, `${name}: arriving at ${spawn.name} does not send the walker back`);
  }
  for (const [action, facings] of Object.entries(expectedFacings[name])) {
    assert.deepEqual([...sides[action]].sort(), [...facings].sort(), `${name}/${action}: every reachable side, and no blocked side`);
    for (const direction of Object.keys(DIRECTIONS)) {
      console.log(`${name}/${action}: facing ${direction} ${sides[action].has(direction) ? "reachable" : "blocked by scene geometry"}`);
    }
  }
  assert.deepEqual([...reachableActions].sort(), expectedActions[name].sort(), `${name}: all interactions reachable with correct facing`);
  assert.deepEqual([...reachableExits].sort(), expectedExits[name], `${name}: all walking exits reachable`);
  for (const action of reachableActions) allActions.add(action);
  for (const target of reachableExits) allActions.add(target);
  totalReachable += seen.size;
  for (const [w, h] of [[1280, 720], [1440, 900], [1920, 1080], [2560, 1440], [500, 1000], [390, 844], [320, 568]]) {
    const zoom = cameraZoom(w, h, width, height);
    assert(Number.isInteger(zoom) && zoom >= 1);
    assert(width * zoom >= w && height * zoom >= h, `${name}: ${w}x${h} has no uncovered band`);
    assert(zoom === 1 || width * (zoom - 1) < w || height * (zoom - 1) < h, "smallest covering integer zoom");
  }
}
const rules = navigation(plazaMap);
assert.equal(rules.move({ x: 160, y: 192 }, "right", 200).x, 171, "cannot tunnel through the lamp base");
assert.equal(rules.move({ x: 160, y: 140 }, "up", 200).y, 122, "cannot cross the smaller door threshold");
assert.equal(rules.nearby({ x: 160, y: 140, facing: "up" }).name, "university");
assert.equal(rules.nearby({ x: 160, y: 140, facing: "down" }), undefined);
for (const [map, x, facing, target] of [[plazaMap, 378, "right", "outside"], [outside, 5, "left", "plaza"]]) {
  const route = navigation(map);
  for (let y = 0; y < 256; y += 0.5) {
    if (route.walkable(x, y)) assert.equal(route.exit({ x, y, facing })?.name, target, `pressing into the ${facing} edge at y ${y} changes area`);
  }
}
for (const [map, start, direction, target] of [
  [plazaMap, { x: 370, y: 204 }, "right", "outside"],
  [outside, { x: 18, y: 150 }, "left", "plaza"],
  [study, { x: 192, y: 242 }, "down", "outside"],
]) {
  const route = navigation(map);
  const atEdge = route.move(start, direction, 30);
  assert.equal(route.exit(atEdge)?.name, target, "walking to the edge selects the destination without an interaction");
  assert.equal(route.nearby(atEdge), undefined, "edges do not require the interact action");
  const opposite = { right: "left", left: "right", down: "up" }[direction];
  assert.equal(route.exit({ ...atEdge, facing: opposite }), undefined, "moving inward does not trigger an exit");
  assert.equal(route.exit({ ...start, facing: direction }), undefined, "exits trigger only at the edge");
}
assert.equal(navigation(outside).exit(navigation(outside).move({ x: 70, y: 180 }, "left", 100)), undefined, "a garden is not an exit");
assert.equal(rules.nearby({ x: 180, y: 208, facing: "up" }).name, "lamp");
assert.equal(rules.nearby({ x: 320, y: 184, facing: "up" }).name, "pond");
const state = createState();
assert.equal(state.lampOn, false);
changeState(state, "lamp");
assert.equal(state.lampOn, true);
assert.equal(state.lightsOn, true, "the plaza lamp does not switch the room lights");
changeState(state, "lamp");
assert.equal(state.lampOn, false);
changeState(state, "light");
assert.equal(state.lightsOn, false);
changeState(state, "pond");
changeState(state, "pond");
assert.equal(state.pondJump, 2, "each pond interaction requests a new jump");
changeState(state, "notebook");
changeState(state, "notebook");
changeState(state, "sensor");
assert.deepEqual([...state.inventory], ["notebook", "sensor"], "pickups stay unique across interactions");
const props = courtyard.layers.find((layer) => layer.name === "sorted").objects;
assert.deepEqual(props.filter((o) => o.gid).map((o) => [o.name, o.width, o.height]), [
  ["door", 48, 47], ["bench", 23, 13], ["plate", 15, 21], ["lamp", 17, 80],
]);
assert.equal(props.find((o) => o.name === "lamp").properties.find((p) => p.name === "feetY").value, 193);
assert.equal(props.find((o) => o.name === "lamp").properties.find((p) => p.name === "feetX").value, 180);
assert.deepEqual(layout.cell, [32, 48]);
assert.deepEqual(motion.cell, layout.cell);
assert.deepEqual(motion.directions, layout.directions);
assert.equal(motion.columns, 17);
const walkerSheet = readFileSync("src/assets/plaza-art/walker-grounded.png");
assert.equal(walkerSheet.readUInt32BE(16), motion.cell[0] * motion.columns);
assert.equal(walkerSheet.readUInt32BE(20), motion.cell[1] * motion.directions.length);
assert.equal(motion.cycles.walk.speed, 60, "walking keeps its original speed");
assert.equal(motion.cycles.run.speed, 102);
for (const cycle of Object.values(motion.cycles)) {
  assert.equal(cycle.end - cycle.start + 1, 8, "eight frames per gait and direction");
  assert(cycle.frameRate > 10);
  for (const [map, start, direction, target] of [
    [plazaMap, { x: 370, y: 204 }, "right", "outside"],
    [outside, { x: 18, y: 150 }, "left", "plaza"],
    [study, { x: 192, y: 242 }, "down", "outside"],
  ]) {
    const route = navigation(map);
    let position = start;
    for (let frame = 0; frame < 20 && !route.exit(position); frame++) {
      position = route.move(position, direction, cycle.speed * 0.05);
      assert(route.walkable(position.x, position.y), "running cannot leave walkable ground");
    }
    assert.equal(route.exit(position)?.name, target, "both speeds reach every edge exit");
  }
  let position = { x: 160, y: 192 };
  for (let frame = 0; frame < 20; frame++) position = rules.move(position, "right", cycle.speed * 0.05);
  assert(position.x <= 171 && position.x > 170, "both speeds stop at the lamp base");
}
const studyItems = study.layers.find((layer) => layer.name === "items").objects;
assert.deepEqual(studyItems.map((o) => o.name).sort(), ["notebook", "sensor"]);
const studyRules = navigation(study);
assert.equal(studyRules.nearby({ x: 140, y: 182, facing: "left" })?.name, "notebook", "the smaller table exposes its notebook from the right");
assert.equal(studyRules.nearby({ x: 55, y: 180, facing: "left" }), undefined, "the old table footprint is now empty floor");
assert.equal(studyRules.nearby({ x: 140, y: 182, facing: "right" }), undefined, "facing away from the smaller table cannot activate it");
for (const [x, y] of [[42, 180], [65, 205], [355, 200], [350, 120]]) {
  assert(studyRules.walkable(x, y), `smaller furniture releases floor at ${x},${y}`);
}
for (const [x, y] of [[130, 175], [104, 214], [303, 126], [325, 205], [307, 167]]) {
  assert(!studyRules.walkable(x, y), `furniture still blocks feet at ${x},${y}`);
}
for (let y = 100; y <= 250; y++) {
  for (const x of [192, 208, 224]) assert(studyRules.walkable(x, y), `central aisle stays open at ${x},${y}`);
}
for (const [start, direction, stop] of [
  [{ x: 192, y: 140 }, "left", { x: 181, y: 140 }],
  [{ x: 85, y: 145 }, "left", { x: 78, y: 145 }],
  [{ x: 210, y: 225 }, "right", { x: 227, y: 225 }],
]) {
  const moved = studyRules.move(start, direction, 200);
  assert.deepEqual({ x: moved.x, y: moved.y }, stop, "a long movement cannot cross new furniture");
}
for (const item of studyItems) {
  assert(item.width <= 12 && item.height <= 12, `${item.name} fits the smaller furniture`);
}

const degree = {
  en: "Bachelor of Engineering in Control and Automation Engineering.",
  "pt-BR": "Bacharelado em Engenharia de Controle e Automação.",
};
assert.deepEqual(json("src/_data/university.json").degree, degree);
const { langs } = json("src/_data/i18n.json");
assert.deepEqual(langs.map((t) => t.lang).sort(), Object.keys(degree).sort());
for (const t of langs) {
  assert(!("q_ufsc" in t), "the degree has one shared source");
  const html = readFileSync(`_site${t.url}play/index.html`, "utf8");
  const regular = readFileSync(`_site/${t.path}`, "utf8");
  for (const text of ["2006 - 2012", "UFSC", t.q_ufsc_t, degree[t.lang]]) {
    assert(html.includes(text), `${t.lang} game university wording: ${text}`);
    assert(regular.includes(text), `${t.lang} portfolio university wording: ${text}`);
  }
  assert(html.includes(`<html lang="${t.lang}">`));
  assert(html.includes('<dialog aria-labelledby="panel-title"'));
  assert(!/<dialog[^>]*>[\s\S]*?<button[\s\S]*?<\/dialog>/.test(html), "speech has no buttons");
  assert(html.includes('id="speech-readable"') && html.includes('id="speech-hint"'), "speech retains readable text and visible key hint");
  assert(html.indexOf('id="board-surface"') < html.indexOf('<dialog'), "board choices live in the scene");
  assert(html.indexOf('id="portfolio" href="../"') < html.indexOf('id="plaza"'));
  assert(html.includes('<div id="playable" hidden>'));
  assert(html.includes('id="run" aria-pressed="false"'));
  assert(html.includes(t.lang === "en" ? "Hold Shift to run." : "Segure Shift para correr."));
  assert(html.includes('id="fallback"') && html.includes('id="enter" hidden'));
  assert(!html.includes("phaser.min.js") && !html.includes("courtyard.tmj"), "game resources are absent from initial markup");
  for (const action of allActions) assert(html.includes(`data-${areas[action] ? "travel" : "action"}="${action}"`), `${action} reachable without walking`);
  assert(html.includes('data-action="inventory"'));
  assert(!html.includes("Mechatronics") && !html.includes("Mecatrônica"));
}
assert(!readFileSync("_site/sitemap.xml", "utf8").includes("/play/"));
console.log(`ok: three maps, ${totalReachable} reachable positions, all interactions, integer viewport coverage and both languages`);

let board = startChallenge("board");
assert.equal(chooseChallenge(board, -1).step, 0, "wrong answer preserves the board example");
for (const input of BOARD_INPUTS) board = chooseChallenge(board, input + 1);
assert(board.complete);
assert.equal(chooseChallenge(board, 0), board);
assert.equal(startChallenge("board").step, 0);
let robot = startChallenge("robot");
assert.equal(moveChallenge(robot, "left").selection, 0, "arm cannot move past the part");
robot = moveChallenge(robot, "right");
assert.equal(chooseChallenge(robot).result, "wrong", "cannot grip away from the part");
robot = moveChallenge(robot, "left");
robot = chooseChallenge(robot);
assert(robot.holding && !robot.complete);
assert.equal(chooseChallenge(robot).result, "wrong", "cannot release away from the tray");
robot = moveChallenge(moveChallenge(robot, "right"), "right");
assert.equal(moveChallenge(robot, "right").selection, 2, "arm cannot move past the tray");
robot = chooseChallenge(robot);
assert(robot.complete && !robot.holding);
assert.equal(moveChallenge(robot, "left"), robot, "finished arm stays still");
assert.equal(chooseChallenge(robot), robot);
assert.equal(startChallenge("robot").holding, false, "replay clears the gripper");
changeState(state, "studyLamp");
assert.equal(state.studyLampOn, false);
changeState(state, "studyLamp");
assert.equal(state.studyLampOn, true);
const conversations = json("src/_data/dialogue.json");
for (const lang of ["en", "pt-BR"]) {
  const d = conversations[lang];
  const html = readFileSync(`_site/${lang === "en" ? "" : "pt/"}play/index.html`, "utf8");
  for (const id of [...allActions].filter((id) => id !== "outside" && id !== "plaza").concat("inventory")) {
    assert(d.lines[id]?.length >= (["welding", "tools", "parts"].includes(id) ? 1 : 2), `${lang}/${id}: conversation exists`);
    assert(html.includes(`data-action="${id}"`), `${lang}/${id}: directory action exists`);
    assert(html.includes(`data-transcript="${id}"`), `${lang}/${id}: readable without engine or JavaScript`);
    for (const line of d.lines[id]) assert(html.includes(line.replaceAll("&", "&amp;").replaceAll("'", "&#39;")), `${lang}/${id}: transcript contains the complete line`);
  }
  for (const id of ["board", "robot"]) for (const key of ["prompt", "wrong", "correct", "done"]) {
    assert(d[id][key], `${lang}/${id}: translated ${key}`);
  }
}
const barrierMap = {
  width: 10, height: 10, tilewidth: 16, tileheight: 16,
  layers: [
    { name: "blocked", data: Array(100).fill(0) },
    { name: "obstacles", objects: [{ x: 55, y: 50, width: 5, height: 30 }] },
    { name: "interactions", objects: [{ name: "target", x: 65, y: 60, width: 10, height: 10 }] },
  ],
};
assert.equal(navigation(barrierMap).nearby({ x: 45, y: 65, facing: "right" }), undefined, "cannot interact through another obstacle");
barrierMap.layers[1].objects = [];
assert.equal(navigation(barrierMap).nearby({ x: 45, y: 65, facing: "right" })?.name, "target", "unobstructed object in reach activates");
assert.equal(navigation(barrierMap).nearby({ x: 40, y: 65, facing: "right" }), undefined, "out-of-reach object does not activate");
console.log("ok: two finishable challenges, replay, mistakes, bilingual transcripts and occlusion");
