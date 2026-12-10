const COOKIE_NAME = "stitchlab_payment_admin";
const ISSUER = "stitchlabai-payment-admin";
const SESSION_SECONDS = 8 * 60 * 60;
const encoder = new TextEncoder();

function toBase64Url(bytes) {
  let binary = "";
  for (const value of bytes) binary += String.fromCharCode(value);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), character => character.charCodeAt(0));
}

async function hmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin"
    }
  });
}

export function isSameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function verifyAdminPassword(env, candidate) {
  const expected = env.PAYMENT_ADMIN_SECRET;
  if (typeof expected !== "string" || expected.length < 40 || typeof candidate !== "string") return false;
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
    crypto.subtle.digest("SHA-256", encoder.encode(candidate))
  ]);
  const a = new Uint8Array(left);
  const b = new Uint8Array(right);
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

export async function createAdminCookie(env, now = Math.floor(Date.now() / 1000)) {
  const secret = env.PAYMENT_ADMIN_SECRET;
  if (typeof secret !== "string" || secret.length < 40) throw new Error("PAYMENT_ADMIN_SECRET is not configured");
  const payload = toBase64Url(encoder.encode(JSON.stringify({
    iss: ISSUER,
    iat: now,
    exp: now + SESSION_SECONDS,
    nonce: crypto.randomUUID()
  })));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload));
  const token = payload + "." + toBase64Url(new Uint8Array(signature));
  return COOKIE_NAME + "=" + token + "; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=" + SESSION_SECONDS;
}

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const item of header.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() === name) return item.slice(separator + 1).trim();
  }
  return "";
}

export async function isAdminAuthenticated(request, env, now = Math.floor(Date.now() / 1000)) {
  const secret = env.PAYMENT_ADMIN_SECRET;
  if (typeof secret !== "string" || secret.length < 40) return false;
  const token = readCookie(request, COOKIE_NAME);
  const parts = token.split(".");
  if (parts.length !== 2 || parts[0].length > 2048 || parts[1].length > 256) return false;
  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      fromBase64Url(parts[1]),
      encoder.encode(parts[0])
    );
    if (!valid) return false;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[0])));
    return payload.iss === ISSUER &&
      Number.isInteger(payload.iat) &&
      Number.isInteger(payload.exp) &&
      payload.iat <= now + 60 &&
      payload.exp > now &&
      payload.exp - payload.iat <= SESSION_SECONDS;
  } catch {
    return false;
  }
}

export function clearAdminCookie() {
  return COOKIE_NAME + "=; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0";
}

async function encryptionKey(secret) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("PRO_TOKEN_SECRET is not configured");
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode("stitchlabai-payment-code-encryption-v1"),
      info: encoder.encode("payment-order-pro-access-code")
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptProCode(secret, code) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await encryptionKey(secret),
    encoder.encode(code)
  );
  return "v1." + toBase64Url(iv) + "." + toBase64Url(new Uint8Array(ciphertext));
}

export async function decryptProCode(secret, encrypted) {
  const parts = String(encrypted || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") throw new Error("Stored access code cannot be decrypted");
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64Url(parts[1]) },
    await encryptionKey(secret),
    fromBase64Url(parts[2])
  );
  return new TextDecoder().decode(plaintext);
}
