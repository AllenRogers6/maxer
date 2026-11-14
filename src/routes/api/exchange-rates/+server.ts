import { json } from '@sveltejs/kit';
import { getCurrencyRateStatus, refreshExchangeRates } from '#lib/server/exchange-rates.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ status: getCurrencyRateStatus() });
};

export const POST: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const status = await refreshExchangeRates(true);
    return json({ ok: true, status });
  } catch (error) {
    return json({
      error: error instanceof Error ? error.message : 'Exchange rates could not be refreshed.',
      status: getCurrencyRateStatus()
    }, { status: 502 });
  }
};
