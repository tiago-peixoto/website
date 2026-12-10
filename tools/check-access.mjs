// Access checks in a real Chrome against the built site: `npm run check:access`.
// Needs chrome-devtools-axi on PATH, so it is not part of `npm test`.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const site = fileURLToPath(new URL("../_site", import.meta.url));
const script = readFileSync(new URL("./check-access-browser.js", import.meta.url), "utf8");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".tmj": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".xml": "application/xml", ".txt": "text/plain" };

// Answers 404 for any path that contains the value of the `fail` cookie, so a page can break one file and then restore it.
const server = createServer(async (request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, "http://localhost").pathname));
  const fail = /(?:^|; )fail=([^;]+)/.exec(request.headers.cookie || "")?.[1];
  const file = join(site, path.endsWith("/") ? `${path}index.html` : path);
  try {
    if (fail && path.includes(decodeURIComponent(fail))) throw new Error("failed on request");
    const body = await readFile(file);
    response.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream", "cache-control": "no-store" }).end(body);
  } catch {
    response.writeHead(404, { "cache-control": "no-store" }).end("not found");
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const desktop = "1280x720x1", wide = "1920x1080x1", zoomed = "640x360x2", phone = "390x844x3,mobile,touch";
// 640x360 at twice the pixel density is what a 1280x720 window shows at 200% zoom.
const browsers = [
  { name: "default", flags: "", runs: [[desktop, "pages,tree,tab,keyboard,fit,failure"], [wide, "pages,fit"], [zoomed, "pages,tab,fit"], [phone, "pages,fit"]], lighthouse: true },
  { name: "motion", flags: "--force-prefers-reduced-motion", runs: [[desktop, "motion"]] },
  { name: "noscript", flags: "--blink-settings=scriptEnabled=false", runs: [[desktop, "noscript"], [zoomed, "noscript"], [phone, "noscript"]] },
];
const reports = mkdtempSync(join(tmpdir(), "check-access-"));
let failed = false;
for (const { name, flags, runs, lighthouse } of browsers) {
  const env = { ...process.env, CHROME_DEVTOOLS_AXI_SESSION: `check-access-${process.pid}-${name}`, CHROME_DEVTOOLS_AXI_CHROME_ARGS: flags };
  // Not execFileSync: this process also serves the pages the browser asks for.
  const axi = (args, input = "") => new Promise((resolve, reject) => {
    execFile("chrome-devtools-axi", args, { env, timeout: 900000 }, (error, stdout, stderr) => error ? reject(new Error(`${args[0]}: ${stdout}${stderr || error.message}`)) : resolve(stdout)).stdin.end(input);
  });
  try {
    await axi(["open", `${base}/`]); // emulate needs an open page
    for (const [viewport, scenarios] of runs) {
      await axi(["emulate", "--viewport", viewport]);
      const output = await axi(["run"], `const config = ${JSON.stringify({ base, scenarios: scenarios.split(",") })};\n${script}`);
      console.log(`ok: ${name} browser at ${viewport}: ${output.trim()}`);
    }
    if (lighthouse) {
      await axi(["emulate", "--viewport", desktop]);
      for (const path of ["/", "/pt/", "/posts/", "/play/", "/pt/play/"]) {
        await axi(["open", base + path]);
        await axi(["lighthouse", "--output-dir", reports]);
        const { audits, categories } = JSON.parse(readFileSync(join(reports, "report.json"), "utf8"));
        const failures = categories.accessibility.auditRefs.map(({ id }) => audits[id]).filter((audit) => audit.score !== null && audit.score < 1).map((audit) => audit.id);
        assert.deepEqual(failures, [], `${path}: Lighthouse accessibility audits fail`);
        console.log(`ok: Lighthouse accessibility audits pass on ${path}`);
      }
    }
  } catch (error) {
    failed = true;
    console.error(`FAILED in the ${name} browser: ${error.message}`);
  } finally {
    await axi(["stop"]).catch(() => {});
  }
}
rmSync(reports, { recursive: true, force: true });
server.close();
process.exit(failed ? 1 : 0);
