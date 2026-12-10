#!/usr/bin/env node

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
      ? "The domain has conflicting Zoho MX regions. Check Zoho Admin Console before continuing."
      : "No supported Zoho MX record was found for this mailbox domain.");
  }
  return [...regions][0];
}

async function main() {
  console.log("StitchLab AI — Zoho refresh-token helper");
  console.log("Inputs are hidden where they are credentials. Nothing is saved to disk.\n");

  const email = await prompt("Existing Zoho sender mailbox (e.g. arslan@stitchlabai.space): ");
  const domain = email.split("@")[1]?.toLowerCase();
  if (!domain || !/^[a-z0-9.-]+$/.test(domain)) throw new Error("Enter a valid email address.");

  // Use DNS-over-HTTPS so this works even when the PC/router blocks direct DNS.
  // This matches the production Pages Function's public MX lookup.
  const dnsUrl = new URL("https://cloudflare-dns.com/dns-query");
  dnsUrl.searchParams.set("name", domain);
  dnsUrl.searchParams.set("type", "MX");
  let dnsResponse;
  try {
    dnsResponse = await fetch(dnsUrl, {
      headers: { Accept: "application/dns-json" }
    });
  } catch {
    throw new Error("Could not reach public DNS over HTTPS. Check that this PC can open HTTPS websites.");
  }
  let dns = {};
  try { dns = await dnsResponse.json(); } catch {}
  if (!dnsResponse.ok || Number(dns.Status) !== 0) {
    throw new Error("Public DNS could not return MX records for the sender domain.");
  }

  const mx = (Array.isArray(dns.Answer) ? dns.Answer : [])
    .filter(answer => Number(answer.type) === 15)
    .map(answer => {
      const match = String(answer.data || "").trim().match(/^\\d+\\s+([a-z0-9.-]+)\\.?$/i);
      return match ? { exchange: match[1] } : null;
    })
    .filter(Boolean);
  const region = regionFromMx(mx);
  const accountsBase = DATA_CENTERS[region];
  console.log("Detected Zoho data center: " + region);

  const clientId = await prompt("Zoho Self Client ID: ", true);
  const clientSecret = await prompt("Zoho Self Client Secret: ", true);
  const authorizationCode = await prompt("Fresh authorization code from Zoho API Console (expires quickly): ", true);
  if (!clientId || !clientSecret || !authorizationCode) throw new Error("All three Zoho credentials are required.");

  const tokenUrl = new URL(accountsBase + "/oauth/v2/token");
  tokenUrl.searchParams.set("client_id", clientId);
  tokenUrl.searchParams.set("client_secret", clientSecret);
  tokenUrl.searchParams.set("grant_type", "authorization_code");
  tokenUrl.searchParams.set("code", authorizationCode);

  const response = await fetch(tokenUrl, { method: "POST", headers: { Accept: "application/json" } });
  let result = {};
  try { result = await response.json(); } catch {}
  if (!response.ok || !result.refresh_token) {
    const reason = result.error || result.error_description || "Zoho did not return a refresh token.";
    throw new Error("Token exchange failed: " + String(reason).slice(0, 180));
  }

  console.log("\nZoho authorization succeeded.");
  console.log("Zoho Accounts endpoint: " + accountsBase);
  console.log("\nCopy this value directly into Cloudflare Production secret ZOHO_REFRESH_TOKEN:");
  console.log(result.refresh_token);
  console.log("\nAlso save the Client ID and Client Secret as their matching Cloudflare secrets.");
  console.log("Do not paste any of these values into chat, GitHub, or source code.");
}

main().catch(error => {
  console.error("\n" + (error && error.message ? error.message : "Zoho token setup failed."));
  process.exitCode = 1;
});
