#!/usr/bin/env bash
# Deploy openai-memory-agent to Azure App Service (F1 free tier).
# Prereq: `az login` (device code) against the Azure for Students subscription.
# The OpenAI API key is NOT set here — the user adds OPENAI_API_KEY in the
# portal afterwards (see deploy/azure.md).
set -euo pipefail

RG="${RG:-rg-memagent-sg}"
# eastasia, not southeastasia: the subscription policy sys.regionrestriction
# allows only japaneast, eastasia, koreacentral, uaenorth, malaysiawest.
LOCATION="${LOCATION:-eastasia}"
PLAN="${PLAN:-memagent-plan}"
APP="${APP:-openai-memory-agent}"
SUBSCRIPTION="${SUBSCRIPTION:-}"  # leave empty to use the login default

cd "$(dirname "$0")/.."

if [ -n "$SUBSCRIPTION" ]; then
  az account set --subscription "$SUBSCRIPTION"
fi
az account show --query '{subscription:name, id:id}' -o table

az group create --name "$RG" --location "$LOCATION" -o none
az appservice plan create --name "$PLAN" --resource-group "$RG" \
  --sku F1 --is-linux -o none
az webapp create --name "$APP" --resource-group "$RG" --plan "$PLAN" \
  --runtime "PYTHON:3.12" -o none

az webapp config appsettings set --name "$APP" --resource-group "$RG" --settings \
  OPENAI_CHAT_MODEL=gpt-4o-mini \
  OPENAI_EMBED_MODEL=text-embedding-3-small \
  MEMORY_PERSIST_PATH=/home/memory.json \
  MEMORY_SEED_DEMO=1 \
  WEBSITES_PORT=8000 \
  SCM_DO_BUILD_DURING_DEPLOYMENT=true -o none

az webapp config set --name "$APP" --resource-group "$RG" \
  --startup-file "bash deploy/startup.sh" -o none

rm -f /tmp/oma-deploy.zip
git archive --format=zip -o /tmp/oma-deploy.zip HEAD
az webapp deploy --name "$APP" --resource-group "$RG" \
  --src-path /tmp/oma-deploy.zip --type zip --async false

echo "Deployed. URL: https://$APP.azurewebsites.net"
echo "Check: curl -s https://$APP.azurewebsites.net/health"
