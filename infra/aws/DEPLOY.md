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

## Without CloudShell: launch from the EC2 console

1. **EC2 → Launch instance.** Name `roadsetu-baloon`; image **Ubuntu Server 24.04 LTS**; type **t3.medium**; key pair: *Proceed without a key pair*.
2. **Network settings:** tick **Allow HTTPS traffic** and **Allow HTTP traffic** from the internet; untick SSH.
3. **Storage:** 25 GiB gp3.
4. **Advanced details → User data:** paste [`user-data.yaml`](user-data.yaml).
5. **Launch.** Copy the instance's **Public IPv4 address**, e.g. `13.233.10.5`. About 10 minutes later the site is at `https://13-233-10-5.sslip.io`.

The public IP changes if the server is stopped and started; attach an Elastic IP to keep it fixed.
