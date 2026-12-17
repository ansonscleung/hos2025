# HOS sales scheduler

Merge the workflow input into main before enabling the cron triggers. Otherwise GitHub rejects the unknown input. The Worker dispatches daily every 15 minutes from 08:45 through 23:30 Hong Kong time. It exposes no HTTP route. GitHub still runs the Python sync and publishes Pages.

From this directory, sign in to the intended Cloudflare account and provision a dedicated secret. Use a fine-grained GitHub token restricted to ansonscleung/hos2025 with Actions read and write permission. Enter it only at the secret prompt. Set a reminder to renew it before expiry.

```sh
npx wrangler@4.175.0 login
npx wrangler@4.175.0 whoami
npx wrangler@4.175.0 secret put GH_DISPATCH_TOKEN
npx wrangler@4.175.0 deploy
```

Allow up to 15 minutes for trigger changes to propagate. Check Worker logs for a 2xx response, then verify the corresponding workflow_dispatch run on main completed. A successful dispatch only confirms acceptance. An unchanged snapshot should skip deployment when Pages is current.

The existing GitHub schedule remains enabled during rollout. Both schedules may fetch the same data. After confirming reliable operation, reduce the GitHub schedule to a backup. To pause the Worker, set crons = [] and redeploy.
