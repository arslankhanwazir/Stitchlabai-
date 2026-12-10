import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const GENERATOR = resolve(ROOT, "scripts/generate-pro-credentials.mjs");

test("credential generator creates private code, ID and hash records", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stitchlab-pro-generator-"));
  try {
    const run = spawnSync(process.execPath, [GENERATOR, "--count=3", "--activation-days=15"], { cwd, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || run.stdout);
    const output = join(cwd, "private-pro-credentials");
    const names = (await readdir(output)).sort();
    assert.deepEqual(names, ["codes-to-issue.txt", "customer-register.csv", "seed.sql", "token-secret.txt"].sort());
    const codes = (await readFile(join(output, "codes-to-issue.txt"), "utf8")).trim().split(/\r?\n/);
    const register = (await readFile(join(output, "customer-register.csv"), "utf8")).trim().split(/\r?\n/);
    const seed = await readFile(join(output, "seed.sql"), "utf8");
    const secret = (await readFile(join(output, "token-secret.txt"), "utf8")).trim();
    assert.equal(codes.length, 3);
    assert.ok(codes.every(code => /^SLP-[A-F0-9]{32}$/.test(code)));
    assert.equal(register[0], "code_id,access_code,code_sha256,activation_expires_at_unix");
    assert.equal(register.length, 4);
    assert.ok(secret.length >= 64);
    assert.doesNotMatch(seed, new RegExp(codes.join("|")));
    const rows = register.slice(1).map(line => line.split(","));
    assert.deepEqual(rows.map(row => row[1]), codes);
    for (const [id, code, hash, expiry] of rows) {
      assert.match(id, /^[0-9a-f-]{36}$/i);
      assert.match(hash, /^[a-f0-9]{64}$/);
      assert.ok(Number(expiry) > 0);
      assert.ok(seed.includes("'" + id + "', '" + hash + "'"));
    }
    assert.equal((await stat(output)).mode & 0o777, 0o700);
    for (const name of names) assert.equal((await stat(join(output, name))).mode & 0o777, 0o600);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("generator refuses accidental overwrite and supports explicit rotation", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stitchlab-pro-rotation-"));
  try {
    const first = spawnSync(process.execPath, [GENERATOR, "--count=1"], { cwd, encoding: "utf8" });
    assert.equal(first.status, 0, first.stderr);
    const output = join(cwd, "private-pro-credentials");
    const before = await readFile(join(output, "codes-to-issue.txt"), "utf8");
    const priorRegister = await readFile(join(output, "customer-register.csv"), "utf8");
    const priorSecret = await readFile(join(output, "token-secret.txt"), "utf8");
    const blocked = spawnSync(process.execPath, [GENERATOR, "--count=1"], { cwd, encoding: "utf8" });
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.stderr, /already exists/);
    assert.equal(await readFile(join(output, "codes-to-issue.txt"), "utf8"), before);
    const rotated = spawnSync(process.execPath, [GENERATOR, "--count=2", "--force"], { cwd, encoding: "utf8" });
    assert.equal(rotated.status, 0, rotated.stderr);
    const after = (await readFile(join(output, "codes-to-issue.txt"), "utf8")).trim().split(/\r?\n/);
    assert.equal(after.length, 2);
    assert.notEqual(after[0], before.trim());
    assert.notEqual(await readFile(join(output, "token-secret.txt"), "utf8"), priorSecret);
    const seed = await readFile(join(output, "seed.sql"), "utf8");
    assert.match(seed, /UPDATE pro_access_codes SET revoked_at = \d+ WHERE revoked_at IS NULL;/);
    const archiveName = (await readdir(output)).find(name => name.startsWith("customer-register-archive-"));
    assert.ok(archiveName, "previous customer register must be archived during rotation");
    assert.equal(await readFile(join(output, archiveName), "utf8"), priorRegister);
    assert.equal((await stat(join(output, archiveName))).mode & 0o777, 0o600);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
