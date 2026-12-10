// Run by tools/check-access.mjs, which puts `const config = {...};` before this text and pipes it to `chrome-devtools-axi run`.
const { base, scenarios } = config;
const langs = [
  { lang: "en", home: "/", play: "/play/" },
  { lang: "pt-BR", home: "/pt/", play: "/pt/play/" },
];
// page.eval takes no arguments and drops closures, so the arguments travel inside the source text.
const inPage = (fn, ...args) => page.eval(`() => (${fn})(...${JSON.stringify(args)})`);

const helpers = () => {
  const t = window.t = {
    check(ok, message) { if (!ok) throw new Error(`${location.pathname} at ${innerWidth}x${innerHeight}: ${message}`); },
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    async until(condition, message) {
      for (let i = 0; i < 400; i++) { if (condition()) return; await t.wait(25); }
      t.check(false, `timed out waiting for ${message}`);
    },
    name: (el) => el.id ? `#${el.id}` : `${el.localName} "${el.textContent.trim().slice(0, 40)}"`,
    controls: () => [...document.querySelectorAll("a[href], button, summary, canvas")]
      .filter((el) => !el.disabled && el.checkVisibility({ visibilityProperty: true })),
    inViewport(el) {
      const r = el.getBoundingClientRect();
      t.check(r.width > 0 && r.height > 0 && r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5,
        `${t.name(el)} lies outside the viewport: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
    },
    // Inside the viewport after scrolling, with nothing over its centre, so a pointer can reach it.
    reachable(el) {
      el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      t.inViewport(el);
      // A wrapped inline link has no pixels at the centre of its bounding box, so use its first line.
      const r = el.getClientRects()[0];
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      t.check(top && el.contains(top), `${t.name(el)} is covered by ${top && t.name(top)}`);
    },
    layout(lang) {
      const root = document.documentElement;
      t.check(root.lang === lang, `language is ${root.lang}, expected ${lang}`);
      t.check(root.scrollWidth <= root.clientWidth, `page scrolls sideways: ${root.scrollWidth} > ${root.clientWidth}`);
      for (const el of t.controls()) {
        t.check((el.getAttribute("aria-label") || el.textContent).trim(), `${el.outerHTML.slice(0, 80)} has no accessible name`);
        t.reachable(el);
      }
      for (const el of document.querySelectorAll("body *:not(.sr-only)")) {
        if (!el.checkVisibility() || getComputedStyle(el).overflowX === "visible") continue;
        t.check(el.scrollWidth <= el.clientWidth + 1, `${t.name(el)} clips or scrolls its content sideways`);
      }
    },
    // The game page as plain HTML: the state without scripts, and after a script file fails to load.
    unscripted(lang) {
      t.layout(lang);
      t.check(!document.querySelector("canvas") && !document.body.classList.contains("playing"), "the game started");
      const dead = [...document.querySelectorAll("button")].find((button) => button.checkVisibility());
      t.check(!dead, `${dead && t.name(dead)} is visible but cannot work`);
      t.check(document.querySelector("#fallback a").checkVisibility(), "the fallback link is missing");
    },
    async walker() {
      if (window.walker?.scene?.sys.isActive()) return window.walker;
      const prototype = Phaser.GameObjects.Sprite.prototype, original = prototype.preUpdate;
      window.walker = undefined;
      prototype.preUpdate = function (...args) { if (this.name === "walker") window.walker = this; return original.apply(this, args); };
      try { await t.until(() => window.walker, "the walker sprite"); } finally { prototype.preUpdate = original; }
      return window.walker;
    },
    // A walking key must stay down across animation frames, which a single key press does not do.
    async hold(key, ms, shiftKey = false) {
      const canvas = document.querySelector("canvas");
      canvas.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, shiftKey, bubbles: true, cancelable: true }));
      await t.wait(ms);
      window.dispatchEvent(new KeyboardEvent("keyup", { key, code: key, bubbles: true }));
    },
  };
};

async function open(path) {
  const { status } = await page.open(base + path);
  if (status !== 200) throw new Error(`${path} answered ${status}`);
  await page.eval(helpers);
}

// Polls from here, not inside the page: with scripts disabled, a promise or timer in the page never settles.
async function expectPage(path, lang) {
  let at;
  for (let i = 0; i < 200; i++) {
    at = await page.eval(() => [location.pathname, document.documentElement.lang, document.readyState].join(" "));
    if (at === `${path} ${lang} complete`) return page.eval(helpers);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`expected ${path} in ${lang}, got ${at}`);
}

// Regular pages and the game's first screen: layout, language switch, and the fragment links.
async function pages() {
  for (const { lang, home, play } of langs) {
    const other = langs.find((l) => l.lang !== lang);
    for (const path of [home, play]) {
      await open(path);
      await inPage((lang) => t.layout(lang), lang);
      await page.click(`a[hreflang="${other.lang}"]:not([aria-current])`);
      await expectPage(path === home ? other.home : other.play, other.lang);
    }
    for (const fragment of ["open-source", "skills", "quests"]) {
      await open(play);
      await page.click(`nav a[href="../#${fragment}"]`);
      await expectPage(home, lang);
      await inPage((fragment) => {
        const target = document.querySelector(":target");
        t.check(target?.id === fragment, `#${fragment} has no target`);
        const top = target.getBoundingClientRect().top;
        t.check(top >= -1 && top < innerHeight, `#${fragment} is not scrolled into view`);
      }, fragment);
    }
    await open(play);
    await page.click("#portfolio");
    await expectPage(home, lang);
  }
  await open("/posts/");
  await page.eval(() => t.layout("en"));
  return { pages: "home, game entry and journal in both languages: no sideways scroll, every control named and reachable, language switch, fragments" };
}

// What a screen reader is given: landmarks, one top heading, ordered headings, and a name on every control and image.
async function tree() {
  const checked = [];
  for (const path of ["/", "/pt/", "/posts/", "/play/", "/pt/play/"]) {
    await open(path);
    const lines = (await page.snapshot()).split("\n").map((line) => line.replace(/^\s*uid=\S+ /, ""));
    const fail = (message) => { throw new Error(`${path} accessibility tree: ${message}`); };
    for (const landmark of path.includes("/play/") ? ["banner", "main"] : ["banner", "main", "contentinfo"]) {
      if (!lines.some((line) => line === landmark || line.startsWith(`${landmark} `))) fail(`no ${landmark} landmark`);
    }
    const levels = lines.filter((line) => line.startsWith("heading ")).map((line) => Number(/level="(\d)"/.exec(line)[1]));
    if (levels.filter((level) => level === 1).length !== 1) fail(`expected one level 1 heading, found levels ${levels}`);
    levels.forEach((level, i) => { if (i && level > levels[i - 1] + 1) fail(`heading level jumps from ${levels[i - 1]} to ${level}`); });
    const unnamed = lines.find((line) => /^(link|button|image|navigation|region)(?! ")/.test(line));
    if (unnamed) fail(`unnamed ${unnamed}`);
    checked.push(path);
  }
  return { tree: checked };
}

// Real Tab presses: every stop in order, outlined and scrolled into view.
async function tab() {
  const result = {};
  for (const { home, play } of langs) {
    for (const path of [home, play]) {
      await open(path);
      const expected = await page.eval(() => t.controls().map((el, i) => { el.dataset.stop = i; return t.name(el); }));
      for (let i = 0; i < expected.length; i++) {
        await page.press("Tab");
        await inPage(async (i, name) => {
          const el = document.activeElement;
          t.check(el.dataset.stop === String(i), `Tab stop ${i} should be ${name}, focus is on ${t.name(el)}`);
          const style = getComputedStyle(el);
          t.check(style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2, `${name} shows no focus outline`);
          // The home page scrolls smoothly, so the focused link arrives a moment after the key.
          await t.until(() => el.getBoundingClientRect().bottom > 0 && el.getBoundingClientRect().top < innerHeight, `${name} to scroll into the viewport on focus`);
        }, i, expected[i]);
      }
      result[path] = `${expected.length} Tab stops in order with a visible outline`;
    }
  }
  return { tab: result };
}

// Real Enter, Space, Escape and arrow presses: every interaction, both mini-games, then the scene itself.
async function keyboard() {
  const result = {};
  for (const { play } of langs) {
    await open(play);
    const actions = await page.eval(() => [...document.querySelectorAll("[data-action]")].map((button) => button.dataset.action));
    for (const [index, id] of actions.entries()) {
      const key = index % 2 ? "Enter" : "Space";
      await inPage((id) => document.querySelector(`[data-action="${id}"]`).focus(), id);
      await page.press("Enter");
      await inPage((id) => {
        t.check(document.querySelector("dialog").open, `${id}: Enter on the directory button opens no conversation`);
        t.check(document.activeElement.id === "panel-title", `${id}: the conversation does not take focus`);
        t.check(document.querySelector("#speech-readable").textContent === document.querySelector(`[data-transcript="${id}"] p`).textContent, `${id}: wrong first line`);
      }, id);
      await page.press("Escape");
      await inPage((id) => {
        t.check(!document.querySelector("dialog").open, `${id}: Escape leaves the conversation open`);
        t.check(document.activeElement.dataset.action === id, `${id}: Escape does not return focus to its button`);
      }, id);
      // Opening again also proves that switches toggle back and that a cancelled pickup stays in the room.
      await page.press("Enter");
      const lines = await inPage((id) => document.querySelectorAll(`[data-transcript="${id}"] p`).length, id);
      for (let i = 0; i < lines * 2 && await page.eval(() => document.querySelector("dialog").open); i++) await page.press(key);
      await inPage((id, key) => t.check(!document.querySelector("dialog").open, `${id}: ${key} does not finish the conversation`), id, key);
      if (id === "board" || id === "robot") {
        await inPage((id) => {
          t.check(!document.querySelector("#experiment").hidden && document.activeElement.id === "challenge-title", `${id}: the challenge does not open with focus`);
        }, id);
        for (const press of id === "board" ? ["ArrowRight", "Space", "Enter", "Space"] : ["Space", "ArrowRight", "ArrowRight", "Enter"]) await page.press(press);
        await inPage((id) => t.check(!document.querySelector("#challenge-again").hidden, `${id}: the keyboard cannot finish the challenge`), id);
        await page.press("Escape");
        await inPage((id) => t.check(document.querySelector("#experiment").hidden, `${id}: Escape does not leave the challenge`), id);
      }
      await inPage((id) => t.check(document.activeElement.dataset.action === id, `${id}: focus does not return to its button, it is on ${t.name(document.activeElement)}`), id);
    }
    await page.eval(() => t.check(document.querySelector("#inventory-count").textContent === "2", "both pickups are collected by keyboard"));

    await page.eval(() => document.querySelector("#enter").focus());
    await page.press("Enter");
    await page.eval(async () => {
      await t.until(() => document.activeElement.localName === "canvas", "the scene to take focus after Enter");
      const walker = await t.walker(), start = walker.x;
      await t.hold("ArrowRight", 300);
      t.check(walker.x > start, "ArrowRight does not walk");
      const afterArrow = walker.x;
      await t.hold("a", 300, true);
      t.check(walker.x < afterArrow, "Shift with A does not run back");
    });
    await page.press("Escape");
    await page.eval(() => t.check(document.activeElement.localName === "summary", "Escape does not move focus from the scene to the menu"));
    await page.press("Enter");
    for (const area of ["outside", "plaza", "study"]) {
      await inPage((area) => {
        t.check(document.querySelector(".menu").open, "the menu does not open from the keyboard");
        document.querySelector(`[data-travel="${area}"]`).focus();
      }, area);
      await page.press("Enter");
      await inPage((area) => {
        t.check(document.querySelector("#location").textContent === document.querySelector(`[data-travel="${area}"]`).textContent, `${area}: travel does not change area`);
        t.check(document.activeElement.localName === "canvas", `${area}: travel does not return focus to the scene`);
      }, area);
      if (area !== "study") { await page.press("Escape"); await page.press("Enter"); }
    }
    // The study's entry faces its board along an open aisle, so one held key reaches a target.
    await page.eval(async () => {
      const interact = document.querySelector("#interact");
      document.querySelector("canvas").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", code: "ArrowUp", bubbles: true, cancelable: true }));
      try { await t.until(() => !interact.disabled, "the walker to reach the board"); }
      finally { window.dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowUp", code: "ArrowUp", bubbles: true })); }
      t.check(interact.textContent === document.querySelector('[data-action="board"]').textContent, `walking up the aisle reaches ${interact.textContent}`);
    });
    await page.press("Space");
    await page.eval(() => t.check(document.querySelector("dialog.balloon").open, "Space in the scene opens no speech balloon"));
    for (let i = 0; i < 8 && await page.eval(() => document.querySelector("dialog").open); i++) await page.press("Space");
    await page.eval(() => t.check(!document.querySelector("#board-surface").hidden, "the board challenge does not start in the scene"));
    for (const press of ["ArrowRight", "Space", "Space", "Space"]) await page.press(press);
    await page.eval(() => t.check(!document.querySelector("#challenge-again").hidden, "the keyboard cannot finish the board in the scene"));
    await page.press("Escape");
    await page.eval(() => t.check(document.querySelector("#experiment").hidden && document.activeElement.localName === "canvas", "leaving the board does not return focus to the scene"));
    result[play] = `${actions.length} directory interactions, 2 challenges, entry, walking, running, travel and an in-scene target`;
  }
  return { keyboard: result };
}

// The game at this viewport, before and after entry: nothing off screen, nothing covered.
async function fit() {
  for (const { lang, play } of langs) {
    await open(play);
    await page.eval(async () => {
      const $ = (selector) => document.querySelector(selector);
      const finish = async () => { for (let i = 0; i < 12 && $("dialog").open; i++) { t.reachable($("#interact")); $("#interact").click(); } await t.wait(50); };
      const speech = async (id) => {
        $(`[data-action="${id}"]`).click();
        await t.wait(50);
        t.check($("dialog").open, `${id} opens no conversation`);
        t.inViewport($("dialog"));
        const balloon = $("dialog").getBoundingClientRect(), stage = $(".stage").getBoundingClientRect();
        t.check(!document.body.classList.contains("playing") || (balloon.top >= stage.top && balloon.bottom <= stage.bottom), `${id} balloon leaves the scene and covers the header or the controls`);
        t.check(getComputedStyle($("dialog")).overflowY === "auto" || $("#speech-hint").getBoundingClientRect().bottom <= $("dialog").getBoundingClientRect().bottom, `${id} conversation is cut off`);
        await finish();
      };
      const challenge = async (id) => {
        await speech(id);
        t.check(!$("#experiment").hidden, `${id} challenge does not start`);
        await t.wait(100);
        for (const el of t.controls().filter((el) => el.closest("#experiment, #board-surface"))) t.reachable(el);
        if (id === "board") {
          const surface = $("#board-surface").getBoundingClientRect(), stage = $(".stage").getBoundingClientRect();
          t.check(surface.top >= stage.top - 0.5 && surface.bottom <= stage.bottom + 0.5 && surface.left >= 0 && surface.right <= innerWidth, "the board answers leave the scene");
          for (const el of $("#board-surface").querySelectorAll("p, button")) {
            const r = el.getBoundingClientRect();
            t.check(r.top >= surface.top - 0.5 && r.bottom <= surface.bottom + 0.5, `${t.name(el)} spills out of the board`);
          }
        }
        t.inViewport($("#challenge-title"));
        t.check(document.documentElement.scrollHeight <= innerHeight, `${id} challenge makes the page scroll`);
        $("#challenge-leave").click();
        await t.wait(50);
      };
      await speech("university");
      await speech("inventory");
      await challenge("board");
      await challenge("robot");
      t.reachable($("#enter"));
      $("#enter").click();
      await t.until(() => $("canvas") && $("#enter").hidden, "the game to load");
      const walker = await t.walker();
      t.check(document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth, "the game makes the page scroll");
      for (const el of t.controls()) t.reachable(el);
      const canvas = $("canvas").getBoundingClientRect();
      t.check(canvas.width >= 240 && canvas.height >= 120, `the scene is only ${canvas.width} by ${canvas.height} pixels`);
      for (const area of ["plaza", "outside", "study"]) {
        $(".menu").open = true;
        for (const el of t.controls().filter((el) => el.closest(".menu"))) t.reachable(el);
        $(`[data-travel="${area}"]`).click();
        await t.wait(100);
        t.check(!$(".menu").open, "travel leaves the menu over the scene");
        const camera = walker.scene.cameras.main, feet = camera.matrixCombined.transformPoint(walker.x, walker.y);
        t.check(feet.x >= 0 && feet.x <= canvas.width && feet.y >= 0 && feet.y <= canvas.height, `${area}: the walker is outside the visible scene`);
        t.check(camera.zoom * 384 >= canvas.width && camera.zoom * 256 >= canvas.height, `${area}: the map leaves an empty band`);
      }
      await speech("paper");
      t.check($("dialog").classList.contains("balloon"), "speech in the scene is not a balloon");
      await challenge("board");
      await challenge("robot");
      for (const el of t.controls()) t.reachable(el);
    });
    const before = await page.eval(() => ({ x: window.walker.x, y: window.walker.y }));
    await page.click('[data-direction="left"]');
    await inPage((before) => t.check(window.walker.x < before.x, "the on-screen direction button does not move the walker"), before);
    await inPage((lang) => t.layout(lang), lang);
  }
  return { fit: "conversations, both challenges, entry, three areas, menu and controls inside the viewport in both languages" };
}

// Needs a browser started with --force-prefers-reduced-motion.
async function motion() {
  for (const { home, play } of langs) {
    await open(home);
    await page.eval(async () => {
      t.check(matchMedia("(prefers-reduced-motion: reduce)").matches, "this browser does not report reduced motion");
      document.querySelector('[data-move="reproduce"]').click();
      await t.wait(50);
      const moving = document.getAnimations().map((animation) => animation.animationName || animation.transitionProperty);
      t.check(moving.length === 0, `the home page still animates: ${moving}`);
    });
    await open(play);
    await page.eval(async () => {
      const $ = (selector) => document.querySelector(selector);
      $('[data-action="university"]').click();
      t.check($("#speech-typed").textContent === $("#speech-readable").textContent, "speech types letter by letter");
      $("dialog").close();
      $("#enter").click();
      await t.until(() => $("canvas") && $("#enter").hidden, "the game to load");
      const walker = await t.walker(), start = walker.x;
      let animated = false;
      const watch = setInterval(() => { animated ||= walker.anims.isPlaying; }, 10);
      await t.hold("ArrowRight", 300);
      clearInterval(watch);
      t.check(walker.x > start, "the walker does not move");
      t.check(!animated, "the walk cycle plays");
      const fish = walker.scene.children.getByName("fish"), splash = walker.scene.children.getByName("splash");
      let leapt = false, rippled = false;
      $('[data-action="pond"]').click();
      $("dialog").close();
      for (let i = 0; i < 40; i++) { leapt ||= fish.visible; rippled ||= splash.visible && splash.alpha === 1; await t.wait(25); }
      t.check(!leapt, "the fish leaps");
      t.check(rippled, "the pond shows no still ripple");
      t.check(document.getAnimations().length === 0, "the game page runs a CSS animation");
    });
  }
  return { motion: "no CSS animation, instant speech, still walker and still pond ripple in both languages" };
}

// Needs a browser started with --blink-settings=scriptEnabled=false. page.eval still runs, through the debugger.
async function noscript() {
  for (const { lang, home, play } of langs) {
    await open(home);
    await inPage((lang) => {
      t.layout(lang);
      t.check(!document.querySelector("button")?.checkVisibility(), "the home page shows a button that cannot work");
      for (const id of ["open-source", "skills", "quests"]) t.check(document.getElementById(id).textContent.trim().length > 50, `#${id} is empty`);
    }, lang);
    await open(play);
    await inPage((lang) => t.unscripted(lang), lang);
    await page.click("#transcripts > summary");
    await inPage(() => {
      const sections = [...document.querySelectorAll("[data-transcript]")];
      t.check(sections.length >= 16 && sections.every((section) => section.checkVisibility() && section.querySelector("p").textContent.trim()), "the transcripts do not open");
      t.check(document.querySelector("#degree").checkVisibility(), "the degree wording is hidden");
    });
    for (const [selector, path] of [["#fallback a", home], ["nav a[href$='posts/']", "/posts/"]]) {
      await open(play);
      await page.click(selector);
      await expectPage(path, path === "/posts/" ? "en" : lang);
    }
  }
  return { noscript: "home, journal, the game's fallback, links and transcripts in both languages" };
}

// The server answers 404 for any path named by the `fail` cookie.
// A script that fails leaves the plain page; any other file fails after entry, and the second attempt must work.
async function failure() {
  const failed = [];
  for (const { lang, play } of langs) {
    for (const script of ["plaza-entry.js", "plaza.js", "plaza-map.js", "plaza-dialogue.js"]) {
      await open(play);
      await inPage((script) => { document.cookie = `fail=${script}; path=/`; }, script);
      await open(play);
      await inPage((lang) => { document.cookie = "fail=; path=/; max-age=0"; t.unscripted(lang); }, lang);
      failed.push(`${play} ${script}`);
    }
    for (const asset of ["phaser.min.js", "plaza-navigation.tmj", "plaza-art/interior.tmj", "plaza-art/walker-motion.json", "plaza-art/interior-tiles.png", "plaza-art/walker-approved.png"]) {
      await open(play);
      await inPage((asset) => {
        document.cookie = `fail=${encodeURIComponent(asset)}; path=/`;
        document.querySelector("#enter").focus();
      }, asset);
      await page.press("Enter");
      await inPage(async (asset) => {
        const $ = (selector) => document.querySelector(selector);
        await t.until(() => $("#loading").textContent === $("#loading").dataset.error, `the error message after ${asset} fails`);
        await t.wait(100);
        t.check(!$("canvas") && $("#playable").hidden && $("#controls").hidden && !document.body.classList.contains("playing"), `${asset}: a broken scene stays on the page`);
        t.check($("#fallback").checkVisibility() && $("#fallback a").checkVisibility(), `${asset}: no fallback link`);
        t.check(!$("#enter").hidden && !$("#enter").disabled, `${asset}: no second attempt offered`);
        t.check(document.activeElement === $("#enter"), `${asset}: keyboard focus is lost, it is on ${t.name(document.activeElement)}`);
        t.layout(document.documentElement.lang);
        $('[data-action="university"]').click();
        t.check($("dialog").open, `${asset}: reading without walking stops working`);
        $("dialog").close();
        document.cookie = "fail=; path=/; max-age=0";
      }, asset);
      // In its own step, because the closed conversation hands focus back to its button after the step above ends.
      await page.eval(() => document.querySelector("#enter").focus());
      await page.press("Enter");
      await inPage(async (asset) => {
        const $ = (selector) => document.querySelector(selector);
        await t.until(() => $("canvas") && $("#enter").hidden, `the second attempt after ${asset} fails`);
        await t.walker();
        t.check(document.querySelectorAll("canvas").length === 1 && $("#loading").textContent === "" && $("#fallback").hidden, `${asset}: the second attempt leaves the failure on screen`);
      }, asset);
      failed.push(`${play} ${asset}`);
    }
  }
  return { failure: failed };
}

const all = { pages, tree, tab, keyboard, fit, motion, noscript, failure };
const results = {};
for (const name of scenarios) Object.assign(results, await all[name]());
console.log(JSON.stringify(results));
