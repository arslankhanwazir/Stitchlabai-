#!/usr/bin/env node
import { request as httpsRequest } from "node:https";
import { randomBytes } from "node:crypto";

const REDIRECT_URI = "https://stitchlabai.space/payments-admin.html";
const SCOPES = "ZohoMail.accounts.READ,ZohoMail.messages.CREATE";
const DATA_CENTERS = {
  "zoho.com": "https://accounts.zoho.com",
  "zoho.eu": "https://accounts.zoho.eu",
  "zoho.in": "https://accounts.zoho.in",
  "zoho.com.au": "https://accounts.zoho.com.au",
  "zoho.jp": "https://accounts.zoho.jp",
  "zoho.com.cn": "https://accounts.zoho.com.cn",
  "zoho.ae": "https://accounts.zoho.ae",
  "zoho.sa": "https://accounts.zoho.sa",
  "zohocloud.ca": "https://accounts.zohocloud.ca"
};

function prompt(label, hidden = false) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
    throw new Error("Run this helper in an interactive Windows Terminal or Command Prompt.");
  }
  return new Promise((resolve, reject) => {
    process.stdout.write(label);
    let value = "";
    const finish = error => {
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value.trim());
    };
    const onData = chunk => {
      for (const char of chunk.toString("utf8")) {
        if (char === "\u0003") return finish(new Error("Cancelled."));
        if (char === "\r" || char === "\n") return finish();
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
          if (!hidden) process.stdout.write("\b \b");
          continue;
        }
        if (char >= " " && char !== "\u007f") {
          value += char;
          if (!hidden) process.stdout.write(char);
        }
      }
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on("data", onData);
  });
}

function queryDnsOverHttps(domain, resolver) {
  return new Promise((resolve, reject) => {
    const query = new URLSearchParams({ name: domain, type: "MX" });
    const options = {
      hostname: resolver.ip,
      port: 443,
      servername: resolver.host,
      method: "GET",
      path: "/dns-query?" + query.toString(),
      headers: { Host: resolver.host, Accept: "application/dns-json" }
    };
    const request = httpsRequest(options, response => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", chunk => {
        body += chunk;
        if (body.length > 100000) request.destroy(new Error("DNS response was unexpectedly large."));
      });
      response.on("end", () => {
        if (response.statusCode !== 200) {
          reject(new Error("Public DNS resolver returned HTTP " + response.statusCode + "."));
          return;
        }
        try {
          const result = JSON.parse(body);
          if (Number(result.Status) !== 0) {
            reject(new Error("Public DNS resolver returned DNS status " + result.Status + "."));
            return;
          }
          resolve(result);
        } catch {
          reject(new Error("Public DNS resolver returned an invalid response."));
        }
      });
    });
    request.setTimeout(8000, () => request.destroy(new Error("Public DNS resolver timed out.")));
    request.on("error", reject);
    request.end();
  });
}

async function lookupMxWithoutLocalDns(domain) {
  const resolvers = [
    { ip: "1.1.1.1", host: "cloudflare-dns.com" },
    { ip: "8.8.8.8", host: "dns.google" }
  ];
  let lastError;
  for (const resolver of resolvers) {
    try { return await queryDnsOverHttps(domain, resolver); }
    catch (error) { lastError = error; }
  }
  throw new Error(
    "Could not reach public DNS-over-HTTPS resolvers. Check outbound HTTPS connectivity. " +
    (lastError && lastError.message ? lastError.message : "")
  );
}

function regionFromMx(records) {
  const regions = new Set();
  for (const record of records) {
    const host = String(record.exchange || "").toLowerCase().replace(/\.$/, "");
    for (const suffix of Object.keys(DATA_CENTERS)) {
      if (host === "mx." + suffix || host === "mx2." + suffix || host === "mx3." + suffix) {
        regions.add(suffix);
      }
    }
  }
  if (regions.size !== 1) {
    throw new Error(regions.size
      ? "The domain has conflicting Zoho MX regions. Check the existing Zoho mail configuration."
      : "No supported Zoho MX record was found for this mailbox domain.");
  }
  return [...regions][0];
}

async function main() {
  console.log("StitchLab AI — Zoho Mail authorization helper");
  console.log("Uses the Zoho Mail server-based OAuth flow. Credentials are hidden and nothing is saved to disk.\n");

  const email = await prompt("Existing Zoho sender mailbox (e.g. arslan@stitchlabai.space): ");
  const domain = email.split("@")[1]?.toLowerCase();
  if (!domain || !/^[a-z0-9.-]+$/.test(domain)) throw new Error("Enter a valid email address.");

  console.log("Detecting Zoho region from the existing public MX records…");
  const dns = await lookupMxWithoutLocalDns(domain);
  const mx = (Array.isArray(dns.Answer) ? dns.Answer : [])
    .filter(answer => Number(answer.type) === 15)
    .map(answer => {
      const match = String(answer.data || "").trim().match(/^\d+\s+([a-z0-9.-]+)\.?$/i);
      return match ? { exchange: match[1] } : null;
    })
    .filter(Boolean);
  const region = regionFromMx(mx);
  const accountsBase = DATA_CENTERS[region];
  console.log("Detected Zoho data center: " + region);

  const clientId = await prompt("Zoho Server-based Client ID: ", true);
  const clientSecret = await prompt("Zoho Server-based Client Secret: ", true);
  if (!clientId || !clientSecret) throw new Error("Client ID and Client Secret are required.");

  const state = randomBytes(32).toString("base64url");
  const authUrl = new URL(accountsBase + "/oauth/v2/auth");
  authUrl.searchParams.set("scope", SCOPES);
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("prompt", "consent");
  authUrl.searchParams.set("redirect_uri", REDIRECT_URI);
  authUrl.searchParams.set("state", state);

  console.log("\nSTEP 1 — Open this authorization link in Chrome:");
  console.log(authUrl.toString());
  console.log("\nSTEP 2 — Sign in to Zoho if prompted and click Accept.");
  console.log("Zoho will redirect to the StitchLab payment dashboard. The redirect page must be deployed first.");
  console.log("\nSTEP 3 — Copy the FULL URL from the browser address bar after the redirect.");
  const callbackUrl = await prompt("Paste the full redirected URL here (input hidden): ", true);

  let callback;
  try { callback = new URL(callbackUrl); }
  catch { throw new Error("The pasted value is not a valid redirected URL."); }
  if (callback.origin + callback.pathname !== REDIRECT_URI) {
    throw new Error("Redirect URL does not match the registered StitchLab callback URL.");
  }
  if (callback.searchParams.get("state") !== state) {
    throw new Error("OAuth state did not match. Restart authorization; do not reuse this URL.");
  }
  if (callback.searchParams.get("error")) {
    throw new Error("Zoho authorization failed: " + callback.searchParams.get("error"));
  }
  const code = callback.searchParams.get("code");
  if (!code) throw new Error("Zoho did not return an authorization code.");
  const responseAccounts = callback.searchParams.get("accounts-server");
  if (responseAccounts) {
    const returned = new URL(responseAccounts);
    if (returned.origin !== accountsBase) {
      throw new Error("Zoho callback data center did not match the detected region.");
    }
  }

  const tokenUrl = new URL(accountsBase + "/oauth/v2/token");
  tokenUrl.searchParams.set("code", code);
  tokenUrl.searchParams.set("grant_type", "authorization_code");
  tokenUrl.searchParams.set("client_id", clientId);
  tokenUrl.searchParams.set("client_secret", clientSecret);
  tokenUrl.searchParams.set("redirect_uri", REDIRECT_URI);
  tokenUrl.searchParams.set("scope", SCOPES);
  tokenUrl.searchParams.set("state", state);

  const tokenResponse = await fetch(tokenUrl, {
    method: "POST",
    headers: { Accept: "application/json" }
  });
  let result = {};
  try { result = await tokenResponse.json(); } catch {}
  if (!tokenResponse.ok || !result.refresh_token) {
    const reason = result.error || result.error_description || "Zoho did not return a refresh token.";
    throw new Error("Token exchange failed: " + String(reason).slice(0, 180) + ". The code expires quickly; restart the authorization flow.");
  }

  console.log("\nZoho authorization succeeded.");
  console.log("Zoho Accounts endpoint: " + accountsBase);
  console.log("Granted scopes: " + String(result.scope || SCOPES));
  console.log("\nCopy this value directly into Cloudflare Production secret ZOHO_REFRESH_TOKEN:");
  console.log(result.refresh_token);
  console.log("\nAlso save Client ID and Client Secret as their matching Cloudflare Production secrets.");
  console.log("Do not paste credentials into chat, GitHub, or source code.");
}

main().catch(error => {
  console.error("\n" + (error && error.message ? error.message : "Zoho authorization failed."));
  process.exitCode = 1;
});
