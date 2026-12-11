# Pro subscription and Architect + Audit lifecycle

## Product rules

- Pro Studio Pass is a renewable 30-day subscription. It is activated only when a customer redeems a one-time code issued after manual payment verification.
- A Pro renewal code activated before the current subscription expires adds 30 days to the remaining paid balance. A code activated after expiry starts a new 30-day term.
- Architect + Audit is a separate $249 / PKR 69,000 one-project service. It never creates a Pro access code and has no subscription expiry.
- An active Architect + Audit service session unlocks the first four milestone specifications and project ZIP/PDF exports for that one project, alongside the human-delivered architect review, backend/n8n and API contract work, application security/bug audit, and one-to-one handoff.
- Pro Studio Pass remains a separate renewable 30-day self-service subscription with unlimited milestones and uploads. If both entitlements are active, Pro's unlimited scope takes precedence.
- Free Builder exposes only milestone 1. Architect + Audit exposes up to four. Pro exposes all detected milestones.
- The customer Workplan Studio page shows separate Pro and Architect + Audit plan cards. Pro cards show activation and expiry dates; the project card shows project activation and coordination status and is not evidence that professional deliverables have been completed.
- Dates in emails and customer/admin screens are displayed in Pakistan Standard Time (Asia/Karachi). Database timestamps remain Unix seconds (UTC-based).

## Production D1 migration (apply before deploying this feature)

From the repository root, run:

```powershell
npx wrangler@latest d1 execute stitchlabai-pro-access --remote --file=migrations/0003_pro_subscription_lifecycle.sql
```

This is additive: it adds activation/expiry notification state and one-time Architect + Audit portal-token fields. It does not modify existing orders, access codes, prices paid, or existing entitlements.

Verify the migration after execution:

```powershell
npx wrangler@latest d1 execute stitchlabai-pro-access --remote --command="PRAGMA table_info(payment_orders);"
npx wrangler@latest d1 execute stitchlabai-pro-access --remote --command="PRAGMA table_info(pro_access_codes);"
```

Confirm that the new `activation_email_*`, `service_*`, `expiry_reminder_*`, and `expiry_email_*` columns are present before deploying the new Pages version.
## Scheduled expiry notifications

The Pages Function `/api/internal/pro-expiry-notifications` accepts only a bearer secret and processes:
- One reminder approximately three days before expiry.
- One expiration email after the latest Pro entitlement for that customer expires.
- Failed deliveries are eligible for later retry; sent timestamps prevent duplicate successful notifications.

Deploy the separate hourly Cron Worker after the Pages secret is configured.

1. Generate one strong secret locally:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

2. Set that value as a **Production Secret** named `PRO_EXPIRY_CRON_SECRET` in Cloudflare Pages for `stitchlabai`.
3. Set the same value as the Cron Worker secret:

```powershell
npx wrangler@latest secret put PRO_EXPIRY_CRON_SECRET --config wrangler.pro-expiry-cron.jsonc
```

4. Deploy the Worker:

```powershell
npx wrangler@latest deploy --config wrangler.pro-expiry-cron.jsonc
```

The Worker runs at `0 * * * *` (hourly, UTC) and calls the authenticated Pages endpoint. The Worker does not need a D1 binding; the Pages Function uses the existing `PRO_ACCESS_DB` binding.

After adding the Pages Production secret, redeploy the Pages project so the Production Functions receive it. Confirm the Worker has the hourly Cron Trigger under Workers & Pages → `stitchlabai-pro-expiry-cron` → Settings → Triggers.

## $249 Payoneer link

The previous fixed Payoneer link was labelled $299. It is intentionally no longer presented as a payment link for the $249 service; the international CTA now opens WhatsApp with a request for the correct $249 Payoneer link. Replace that WhatsApp destination only after a new fixed $249 link is created in Payoneer. Do not reuse the old $299 link.

## Operational checks

- In Payments Admin, a Pro order shows code delivery, activation date, expiry date, activation email, reminder email and expiration email status. Failed activation email can be resent.
- An approved Architect + Audit order shows its service activation date and secure project-link email state. Admin can issue a fresh project link.
- The customer's Pro access check is server-authoritative. The UI refreshes plan status when the page opens, when it returns to the foreground, and every 60 seconds. Expired subscriptions cannot pass the Pro session check.
- A secure Architect + Audit email link is one-time and expires after 14 days. After it is opened, the project card remains available in that browser for up to one year.

## Architect + Audit delivery process

Follow docs/ARCHITECT-AUDIT-DELIVERY-PLAYBOOK.md for intake, human review, backend/API setup, security verification, retest and handoff. Use docs/ARCHITECT-AUDIT-CLIENT-REPORT-TEMPLATE.md for each customer report. Do not mark a service complete merely because the project activation link was opened.

The first four milestone specifications are generated from the approved source workplan and included in the customer ZIP/PDF exports. Additional milestones remain locked for Architect + Audit; a customer needing unlimited self-service milestones can separately purchase Pro Studio Pass.
