"use strict";

// Keep these checks outside dist: they exercise build tools, not the app.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { createRequire } = require("node:module");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");
const { gzipSync } = require("node:zlib");

// Resolve from each consumer: a patched top-level tar can hide an older nested copy.
const builder = createRequire(require.resolve("electron-builder"));
const appBuilder = createRequire(builder.resolve("app-builder-lib"));
const rebuild = createRequire(appBuilder.resolve("@electron/rebuild"));
const gyp = createRequire(rebuild.resolve("node-gyp"));

test("builder and native rebuild resolve the patched archive tools", () => {
  for (const parent of [appBuilder, gyp]) {
    const version = parent("tar/package.json").version;
    const [major, minor, patch] = version.split(".").map(Number);
    assert.ok(major === 8 && (minor > 2 || (minor === 2 && patch >= 4)), version);
  }
  const runner = rebuild("node-gyp")();
  runner.parseArgv(["node", "node-gyp", "rebuild"]);
  assert.equal(runner.todo[0].name, "rebuild");
  assert.equal(typeof runner.commands.rebuild, "function");
});

test("builder can extract prefixed tool archives and preserve binary data", async (t) => {
  const dir = await fs.mkdtemp(join(tmpdir(), "pulsebench-packaging-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const source = join(dir, "source");
  const archive = join(dir, "tools.tar");
  const output = join(dir, "output");
  const bytes = Buffer.from([0, 100, 255, 13, 10, 0]);
  await fs.mkdir(source);
  await fs.writeFile(join(source, "tool.bin"), bytes);

  // Match the builder's file-based create call and run its real strip-one extractor.
  await appBuilder("tar").create(
    { file: archive, portable: true, cwd: source, prefix: "tools" },
    ["."],
  );
  await fs.writeFile(archive + ".gz", gzipSync(await fs.readFile(archive)));
  const { extractArchive } = builder("app-builder-lib/out/util/electronGet.js");
  await extractArchive(archive + ".gz", output);
  assert.deepEqual(await fs.readFile(join(output, "tool.bin")), bytes);

  // An empty tool archive must not replace an existing working tool.
  const empty = join(dir, "empty.tar.gz");
  await fs.writeFile(empty, gzipSync(Buffer.alloc(1024)));
  await assert.rejects(extractArchive(empty, output));
  assert.deepEqual(await fs.readFile(join(output, "tool.bin")), bytes);
});
