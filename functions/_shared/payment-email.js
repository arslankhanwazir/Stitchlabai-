function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[character]);
}

function requiredSetting(env, key) {
  const value = String(env[key] || "").trim();
  if (!value) throw new Error("Email delivery is not configured. Missing " + key + ".");
  return value;
}

function httpsBaseUrl(value, label) {
  let url;
  try { url = new URL(value); } catch { throw new Error(label + " must be a valid HTTPS URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error(label + " must be a clean HTTPS base URL.");
  }
  return url.toString().replace(/\/+$/, "");
}

function safeErrorText(value) {
  return String(value || "")
    .replace(/1000\\.[A-Za-z0-9._-]{12,}/g, "[redacted Zoho credential]")
    .replace(/(client_id|client_secret|refresh_token|authorization_code|code)=([^&\\s"'<>]+)/gi, "$1=[redacted]")
    .replace(/\\s+/g, " ")
    .trim()
    .slice(0, 260);
}

function htmlErrorSummary(raw) {
  const title = (String(raw).match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i) || [])[1] || "";
  const visible = String(raw)
    .replace(/<script\\b[^>]*>[\\s\\S]*?<\\/script>/gi, " ")
    .replace(/<style\\b[^>]*>[\\s\\S]*?<\\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
  return safeErrorText([title, visible].filter(Boolean).join(" — "));
}

async function readJson(response, provider) {
  let raw = "";
  try { raw = await response.text(); } catch {}
  let result = {};
  try { result = raw ? JSON.parse(raw) : {}; } catch {}
  if (!response.ok) {
    const description = result.error_description ||
      result.message ||
      result.error ||
      (result.status && result.status.description) ||
      (result.data && (result.data.moreInfo || result.data.message));
    const contentType = response.headers.get("content-type") || "unknown content type";
    const endpoint = (() => {
      try {
        const url = new URL(response.url);
        return url.origin + url.pathname;
      } catch { return "unknown endpoint"; }
    })();
    const detail = description
      ? safeErrorText(description)
      : contentType.toLowerCase().includes("text/html")
        ? htmlErrorSummary(raw) || "HTML error response contained no readable diagnostic."
        : "Response contained no structured error details.";
    const server = response.headers.get("server");
    const ray = response.headers.get("cf-ray");
    const metadata = [
      "content-type: " + contentType,
      "endpoint: " + endpoint,
      server ? "server: " + safeErrorText(server) : "",
      ray ? "request-id: " + safeErrorText(ray) : ""
    ].filter(Boolean).join("; ");
    throw new Error(provider + " returned HTTP " + response.status + ": " + detail + " (" + metadata + ")");
  }
  return result;
}

const ZOHO_DATA_CENTERS = {
  "zoho.com": { accounts: "https://accounts.zoho.com", mail: "https://mail.zoho.com" },
  "zoho.eu": { accounts: "https://accounts.zoho.eu", mail: "https://mail.zoho.eu" },
  "zoho.in": { accounts: "https://accounts.zoho.in", mail: "https://mail.zoho.in" },
  "zoho.com.au": { accounts: "https://accounts.zoho.com.au", mail: "https://mail.zoho.com.au" },
  "zoho.jp": { accounts: "https://accounts.zoho.jp", mail: "https://mail.zoho.jp" },
  "zoho.com.cn": { accounts: "https://accounts.zoho.com.cn", mail: "https://mail.zoho.com.cn" },
  "zoho.ae": { accounts: "https://accounts.zoho.ae", mail: "https://mail.zoho.ae" },
  "zoho.sa": { accounts: "https://accounts.zoho.sa", mail: "https://mail.zoho.sa" },
  "zohocloud.ca": { accounts: "https://accounts.zohocloud.ca", mail: "https://mail.zohocloud.ca" }
};

async function resolveZohoEndpoints(env, senderAddress) {
  const configuredAccounts = String(env.ZOHO_ACCOUNTS_BASE_URL || "").trim();
  const configuredMail = String(env.ZOHO_MAIL_API_BASE_URL || "").trim();
  if (configuredAccounts || configuredMail) {
    if (!configuredAccounts || !configuredMail) {
      throw new Error("Set both optional Zoho API base URLs, or leave both unset for automatic region detection.");
    }
    return {
      accounts: httpsBaseUrl(configuredAccounts, "ZOHO_ACCOUNTS_BASE_URL"),
      mail: httpsBaseUrl(configuredMail, "ZOHO_MAIL_API_BASE_URL")
    };
  }

  const senderDomain = String(senderAddress).split("@")[1].toLowerCase();
  if (!senderDomain || !/^[a-z0-9.-]+$/.test(senderDomain)) {
    throw new Error("PAYMENT_FROM_EMAIL must contain a valid mailbox domain.");
  }

  const dnsUrl = new URL("https://cloudflare-dns.com/dns-query");
  dnsUrl.searchParams.set("name", senderDomain);
  dnsUrl.searchParams.set("type", "MX");
  const dnsResponse = await fetch(dnsUrl.toString(), {
    method: "GET",
    headers: { Accept: "application/dns-json" }
  });
  const dns = await readJson(dnsResponse, "Zoho region MX lookup");
  if (Number(dns.Status) !== 0) {
    throw new Error("Could not resolve the sender domain's MX records to identify the Zoho region.");
  }

  const regions = new Set();
  for (const answer of Array.isArray(dns.Answer) ? dns.Answer : []) {
    if (Number(answer.type) !== 15) continue;
    const match = String(answer.data || "").trim().match(/^\d+\s+([a-z0-9.-]+)\.?$/i);
    if (!match) continue;
    const hostname = match[1].toLowerCase().replace(/\.$/, "");
    for (const suffix of Object.keys(ZOHO_DATA_CENTERS)) {
      if (hostname === "mx." + suffix || hostname === "mx2." + suffix || hostname === "mx3." + suffix) {
        regions.add(suffix);
      }
    }
  }

  if (regions.size !== 1) {
    throw new Error(regions.size
      ? "The sender domain has conflicting Zoho MX regions. Check its existing Zoho mail configuration."
      : "Could not identify a Zoho data center from the sender domain's MX records. Set both optional Zoho API base URLs explicitly.");
  }
  return ZOHO_DATA_CENTERS[[...regions][0]];
}

async function createZohoAccessToken(env, accountsBase) {
  const clientId = requiredSetting(env, "ZOHO_CLIENT_ID");
  const clientSecret = requiredSetting(env, "ZOHO_CLIENT_SECRET");
  const refreshToken = requiredSetting(env, "ZOHO_REFRESH_TOKEN");

  const tokenBody = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token"
  });

  const response = await fetch(accountsBase + "/oauth/v2/token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: tokenBody.toString()
  });
  const result = await readJson(response, "Zoho OAuth");
  if (!result.access_token) {
    throw new Error("Zoho OAuth did not return an access token. Check the Zoho refresh token and data center.");
  }
  return result.access_token;
}

async function findZohoAccountId(mailBase, accessToken, fromAddress) {
  const response = await fetch(mailBase + "/api/accounts", {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: "Zoho-oauthtoken " + accessToken
    }
  });
  const result = await readJson(response, "Zoho Mail account lookup");
  if (result.status && Number(result.status.code) !== 200) {
    throw new Error("Zoho Mail could not list the authorised mailbox accounts.");
  }

  const accounts = Array.isArray(result.data) ? result.data : [];
  const expected = fromAddress.toLowerCase();
  const account = accounts.find(item => {
    if (!item || !item.accountId || item.enabled === false) return false;
    const candidates = [
      item.primaryEmailAddress,
      item.mailboxAddress,
      item.incomingUserName,
      ...(Array.isArray(item.emailAddress) ? item.emailAddress.map(address => address && address.mailId) : [])
    ];
    return candidates.some(address => String(address || "").toLowerCase() === expected);
  });
  if (!account) {
    throw new Error("The configured PAYMENT_FROM_EMAIL was not found in the authorised Zoho Mail account.");
  }
  return String(account.accountId);
}

export async function sendProAccessEmail(env, order, code, idempotencyKey) {
  const fromAddress = requiredSetting(env, "PAYMENT_FROM_EMAIL");
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(fromAddress)) {
    throw new Error("PAYMENT_FROM_EMAIL must be the exact Zoho mailbox email address.");
  }

  const endpoints = await resolveZohoEndpoints(env, fromAddress);
  const name = escapeHtml(order.customer_name);
  const safeCode = escapeHtml(code);
  const html = [
    '<div style="margin:0;background:#f4f7fb;padding:36px 16px;font-family:Arial,Helvetica,sans-serif;color:#101b2d">',
    '<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e1e8f0;border-radius:18px;overflow:hidden">',
    '<div style="padding:28px 30px;background:#101b2d;color:#fff"><div style="font-size:12px;letter-spacing:2px;font-weight:700;color:#7ddce4">STITCHLAB AI</div>',
    '<h1 style="margin:12px 0 0;font-size:25px;line-height:1.25">Your Pro Studio Pass is ready</h1></div>',
    '<div style="padding:30px"><p style="margin:0 0 16px">Hi ' + name + ',</p>',
    '<p style="line-height:1.65;color:#425168">Your payment has been approved. Use this one-time access code to activate Pro Studio Pass in Workplan Studio.</p>',
    '<div style="margin:24px 0;padding:20px;text-align:center;background:#f4f7fb;border:1px dashed #9eb4cc;border-radius:12px">',
    '<div style="font-size:11px;letter-spacing:1.5px;color:#63748a;font-weight:700">YOUR PRO ACCESS CODE</div>',
    '<div style="margin-top:10px;font-family:Consolas,monospace;font-size:22px;font-weight:700;letter-spacing:1px;color:#172943;overflow-wrap:anywhere">' + safeCode + '</div></div>',
    '<p style="line-height:1.65;color:#425168">Open <a href="https://stitchlabai.space/workplan-studio" style="color:#315eea">Workplan Studio</a>, choose Enter Access Code, paste this code and select Activate Pro Studio.</p>',
    '<p style="line-height:1.65;color:#425168"><strong>Important:</strong> This code can be redeemed once and must be activated within 90 days. Once activated, your Pro access lasts 30 days on the browser where you activate it.</p>',
    '<p style="margin-top:26px;color:#64748b;font-size:13px">Need help? Reply to this email or contact StitchLab AI support on WhatsApp: 03358074323.</p>',
    '<p style="margin-top:24px;font-weight:700">StitchLab AI</p></div></div>',
    '<p style="max-width:560px;margin:14px auto;color:#8793a4;font-size:11px;text-align:center">This message was sent because your Workplan Studio payment was approved.</p></div>'
  ].join("");

  // Zoho Mail has no provider-side Idempotency-Key. A retry reuses the same
  // one-time code, so an uncertain timeout can duplicate the message but cannot
  // mint another entitlement.
  void idempotencyKey;

  const accessToken = await createZohoAccessToken(env, endpoints.accounts);
  const accountId = await findZohoAccountId(endpoints.mail, accessToken, fromAddress);
  const response = await fetch(endpoints.mail + "/api/accounts/" + encodeURIComponent(accountId) + "/messages", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: "Zoho-oauthtoken " + accessToken
    },
    body: JSON.stringify({
      fromAddress,
      toAddress: order.customer_email,
      subject: "Your StitchLab AI Pro Studio Pass access code",
      content: html,
      mailFormat: "html"
    })
  });

  const result = await readJson(response, "Zoho Mail");
  if (result.status && Number(result.status.code) !== 200) {
    const description = result.status.description || "message rejected";
    throw new Error("Zoho Mail rejected the message: " + String(description).slice(0, 180));
  }
  const messageId = result.data && (result.data.messageId || result.data.mailId);
  if (!messageId) {
    throw new Error("Zoho Mail did not return a message ID. Check the mailbox send permission and provider response.");
  }
  return String(messageId);
}
