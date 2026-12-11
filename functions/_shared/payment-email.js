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
    const diagnostic = description
      ? String(description)
      : "Zoho returned no structured error details (content-type: " + contentType + ").";
    throw new Error(provider + " returned HTTP " + response.status + ": " + diagnostic.slice(0, 180));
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

function formatPkrDate(timestamp) {
  return new Intl.DateTimeFormat("en-PK", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Karachi"
  }).format(new Date(Number(timestamp) * 1000)) + " PKT";
}

async function sendZohoHtmlEmail(env, toAddress, subject, html) {
  const fromAddress = requiredSetting(env, "PAYMENT_FROM_EMAIL");
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(String(toAddress || ""))) {
    throw new Error("The notification recipient email address is invalid.");
  }
  const endpoints = await resolveZohoEndpoints(env, fromAddress);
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
      toAddress,
      subject,
      content: html,
      mailFormat: "html"
    })
  });
  const result = await readJson(response, "Zoho Mail");
  if (result.status && Number(result.status.code) !== 200) {
    throw new Error("Zoho Mail rejected the message: " + String(result.status.description || "message rejected").slice(0, 180));
  }
  const messageId = result.data && (result.data.messageId || result.data.mailId);
  if (!messageId) throw new Error("Zoho Mail did not return a message ID.");
  return String(messageId);
}

function lifecycleEmailShell(title, body) {
  return [
    '<div style="margin:0;background:#f4f7fb;padding:32px 14px;font-family:Arial,Helvetica,sans-serif;color:#101b2d">',
    '<div style="max-width:580px;margin:0 auto;background:#fff;border:1px solid #e1e8f0;border-radius:16px;overflow:hidden">',
    '<div style="padding:24px 28px;background:#101b2d;color:#fff"><div style="font-size:12px;letter-spacing:2px;font-weight:700;color:#7ddce4">STITCHLAB AI</div>',
    '<h1 style="margin:12px 0 0;font-size:23px;line-height:1.3">' + escapeHtml(title) + '</h1></div>',
    '<div style="padding:28px">' + body + '</div></div>',
    '<p style="max-width:580px;margin:14px auto;color:#8793a4;font-size:11px;text-align:center">StitchLab AI · Workplan Studio</p></div>'
  ].join("");
}

function datePanel(label, value) {
  return '<div style="margin:12px 0;padding:13px 15px;background:#f4f7fb;border-radius:10px">' +
    '<div style="font-size:11px;color:#63748a;text-transform:uppercase;letter-spacing:1px;font-weight:700">' + escapeHtml(label) + '</div>' +
    '<div style="margin-top:5px;font-size:15px;font-weight:700;color:#172943">' + escapeHtml(value) + '</div></div>';
}

export const PAYMENT_ADMIN_NOTIFICATION_EMAIL = "arslankhanwazir@gmail.com";
const PAYMENT_ADMIN_DASHBOARD_URL = "https://stitchlabai.space/payments-admin";

export async function sendPaymentOrderNotificationEmail(env, order) {
  const paymentMethodLabels = {
    jazzcash_upaisa: "Pakistan · JazzCash / U-Paisa",
    payoneer: "International · Payoneer"
  };
  const reference = String(order.reference || "");
  const createdAt = Number(order.created_at) || Math.floor(Date.now() / 1000);
  const body = [
    '<p style="line-height:1.65">A new plan request has been recorded in the StitchLab AI payment queue. It is waiting for manual payment verification.</p>',
    datePanel("Order reference", reference),
    datePanel("Requested plan", order.plan_label || order.plan_key || "Not provided"),
    datePanel("Customer name", order.customer_name || "Not provided"),
    datePanel("Customer email", order.customer_email || "Not provided"),
    datePanel("WhatsApp", order.customer_whatsapp || "Not provided"),
    datePanel("Payment method", paymentMethodLabels[order.payment_method] || order.payment_method || "Not provided"),
    datePanel("Transaction reference", order.transaction_ref || "Not provided"),
    datePanel("Request received", formatPkrDate(createdAt)),
    '<div style="margin:18px 0;padding:14px 16px;border-radius:10px;background:#edf3ff;color:#244f9a;font-size:13px"><strong>Status: Pending verification.</strong> No plan access has been issued by this request.</div>',
    '<p style="margin:22px 0"><a href="' + PAYMENT_ADMIN_DASHBOARD_URL + '" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#2f6fe0;color:#fff;text-decoration:none;font-weight:700">Open Payments Admin</a></p>',
    '<p style="font-size:12px;line-height:1.6;color:#63748a">Verify the payment in your account before approving the request. This notification does not mean payment has been confirmed.</p>'
  ].join("");
  const subject = "New plan request [" + reference + "] — " + String(order.plan_label || order.plan_key || "StitchLab AI");
  return sendZohoHtmlEmail(
    env,
    PAYMENT_ADMIN_NOTIFICATION_EMAIL,
    subject,
    lifecycleEmailShell("New plan request received", body)
  );
}

const renewalLink = "https://stitchlabai.space/workplan-studio#pricing";

export async function sendProActivationEmail(env, details) {
  const body = [
    '<p style="line-height:1.65">Hi ' + escapeHtml(details.customer_name) + ',</p>',
    '<p style="line-height:1.65">Your <strong>Pro Studio Pass</strong> has been activated successfully. Your 30-day Pro access is now available in Workplan Studio on this browser.</p>',
    datePanel("Activated", formatPkrDate(details.activated_at)),
    datePanel("Expires", formatPkrDate(details.expires_at)),
    '<p style="line-height:1.65;color:#425168">Renew before expiry to keep uninterrupted access. When you activate a renewal code before your current plan expires, the remaining time is preserved and 30 more days are added.</p>',
    '<p style="margin-top:22px"><a href="' + renewalLink + '" style="display:inline-block;background:#315eea;color:#fff;text-decoration:none;padding:12px 18px;border-radius:9px;font-weight:700">Manage or renew Pro</a></p>',
    '<p style="margin-top:24px;font-size:12px;color:#64748b">Need help? Reply to this email or contact StitchLab AI support on WhatsApp: 03358074323.</p>'
  ].join("");
  return sendZohoHtmlEmail(env, details.customer_email, "Your StitchLab AI Pro Studio Pass is active", lifecycleEmailShell("Your Pro plan is active", body));
}

export async function sendProExpiryReminderEmail(env, details) {
  const body = [
    '<p style="line-height:1.65">Hi ' + escapeHtml(details.customer_name) + ',</p>',
    '<p style="line-height:1.65">Your Pro Studio Pass is due to expire in approximately three days. Renew now to keep your full Workplan Studio access uninterrupted.</p>',
    datePanel("Current plan expires", formatPkrDate(details.expires_at)),
    '<p style="margin-top:22px"><a href="' + renewalLink + '" style="display:inline-block;background:#315eea;color:#fff;text-decoration:none;padding:12px 18px;border-radius:9px;font-weight:700">Renew Pro Studio Pass</a></p>',
    '<p style="font-size:12px;color:#64748b">If you have already activated a renewal, you can ignore this reminder.</p>'
  ].join("");
  return sendZohoHtmlEmail(env, details.customer_email, "Reminder: your StitchLab AI Pro plan expires soon", lifecycleEmailShell("Your Pro plan expires soon", body));
}

export async function sendProExpiredEmail(env, details) {
  const body = [
    '<p style="line-height:1.65">Hi ' + escapeHtml(details.customer_name) + ',</p>',
    '<p style="line-height:1.65">Your 30-day Pro Studio Pass has expired. Pro-only exports and full milestone access are now locked. Your existing work remains in this browser.</p>',
    datePanel("Plan expired", formatPkrDate(details.expires_at)),
    '<p style="line-height:1.65">You can restore Pro access by purchasing and activating a new Pro Studio Pass. If you already renewed, sign in to Workplan Studio and activate your new code.</p>',
    '<p style="margin-top:22px"><a href="' + renewalLink + '" style="display:inline-block;background:#315eea;color:#fff;text-decoration:none;padding:12px 18px;border-radius:9px;font-weight:700">Renew Pro Studio Pass</a></p>',
    '<p style="font-size:12px;color:#64748b">Your plan has not been auto-charged. Renewal requires a new payment and manual payment verification.</p>'
  ].join("");
  return sendZohoHtmlEmail(env, details.customer_email, "Your StitchLab AI Pro Studio Pass has expired", lifecycleEmailShell("Your Pro plan has expired", body));
}

export async function sendAuditActivationEmail(env, order, accessToken) {
  const link = "https://stitchlabai.space/workplan-studio#service-access=" + encodeURIComponent(accessToken);
  const body = [
    '<p style="line-height:1.65">Hi ' + escapeHtml(order.customer_name) + ',</p>',
    '<p style="line-height:1.65">Your <strong>Architect + Audit ($249)</strong> project has been activated after payment verification. This is a project service, not a Pro Studio subscription, and it does not issue a Pro access code.</p>',
    datePanel("Project activated", formatPkrDate(order.reviewed_at)),
    '<p style="line-height:1.65">Your $249 project includes four milestone specifications in Workplan Studio, a senior architect review, custom n8n/backend and API contract work, an application security and bug audit, and a one-to-one technical handoff. This is professional project delivery, not an automatic AI-generated security certification.</p>',
    '<p style="line-height:1.65">Use the secure button below to open your project card. The first four milestone specifications and their project ZIP/PDF exports will be available there. We will agree the repository access or a controlled source-code handoff at kickoff.</p>',
    '<p style="margin-top:22px"><a href="' + link + '" style="display:inline-block;background:#315eea;color:#fff;text-decoration:none;padding:12px 18px;border-radius:9px;font-weight:700">View your active project</a></p>',
    '<p style="font-size:12px;color:#64748b">Do not send passwords, API keys, private keys, production credentials or real customer data by email. Provide a sanitized copy or arrange read-only repository access with StitchLab AI.</p>',
    '<p style="font-size:12px;color:#64748b">This secure activation link can be used once and expires in 14 days. After opening it, the project card remains available in this browser.</p>',
    '<p style="font-size:12px;color:#64748b">Need help? Reply to this email or contact StitchLab AI support on WhatsApp: 03358074323.</p>'
  ].join("");
  return sendZohoHtmlEmail(env, order.customer_email, "Your StitchLab AI Architect + Audit project is active", lifecycleEmailShell("Your Architect + Audit is active", body));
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
