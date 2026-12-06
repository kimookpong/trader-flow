#!/usr/bin/env bash
# One-time setup (and redeploy) of Trader Flow's data jobs on Supabase.
# Needs: `npx supabase login` with the account that owns the project, and TRADER_FLOW_SECRET in .env
# (the same value as the Cloudflare Worker secret: npx wrangler secret put TRADER_FLOW_SECRET).
set -euo pipefail
cd "$(dirname "$0")/.."
REF="${SUPABASE_PROJECT_REF:-ixdgepmryndqmwmvpoap}"
SECRET="$(grep '^TRADER_FLOW_SECRET=' .env | cut -d= -f2-)"
[ -n "$SECRET" ] || { echo "TRADER_FLOW_SECRET is missing from .env"; exit 1; }

echo "→ tables and the hourly schedule"
npx supabase db push --remote="$REF" --yes

echo "→ function secret"
trap "rm -f supabase/.temp-secrets.env" EXIT
printf 'TRADER_FLOW_SECRET=%s\n' "$SECRET" > supabase/.temp-secrets.env
npx supabase secrets set --env-file supabase/.temp-secrets.env --project-ref "$REF" --yes
rm -f supabase/.temp-secrets.env

echo "→ edge functions (jobs, and the public API + MCP)"
npm run build:api
npx supabase functions deploy trader-flow --no-verify-jwt --use-api --project-ref "$REF" --yes
npx supabase functions deploy trader-flow-api --no-verify-jwt --use-api --project-ref "$REF" --yes

echo "→ vault values used by the cron job"
npx supabase db query --remote="$REF" --yes "
  delete from vault.secrets where name in ('trader_flow_url', 'trader_flow_secret');
  select vault.create_secret('https://$REF.supabase.co', 'trader_flow_url');
  select vault.create_secret('$SECRET', 'trader_flow_secret');
" >/dev/null

echo "→ first round"
curl -sS -X POST "https://$REF.supabase.co/functions/v1/trader-flow?wait" \
  -H 'content-type: application/json' -H "x-trader-flow-secret: $SECRET" -d '{"job":"tick"}'
echo
echo "Done. The board fills in within a minute: https://traderflow.thasala.dev"
