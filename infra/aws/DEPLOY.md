# Deploying RoadSetu on AWS

One EC2 server in Mumbai (`ap-south-1`) runs everything: the Node signal server, a small language model (Qwen 2.5 1.5B through Ollama) and Caddy for free HTTPS. It uses the same `cloud-init.yaml` as the Azure deploy.

In **AWS CloudShell**:

```bash
git clone https://github.com/meenakshisatpathy20-del/baloon-road-setu && cd baloon-road-setu && bash infra/aws/deploy.sh
```

It prints the site address, `https://<ip-with-dashes>.sslip.io`, and the staff code. The site is ready about 10 minutes later. [sslip.io](https://sslip.io) is a free DNS service that maps the name to the server's fixed (Elastic) IP, so Caddy can get a Let's Encrypt certificate without buying a domain.

| Setting | Default | Change with |
|---|---|---|
| Region | Mumbai | `AWS_REGION=ap-south-2 bash infra/aws/deploy.sh` |
| Server | `t3.medium` (2 vCPU, 4 GB), about US$35–40 a month with disk and IP | `INSTANCE_TYPE=t3.small` (no model: rules write the text) |

Only ports 80 and 443 are open; there is no SSH. Watch the start-up with the `Progress` command the script prints. The script also prints the tear-down command (terminate the server, then release the IP).
