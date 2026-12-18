# Fixed-IP gateway (Selcom relay, later Azania IPsec)

Selcom accepts API calls only from a whitelisted IP. Vercel has no fixed IP, so a small VM with a static IP relays the calls. The Next.js app sends signed Selcom requests to the VM with a shared key; the VM forwards them to Selcom. The same VM will later hold the Azania IPsec tunnel.

## 1. Create the VM
- Ubuntu 24.04 LTS, 1 vCPU / 1 GB RAM, 10+ GB disk. Pick a region close to Tanzania (Johannesburg, Nairobi or Europe all work).
- Attach a **static / reserved public IPv4** (it must survive stop/start; this is the IP Selcom whitelists).
- Firewall at the provider: allow TCP **22** and **443** only (80 is opened on the VM for certificate issuance; also allow it at the provider, or use the TLS-ALPN challenge on 443).
- Add your SSH **public key** at creation. The script refuses to run without one.

### Free option: Oracle Cloud Always Free
- Home region **South Africa Central (Johannesburg)**; image **Canonical Ubuntu 24.04**; shape **VM.Standard.E2.1.Micro** (Always Free); tick "Assign a public IPv4 address". User is `ubuntu`.
- Make the IP permanent: Networking › IP Management › Reserved public IPs, then attach it to the instance's VNIC (or keep the ephemeral IP and never terminate the instance).
- Open TCP 80 and 443 (source `0.0.0.0/0`) in the subnet's **Default Security List**. Limit SSH there if you want.
- `setup.sh` detects Oracle and opens 80/443 in Oracle's own `/etc/iptables/rules.v4` instead of using ufw (Oracle advises against ufw on its images).
- Upgrade the account to **Pay As You Go** so the mostly-idle VM is not reclaimed; Always Free resources stay free.

## 2. DNS
Create an `A` record `gw.mruk.co.tz` -> the VM's IPv4 (low TTL). Wait until `dig +short gw.mruk.co.tz` returns it.

## 3. Run setup
```bash
ssh root@<VM_IP>
git clone <repo-url> mruk && cd mruk/infra/gateway     # or scp the infra/gateway folder
export GATEWAY_KEY="$(openssl rand -hex 32)"           # save it in a password manager; it is not shown again
sudo --preserve-env=GATEWAY_KEY GATEWAY_DOMAIN=gw.mruk.co.tz \
     SELCOM_UPSTREAM=https://<selcom-api-host> \
     ADMIN_SSH_CIDR=<your.office.ip>/32 ./setup.sh     # ADMIN_SSH_CIDR optional
```
`SELCOM_UPSTREAM` is the https origin Selcom gives you (no path). The script is idempotent. It sets up ufw (deny in; 22, 80, 443), key-only SSH, fail2ban, automatic security updates and Caddy with automatic HTTPS. The key is stored in `/etc/caddy/gateway.env` (root, mode 600) and never printed.

Caddy's key check is not constant-time; this is acceptable for a long random key behind a firewall, but keep the key secret and long.

## 4. Give the IP to Selcom and Azania
The VM's public IPv4 (printed at the end of setup, or `curl -4 https://api.ipify.org`). Ask Selcom to whitelist it; send it to Azania for the IPsec peer (see `ipsec/README.md`).

## 5. Vercel environment variables (Sensitive, Production)
| Variable | Value |
|---|---|
| `SELCOM_GATEWAY_URL` | `https://gw.mruk.co.tz` |
| `SELCOM_GATEWAY_KEY` | the `GATEWAY_KEY` from step 3 |
| `SELCOM_BASE_URL`, `SELCOM_API_KEY`, `SELCOM_API_SECRET`, `SELCOM_VENDOR` | from Selcom (see `docs/integrations/SELCOM.md`) |

## 6. Test
```bash
curl -i https://gw.mruk.co.tz/health                                   # 200 ok
curl -i https://gw.mruk.co.tz/selcom/v1/checkout/order-status          # 401 (no key)
curl -i -H "X-Gateway-Key: $GATEWAY_KEY" https://gw.mruk.co.tz/azania/x # 501 placeholder
```
A request with the key to `/selcom/...` should reach Selcom (expect a Selcom auth error without their signed headers; that proves the relay and the IP whitelist). Before deploying, `./test-relay.sh` runs the same rules locally against a fake upstream (downloads a static Caddy if none is installed).

## Rotate the gateway key
Generate a new key, re-run `setup.sh` with it (same other inputs), then update `SELCOM_GATEWAY_KEY` in Vercel and redeploy. Do the Vercel change right after the script: calls fail with 401 in between.

## Update
`git pull`, then re-run `setup.sh` with the same inputs (the key can be re-entered at the hidden prompt). OS patches install automatically; reboot occasionally (`sudo reboot`) for kernel updates.

## Logs and troubleshooting
`journalctl -u caddy -n 100 --no-pager`. Logs contain no request bodies or headers (so no keys or buyer data). `sudo ufw status`, `sudo fail2ban-client status sshd`.
