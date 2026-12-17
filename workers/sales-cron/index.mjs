const endpoint = 'https://api.github.com/repos/ansonscleung/hos2025/actions/workflows/daily-update.yml/dispatches';

export default {
  async scheduled(event, env) {
    if (!env.GH_DISPATCH_TOKEN) throw new Error('Missing GH_DISPATCH_TOKEN');
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'hos2025-sales-cron',
      },
      body: JSON.stringify({ ref: 'main', inputs: { skip_unchanged: true } }),
      signal: AbortSignal.timeout(20000),
    });
    console.log({
      scheduledAt: new Date(event.scheduledTime).toISOString(),
      status: response.status,
      requestId: response.headers.get('x-github-request-id'),
    });
    if (!response.ok) throw new Error(`GitHub dispatch failed (HTTP ${response.status})`);
  },
};
