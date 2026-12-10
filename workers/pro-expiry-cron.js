export default {
  async scheduled(_controller, env) {
    const target = String(env.APP_URL || "https://stitchlabai.space").replace(/\\/+$/, "");
    const secret = String(env.PRO_EXPIRY_CRON_SECRET || "");
    if (!secret) throw new Error("PRO_EXPIRY_CRON_SECRET is not configured.");

    const response = await fetch(target + "/api/internal/pro-expiry-notifications", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + secret,
        Accept: "application/json"
      }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.ok !== true) {
      throw new Error("Subscription expiry job failed with HTTP " + response.status + ".");
    }
    return result;
  }
};
