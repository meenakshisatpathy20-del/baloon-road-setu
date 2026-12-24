# Deploying RoadSetu on Azure

One Linux VM runs everything: the Node signal server, the language model (Qwen 2.5 3B through Ollama, on the same machine) and Caddy, which gets a free HTTPS certificate. Phones only allow GPS, the camera and the microphone on HTTPS, so HTTPS is not optional.

```bash
az login
./infra/azure/deploy.sh roadsetu-baloon
```

About 10 minutes later the site is at `https://roadsetu-baloon.indiasouthcentral.cloudapp.azure.com`. The script prints the staff code for the control room.

| Setting | Default | Change with |
|---|---|---|
| Region | Central India (Pune) | `LOCATION=southindia ./deploy.sh …` |

**Azure for Students limits regions.** Its policy allows only a few; check with `az policy assignment list --query "[].parameters.listOfAllowedLocations.value" -o json`. Our live site runs in `LOCATION=indiasouthcentral`. If `az vm create` fails with "The content for this response was already consumed", that is an Azure CLI bug hiding a region or size refusal.
| VM size | Standard_B4ms (4 vCPU, 16 GB) | `VM_SIZE=Standard_B2s` for the server without the model (set `LLM=off` in the service) |
| Language model | Ollama `qwen2.5:3b` on the VM | `LLM_URL`, `LLM_MODEL`, `LLM_KEY` in `/etc/systemd/system/roadsetu.service` for Azure OpenAI or any OpenAI-compatible endpoint |
| Texts to roadside posts | off | `SMS_OUTBOUND_URL` (and optional `SMS_OUTBOUND_KEY`): each fog question is POSTed as `{to, text}` to your SMS gateway |
| Public alerts out | off | `ALERT_WEBHOOK_URL`: each approved alert is POSTed as CAP 1.2 XML (a state control room, an alert gateway) |

The model is capped so it cannot starve the signal server: one request at a time, one model loaded, at most 6 GB, lower CPU priority (a systemd drop-in in `cloud-init.yaml`). Drivers wait at most 4 s for it; the control room 15 s.

Without the model every feature still works: the rules write the text and answer the agent's questions.

**Cost.** A B4ms VM with disk and IP is roughly US$130 a month pay-as-you-go in Central India (≈ ₹111 per km per month over both pilot roads, plus ≈ ₹10 for the Azure OpenAI agent calls), a B2s without the model about a quarter of that; check the Azure pricing calculator for today's price. Azure for Students gives US$100 of credit with no card.

**Tear down:** `az group delete -n baloon-rg --yes --no-wait` deletes the VM, disk and IP.

**Update to the latest commit:**

```bash
ssh azureuser@<domain> 'cd /opt/roadsetu && sudo -u roadsetu git pull && sudo -u roadsetu npm ci && sudo -u roadsetu npm run build -w @roadsetu/brain && sudo -u roadsetu npm run build -w @roadsetu/web && sudo systemctl restart roadsetu'
```
