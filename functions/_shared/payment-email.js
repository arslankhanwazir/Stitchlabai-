function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[character]);
}

export async function sendProAccessEmail(env, order, code, idempotencyKey) {
  if (!env.RESEND_API_KEY || !env.PAYMENT_FROM_EMAIL) {
    throw new Error("Email delivery is not configured. Add RESEND_API_KEY and PAYMENT_FROM_EMAIL.");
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

  const text = [
    "Hi " + order.customer_name + ",",
    "",
    "Your StitchLab AI Workplan Studio Pro Studio Pass payment has been approved.",
    "Your one-time access code: " + code,
    "",
    "Activate it at https://stitchlabai.space/workplan-studio using Enter Access Code.",
    "The code must be redeemed within 90 days. Activation grants 30 days of Pro access.",
    "",
    "Support WhatsApp: 03358074323",
    "StitchLab AI"
  ].join("\n");

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey
    },
    body: JSON.stringify({
      from: env.PAYMENT_FROM_EMAIL,
      to: [order.customer_email],
      reply_to: ["arslan@stitchlabai.space"],
      subject: "Your StitchLab AI Pro Studio Pass access code",
      html,
      text
    })
  });

  let result = {};
  try { result = await response.json(); } catch {}
  if (!response.ok || !result.id) {
    const message = result.message || result.error || ("Email provider returned HTTP " + response.status);
    throw new Error(String(message).slice(0, 300));
  }
  return result.id;
}
