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

async function readJson(response, provider) {
  let result = {};
  try { result = await response.json(); } catch {}
  if (!response.ok) {
    const description = result.error_description || result.message || result.error;
    throw new Error(provider + " returned HTTP " + response.status + (description ? ": " + String(description).slice(0, 180) : "."));
  }
  return result;
}

async function createZohoAccessToken(env) {
  const accountsBase = httpsBaseUrl(
    requiredSetting(env, "ZOHO_ACCOUNTS_BASE_URL"),
    "ZOHO_ACCOUNTS_BASE_URL"
  );
  const clientId = requiredSetting(env, "ZOHO_CLIENT_ID");
  const clientSecret = requiredSetting(env, "ZOHO_CLIENT_SECRET");
  const refreshToken = requiredSetting(env, "ZOHO_REFRESH_TOKEN");

  const tokenUrl = new URL(accountsBase + "/oauth/v2/token");
  tokenUrl.searchParams.set("refresh_token", refreshToken);
  tokenUrl.searchParams.set("client_id", clientId);
  tokenUrl.searchParams.set("client_secret", clientSecret);
  tokenUrl.searchParams.set("grant_type", "refresh_token");

  const response = await fetch(tokenUrl.toString(), {
    method: "POST",
    headers: { Accept: "application/json" }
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
  const mailBase = httpsBaseUrl(
    requiredSetting(env, "ZOHO_MAIL_API_BASE_URL"),
    "ZOHO_MAIL_API_BASE_URL"
  );
  const fromAddress = requiredSetting(env, "PAYMENT_FROM_EMAIL");
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(fromAddress)) {
    throw new Error("PAYMENT_FROM_EMAIL must be the exact Zoho mailbox email address.");
  }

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

  // Zoho Mail does not provide a provider-side Idempotency-Key. A retry reuses the
  // same issued code; it can repeat the email after a network timeout, but cannot
  // create another Pro entitlement.
  void idempotencyKey;

  const accessToken = await createZohoAccessToken(env);
  const accountId = await findZohoAccountId(mailBase, accessToken, fromAddress);
  const response = await fetch(mailBase + "/api/accounts/" + encodeURIComponent(accountId) + "/messages", {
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
