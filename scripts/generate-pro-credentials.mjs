#!/usr/bin/env node
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const output = resolve(process.cwd(), "private-pro-credentials");
const force = process.argv.includes("--force");
const countArg = process.argv.find(value => value.startsWith("--count="));
const activationDaysArg = process.argv.find(value => value.startsWith("--activation-days="));
const count = countArg ? Number(countArg.split("=")[1]) : 32;
const activationDays = activationDaysArg ? Number(activationDaysArg.split("=")[1]) : 90;

if (!Number.isInteger(count) || count < 1 || count > 200) throw new Error("Use --count=1..200.");
if (!Number.isInteger(activationDays) || activationDays < 1 || activationDays > 365) throw new Error("Use --activation-days=1..365.");

let previousRegister = null;
try {
  await readFile(resolve(output, "codes-to-issue.txt"));
  if (!force) throw new Error("private-pro-credentials already exists. Use --force only when intentionally rotating all codes.");
  try {
    previousRegister = await readFile(resolve(output, "customer-register.csv"), "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const now = Math.floor(Date.now() / 1000);
const activationExpiresAt = now + activationDays * 24 * 60 * 60;
const codes = [];
const inserts = [];
const customerRegister = [];

for (let index = 0; index < count; index += 1) {
  const code = "SLP-" + randomBytes(16).toString("hex").toUpperCase();
  const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const hash = createHash("sha256").update(normalized, "utf8").digest("hex");
  const id = randomUUID();
  codes.push(code);
  customerRegister.push(id + ',' + code + ',' + hash + ',' + activationExpiresAt);
  inserts.push(
    "INSERT INTO pro_access_codes (id, code_hash, plan, created_at, activation_expires_at) VALUES (" +
    "'" + id + "', '" + hash + "', 'pro_studio_pass', " + now + ", " + activationExpiresAt + ");"
  );
}

const tokenSecret = randomBytes(48).toString("base64url");
await mkdir(output, { recursive: true, mode: 0o700 });
await chmod(output, 0o700);

let archivedRegisterName = null;
if (force && previousRegister) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  archivedRegisterName = "customer-register-archive-" + stamp + "-" + randomUUID().slice(0, 8) + ".csv";
  await writeFile(resolve(output, archivedRegisterName), previousRegister, { mode: 0o600 });
}

const revokeExistingRows = force
  ? "-- Full rotation: revoke every previously issued Pro entitlement before inserting this batch.\n" +
    "UPDATE pro_access_codes SET revoked_at = " + now + " WHERE revoked_at IS NULL;\n"
  : "";

await writeFile(resolve(output, "codes-to-issue.txt"), codes.join("\n") + "\n", { mode: 0o600 });
await writeFile(resolve(output, "customer-register.csv"), "code_id,access_code,code_sha256,activation_expires_at_unix\n" + customerRegister.join("\n") + "\n", { mode: 0o600 });
await writeFile(resolve(output, "seed.sql"), revokeExistingRows + inserts.join("\n") + "\n", { mode: 0o600 });
await writeFile(resolve(output, "token-secret.txt"), tokenSecret + "\n", { mode: 0o600 });
for (const name of ["codes-to-issue.txt", "customer-register.csv", "seed.sql", "token-secret.txt"]) {
  await chmod(resolve(output, name), 0o600);
}
if (archivedRegisterName) await chmod(resolve(output, archivedRegisterName), 0o600);

console.log("Generated " + count + " Pro Studio Pass codes.");
console.log("Activation codes expire in " + activationDays + " days; each redeems into a 30-day Pro entitlement.");
console.log("Apply private-pro-credentials/seed.sql to the PRO_ACCESS_DB database.");
console.log("Keep customer-register.csv privately; it maps each plaintext code to its D1 record ID for support and revocation.");
if (archivedRegisterName) console.log("Previous customer register archived as " + archivedRegisterName + ". The generated seed SQL revokes all existing D1 Pro entitlements before inserting the replacement batch.");
console.log("Set private-pro-credentials/token-secret.txt as the Cloudflare Pages PRO_TOKEN_SECRET secret.");
console.log("Send codes-to-issue.txt only to verified paid customers. Never commit or publicly host the private directory.");
