// Temporary admin-gated Zoho OAuth diagnostic. Remove after investigation.
import { isAdminAuthenticated, isSameOrigin, jsonResponse } from "../../_shared/payment-admin.js";
import { sendPaymentOrderNotificationEmail, PAYMENT_ADMIN_NOTIFICATION_EMAIL } from "../../_shared/payment-email.js";

const UA = "StitchLabAI-MailDiagnostic/1.0 (+https://stitchlabai.space)";
const FAKE = {
  client_id: "1000." + "a".repeat(32),
  client_secret: "f".repeat(40),
  refresh_token: "1000." + "a".repeat(32) + "." + "b".repeat(32)
};
const ATTEMPT_EVENT = "internal_zoho_diag_refresh_attempt";
const SUCCESS_EVENT = "internal_zoho_diag_ua_success";
const SENTINEL = "00000000-0000-0000-0000-000000000000";

export function makeZohoRefreshRequest(base, credentials, addUserAgent) {
  const url = new URL(String(base || "").trim());
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid Zoho Accounts base URL");
  }
  const endpoint = url.toString().replace(/\/+$/, "") + "/oauth/v2/token";
  const headers = { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" };
  if (addUserAgent) headers["User-Agent"] = UA;
  const body = new URLSearchParams({
    refresh_token: credentials.refresh_token,
    client_id: credentials.client_id,
    client_secret: credentials.client_secret,
    grant_type: "refresh_token"
  }).toString();
  return { endpoint, options: { method: "POST", headers, body } };
}

const trimmed = value => typeof value === "string" ? value.trim() : "";
function safe(value, secrets = [], max = 180) {
  let text = String(value || "");
  for (const secret of secrets) if (secret && secret.length >= 4) text = text.split(secret).join("[redacted]");
  text = text.replace(/1000\.[A-Za-z0-9._-]{8,}/g, "[redacted]").replace(/\b[0-9a-f]{24,}\b/gi, "[redacted]");
  text = text.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}
function shape(raw) {
  const original = typeof raw === "string" ? raw : "";
  const value = original.trim();
  return {
    present: Boolean(value), length: value.length, hasOuterWhitespace: original !== value,
    hasInnerWhitespace: /\s/.test(value), hasQuotesOrBrackets: /["'`<>{}\[\]\\]/.test(value),
    hasNonAscii: /[^\x20-\x7e]/.test(value), startsWith1000: value.startsWith("1000."),
    dotParts: value ? value.split(".").length : 0
  };
}
function baseShape(raw, expectedOrigin) {
  const original = typeof raw === "string" ? raw : "";
  const value = original.trim();
  const result = { present: Boolean(value), hasOuterWhitespace: original !== value };
  if (!value) return result;
  try {
    const url = new URL(value);
    Object.assign(result, {
      validUrl: true,
      origin: url.origin,
      isHttps: url.protocol === "https:",
      hasPath: url.pathname !== "/",
      hasQueryOrHash: Boolean(url.search || url.hash),
      hasEmbeddedCredentials: Boolean(url.username || url.password),
      matchesExpectedOrigin: url.origin === expectedOrigin && url.pathname === "/"
    });
  } catch {
    result.validUrl = false;
  }
  return result;
}

async function responseSummary(response, secrets) {
  const reader = response.body?.getReader();
  let body = "", bytes = 0;
  if (reader) {
    const decoder = new TextDecoder();
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      const remaining = 65536 - bytes;
      if (item.value.byteLength > remaining) {
        body += decoder.decode(item.value.subarray(0, remaining));
        await reader.cancel();
        break;
      }
      body += decoder.decode(item.value, { stream: true });
      bytes += item.value.byteLength;
    }
    body += decoder.decode();
    try { reader.releaseLock(); } catch {}
  }
  const type = (response.headers.get("content-type") || "").toLowerCase();
  if (type.includes("json") || /^\s*[\[{]/.test(body)) {
    try {
      const parsed = JSON.parse(body);
      return {
        bodyKind: "json",
        jsonKeys: Object.keys(parsed || {}).slice(0, 16),
        accessTokenReceived: typeof parsed.access_token === "string" && Boolean(parsed.access_token),
        error: safe(parsed.error, secrets, 100),
        errorDescription: safe(parsed.error_description, secrets)
      };
    } catch {}
  }
  if (type.includes("html") || /<\s*(?:!doctype|html|body|title)/i.test(body)) {
    const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(body);
    const visible = body.replace(/<(script|style|noscript|template)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]*>/g, " ");
    return {
      bodyKind: "html",
      htmlTitle: title ? safe(title[1].replace(/<[^>]*>/g, " "), secrets, 120) : null,
      textExcerpt: safe(visible, secrets, 240)
    };
  }
  return { bodyKind: body ? "text" : "empty", textExcerpt: safe(body, secrets, 240) };
}
function safeResponseHeaders(response, secrets) {
  const allow = new Set(["server","via","date","content-type","content-length","content-encoding","cache-control","location","retry-after","cf-ray","cf-cache-status"]);
  const values = {}, names = [];
  for (const [name, value] of response.headers) {
    const key = name.toLowerCase();
    names.push(key);
    if (allow.has(key) || /(^|-)request-?id$|^x-(zoho|correlation)-/i.test(key)) {
      if (key === "location") {
        try { const u = new URL(value); values[key] = u.origin + u.pathname; } catch { values[key] = "[unparseable]"; }
      } else values[key] = safe(value, secrets, 160);
    }
  }
  return { values, names: names.sort() };
}
async function budget(env, now) {
  if (!env.PRO_ACCESS_DB) return false;
  const event = await env.PRO_ACCESS_DB.prepare(
    "INSERT INTO payment_order_events (id, order_id, event_type, created_at) " +
    "SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM payment_order_events WHERE event_type = ? AND created_at > ?) < 3"
  ).bind(crypto.randomUUID(), SENTINEL, ATTEMPT_EVENT, now, ATTEMPT_EVENT, now - 600).run();
  return Boolean(event.meta && event.meta.changes === 1);
}
async function recentUaSuccess(env, now) {
  if (!env.PRO_ACCESS_DB) return false;
  const row = await env.PRO_ACCESS_DB.prepare(
    "SELECT created_at FROM payment_order_events WHERE event_type = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 1"
  ).bind(SUCCESS_EVENT, now - 900).first();
  return Boolean(row && Number(row.created_at) >= now - 900);
}


const SELF_TEST_EVENT = "internal_zoho_diag_self_test_attempt";
const OWNER_NOTIFICATION_TEST_EVENT = "internal_owner_notification_test_attempt";

async function selfTestBudget(env, now) {
  if (!env.PRO_ACCESS_DB) return false;
  const event = await env.PRO_ACCESS_DB.prepare(
    "INSERT INTO payment_order_events (id, order_id, event_type, created_at) " +
    "SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM payment_order_events WHERE event_type = ? AND created_at > ?) < 1"
  ).bind(crypto.randomUUID(), SENTINEL, SELF_TEST_EVENT, now, SELF_TEST_EVENT, now - 600).run();
  return Boolean(event.meta && event.meta.changes === 1);
}

async function ownerNotificationTestBudget(env, now) {
  if (!env.PRO_ACCESS_DB) return false;
  const event = await env.PRO_ACCESS_DB.prepare(
    "INSERT INTO payment_order_events (id, order_id, event_type, created_at) " +
    "SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM payment_order_events WHERE event_type = ? AND created_at > ?) < 1"
  ).bind(crypto.randomUUID(), SENTINEL, OWNER_NOTIFICATION_TEST_EVENT, now, OWNER_NOTIFICATION_TEST_EVENT, now - 600).run();
  return Boolean(event.meta && event.meta.changes === 1);
}

async function readProviderJson(response) {
  let raw = "";
  try { raw = await response.text(); } catch {}
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch {}
  return { data: data && typeof data === "object" ? data : {}, raw };
}

function providerError(data, secrets) {
  const status = data && data.status && data.status.description;
  const message = data && (data.message || data.error_description || data.error);
  const nested = data && data.data && (data.data.message || data.data.moreInfo);
  return safe(status || message || nested || "Zoho returned no structured error details.", secrets, 160);
}

async function runZohoMailSelfTest(env, secrets) {
  const fromAddress = trimmed(env.PAYMENT_FROM_EMAIL);
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(fromAddress)) {
    return { ok: false, stage: "configuration", error: "PAYMENT_FROM_EMAIL is missing or invalid." };
  }

  const accountsBase = trimmed(env.ZOHO_ACCOUNTS_BASE_URL);
  const mailBase = trimmed(env.ZOHO_MAIL_API_BASE_URL);
  const accountShape = baseShape(accountsBase, "https://accounts.zoho.com");
  const mailShape = baseShape(mailBase, "https://mail.zoho.com");
  if (!accountShape.validUrl || !accountShape.isHttps || !accountShape.matchesExpectedOrigin || accountShape.hasPath ||
      accountShape.hasQueryOrHash || accountShape.hasEmbeddedCredentials ||
      !mailShape.validUrl || !mailShape.isHttps || !mailShape.matchesExpectedOrigin || mailShape.hasPath ||
      mailShape.hasQueryOrHash || mailShape.hasEmbeddedCredentials) {
    return { ok: false, stage: "configuration", error: "Zoho Accounts and Mail API base URLs must be clean HTTPS base URLs." };
  }

  const credentials = {
    client_id: trimmed(env.ZOHO_CLIENT_ID),
    client_secret: trimmed(env.ZOHO_CLIENT_SECRET),
    refresh_token: trimmed(env.ZOHO_REFRESH_TOKEN)
  };
  const built = makeZohoRefreshRequest(accountsBase, credentials, false);
  let oauthResponse;
  let oauthBody;
  try {
    oauthResponse = await fetch(built.endpoint, built.options);
    oauthBody = await readProviderJson(oauthResponse);
  } catch (error) {
    return { ok: false, stage: "oauth", error: safe(error && error.message, secrets, 160) };
  }
  const accessToken = oauthBody.data && oauthBody.data.access_token;
  if (!oauthResponse.ok || typeof accessToken !== "string" || !accessToken) {
    return {
      ok: false, stage: "oauth", httpStatus: oauthResponse.status,
      contentType: oauthResponse.headers.get("content-type") || "",
      error: providerError(oauthBody.data, secrets)
    };
  }

  let accountsResponse;
  let accountsBody;
  try {
    accountsResponse = await fetch(mailBase.replace(/\/+$/, "") + "/api/accounts", {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: "Zoho-oauthtoken " + accessToken
      }
    });
    accountsBody = await readProviderJson(accountsResponse);
  } catch (error) {
    return { ok: false, stage: "account_lookup", error: safe(error && error.message, secrets, 160) };
  }
  const accountData = accountsBody.data;
  if (!accountsResponse.ok ||
      (accountData.status && Number(accountData.status.code) !== 200) ||
      !Array.isArray(accountData.data)) {
    return {
      ok: false, stage: "account_lookup", httpStatus: accountsResponse.status,
      contentType: accountsResponse.headers.get("content-type") || "",
      error: providerError(accountData, secrets)
    };
  }

  const account = accountData.data.find(item => {
    if (!item || !item.accountId || item.enabled === false) return false;
    const candidates = [
      item.primaryEmailAddress,
      item.mailboxAddress,
      item.incomingUserName,
      ...(Array.isArray(item.emailAddress) ? item.emailAddress.map(address => address && address.mailId) : [])
    ];
    return candidates.some(address => String(address || "").toLowerCase() === fromAddress.toLowerCase());
  });
  if (!account) {
    return {
      ok: false, stage: "account_lookup", httpStatus: accountsResponse.status,
      error: "The configured PAYMENT_FROM_EMAIL was not found in the authorised Zoho Mail accounts."
    };
  }

  const testMessage = {
    fromAddress,
    toAddress: fromAddress,
    subject: "StitchLab AI — Zoho Mail connection test",
    content: "<div><p>This is a test message confirming that StitchLab AI can send mail through your Zoho mailbox.</p><p>No customer order or access code was involved.</p></div>",
    mailFormat: "html"
  };
  let sendResponse;
  let sendBody;
  try {
    sendResponse = await fetch(
      mailBase.replace(/\/+$/, "") + "/api/accounts/" + encodeURIComponent(String(account.accountId)) + "/messages",
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: "Zoho-oauthtoken " + accessToken
        },
        body: JSON.stringify(testMessage)
      }
    );
    sendBody = await readProviderJson(sendResponse);
  } catch (error) {
    return { ok: false, stage: "message_send", accountFound: true, error: safe(error && error.message, secrets, 160) };
  }

  const messageId = sendBody.data && sendBody.data.data &&
    (sendBody.data.data.messageId || sendBody.data.data.mailId);
  if (!sendResponse.ok ||
      (sendBody.data.status && Number(sendBody.data.status.code) !== 200) ||
      !messageId) {
    return {
      ok: false, stage: "message_send", accountFound: true,
      httpStatus: sendResponse.status,
      contentType: sendResponse.headers.get("content-type") || "",
      error: providerError(sendBody.data, secrets)
    };
  }
  return {
    ok: true, stage: "complete", accountFound: true,
    testEmailAccepted: true, recipient: fromAddress
  };
}

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: "origin_not_allowed" }, 403);
  if (!await isAdminAuthenticated(request, env)) return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  const raw = await request.text();
  if (raw.length > 1024) return jsonResponse({ ok: false, error: "request_too_large" }, 413);
  let input = {};
  if (raw.trim()) { try { input = JSON.parse(raw); } catch { return jsonResponse({ ok: false, error: "invalid_json" }, 400); } }
  if (!input || typeof input !== "object" || Array.isArray(input)) return jsonResponse({ ok: false, error: "invalid_request" }, 400);

  const mode = input.mode || "shape";
  const variant = input.variant || "with_ua";
  if (!["shape","control","real","mail_test","owner_notification_test"].includes(mode) || !["with_ua","baseline"].includes(variant) || (mode === "control" && variant !== "with_ua")) {
    return jsonResponse({ ok: false, error: "invalid_mode" }, 400);
  }
  const clientId = trimmed(env.ZOHO_CLIENT_ID), clientSecret = trimmed(env.ZOHO_CLIENT_SECRET), refreshToken = trimmed(env.ZOHO_REFRESH_TOKEN);
  const secrets = [clientId, clientSecret, refreshToken];
  const cfg = {
    accountsBaseUrl: baseShape(env.ZOHO_ACCOUNTS_BASE_URL, "https://accounts.zoho.com"),
    mailApiBaseUrl: baseShape(env.ZOHO_MAIL_API_BASE_URL, "https://mail.zoho.com")
  };
  const report = {
    ok: true, mode, variant: mode === "shape" ? null : variant, generatedAt: new Date().toISOString(), config: cfg,
    secrets: {
      clientId: shape(env.ZOHO_CLIENT_ID), clientSecret: shape(env.ZOHO_CLIENT_SECRET),
      refreshToken: shape(env.ZOHO_REFRESH_TOKEN), allPresent: secrets.every(Boolean),
      allDistinct: new Set(secrets).size === 3
    }
  };
  if (mode === "shape") return jsonResponse(report);

  if (mode === "owner_notification_test") {
    if (input.confirm !== "SEND_ONE_OWNER_NOTIFICATION_TEST") {
      return jsonResponse({ ok: false, error: "confirmation_required" }, 400);
    }
    if (!secrets.every(Boolean)) {
      return jsonResponse({ ...report, ok: false, error: "credentials_missing" }, 422);
    }
    const now = Math.floor(Date.now() / 1000);
    let allowed = false;
    try { allowed = await ownerNotificationTestBudget(env, now); }
    catch { return jsonResponse({ ...report, ok: false, error: "diagnostic_budget_unavailable" }, 503); }
    if (!allowed) {
      return jsonResponse({ ...report, ok: false, error: "one_owner_notification_test_per_ten_minutes_limit" }, 429);
    }
    try {
      const messageId = await sendPaymentOrderNotificationEmail(env, {
        reference: "SL-OWNER-NOTIFICATION-TEST",
        customer_name: "StitchLab AI — owner notification test",
        customer_email: "not-a-customer@example.invalid",
        customer_whatsapp: "Not applicable — diagnostic only",
        plan_label: "Test notification only — no plan purchase",
        plan_key: "diagnostic_test",
        payment_method: "diagnostic_test",
        transaction_ref: "No payment — diagnostic only",
        created_at: now
      });
      report.ownerNotificationTest = {
        ok: true,
        stage: "message_accepted",
        emailAcceptedByZoho: true,
        recipient: PAYMENT_ADMIN_NOTIFICATION_EMAIL,
        messageId,
        testOnly: true
      };
      return jsonResponse(report);
    } catch (error) {
      report.ok = false;
      report.ownerNotificationTest = {
        ok: false,
        stage: "message_send",
        error: safe(error && error.message, secrets, 160),
        recipient: PAYMENT_ADMIN_NOTIFICATION_EMAIL,
        testOnly: true
      };
      return jsonResponse(report, 502);
    }
  }

  let accountsBase;
  try { accountsBase = new URL(trimmed(env.ZOHO_ACCOUNTS_BASE_URL)); }
  catch { return jsonResponse({ ...report, ok: false, error: "accounts_base_url_invalid" }, 422); }
  if (accountsBase.protocol !== "https:" || accountsBase.username || accountsBase.password || accountsBase.search || accountsBase.hash) {
    return jsonResponse({ ...report, ok: false, error: "accounts_base_url_invalid" }, 422);
  }
  if (mode === "real") {
    if (input.confirm !== "SEND_ONE_REFRESH") return jsonResponse({ ok: false, error: "confirmation_required" }, 400);
    if (!secrets.every(Boolean)) return jsonResponse({ ...report, ok: false, error: "credentials_missing" }, 422);
    const now = Math.floor(Date.now() / 1000);
    if (variant === "baseline" && !await recentUaSuccess(env, now)) {
      return jsonResponse({ ...report, ok: false, error: "baseline_requires_recent_user_agent_success" }, 409);
    }
    let allowed = false;
    try { allowed = await budget(env, now); }
    catch { return jsonResponse({ ...report, ok: false, error: "diagnostic_budget_unavailable" }, 503); }
    if (!allowed) return jsonResponse({ ...report, ok: false, error: "three_refreshes_per_ten_minutes_limit" }, 429);
  }

  if (mode === "mail_test") {
    if (input.confirm !== "SEND_ONE_SELF_TEST") return jsonResponse({ ok: false, error: "confirmation_required" }, 400);
    if (!secrets.every(Boolean)) return jsonResponse({ ...report, ok: false, error: "credentials_missing" }, 422);
    const now = Math.floor(Date.now() / 1000);
    let allowed = false;
    try { allowed = await selfTestBudget(env, now); }
    catch { return jsonResponse({ ...report, ok: false, error: "diagnostic_budget_unavailable" }, 503); }
    if (!allowed) return jsonResponse({ ...report, ok: false, error: "one_self_test_per_ten_minutes_limit" }, 429);
    try {
      report.mailTest = await runZohoMailSelfTest(env, secrets);
      report.ok = report.mailTest.ok;
      return jsonResponse(report, report.mailTest.ok ? 200 : 502);
    } catch (error) {
      report.ok = false;
      report.mailTest = { ok: false, stage: "unexpected", error: safe(error && error.message, secrets, 160) };
      return jsonResponse(report, 502);
    }
  }

  const credentials = mode === "control" ? FAKE : {
    client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken
  };
  try {
    const built = makeZohoRefreshRequest(accountsBase.toString(), credentials, variant === "with_ua");
    const response = await fetch(built.endpoint, built.options);
    const summary = await responseSummary(response, secrets);
    const headers = safeResponseHeaders(response, secrets);
    const gotToken = Boolean(response.ok && summary.accessTokenReceived);
    report.request = {
      method: "POST", host: new URL(built.endpoint).host, path: new URL(built.endpoint).pathname,
      userAgentSent: variant === "with_ua", contentType: built.options.headers["Content-Type"],
      parameterNames: ["refresh_token","client_id","client_secret","grant_type"],
      credentialSource: mode === "control" ? "fake_control_values" : "configured_secrets"
    };
    report.response = {
      status: response.status, statusText: safe(response.statusText, secrets, 40),
      contentType: response.headers.get("content-type"), redirected: Boolean(response.redirected),
      finalUrl: response.url ? (() => { try { const u = new URL(response.url); return u.origin + u.pathname; } catch { return null; } })() : null,
      headers: headers.values, responseHeaderNames: headers.names, ...summary
    };
    report.outcome = {
      classification: gotToken ? "token_issued" : summary.bodyKind === "json" ? "json_oauth_error" :
        summary.bodyKind === "html" ? "html_error_page" : summary.bodyKind,
      accessTokenReceived: gotToken, tokensMintedByThisCall: gotToken ? 1 : 0
    };
    if (mode === "real" && variant === "with_ua" && gotToken) {
      try {
        await env.PRO_ACCESS_DB.prepare(
          "INSERT INTO payment_order_events (id, order_id, event_type, created_at) VALUES (?, ?, ?, ?)"
        ).bind(crypto.randomUUID(), SENTINEL, SUCCESS_EVENT, Math.floor(Date.now() / 1000)).run();
        report.baselineComparisonAllowed = true;
      } catch { report.baselineComparisonAllowed = false; }
    }
    return jsonResponse(report);
  } catch (error) {
    report.outcome = {
      classification: "network_error", accessTokenReceived: false, tokensMintedByThisCall: 0,
      errorName: safe(error && error.name, secrets, 40),
      errorMessage: safe(error && error.message, secrets, 160)
    };
    return jsonResponse(report);
  }
}
