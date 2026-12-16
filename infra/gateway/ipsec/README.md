# Azania IPsec tunnel (site-to-site IKEv2, strongSwan)

Status: **template only**. Azania has not yet supplied the peer details. Do this after `setup.sh` has run.

## What Azania must give us
Peer public IP and IKE ID, their IKE and ESP proposals (ciphers, DH group, lifetimes), the remote subnet(s) we may reach, the local subnet they expect from us, and a pre-shared key (or agree one together). Give them the VM's public IPv4.

## Install
```bash
sudo apt-get install -y strongswan-swanctl charon-systemd
sudo cp swanctl.conf.tmpl /etc/swanctl/conf.d/azania.conf
sudo chmod 600 /etc/swanctl/conf.d/azania.conf      # it holds the PSK
sudo nano /etc/swanctl/conf.d/azania.conf           # replace every <PLACEHOLDER>
sudo systemctl enable --now strongswan
sudo swanctl --load-all
sudo swanctl --list-sas                              # expect ESTABLISHED + INSTALLED
```

## Firewall (not opened by setup.sh on purpose)
```bash
sudo ufw allow from <AZANIA_PEER_PUBLIC_IP> to any port 500,4500 proto udp
```
ESP (protocol 50) must also be allowed from the peer; ufw handles this via `/etc/ufw/before.rules` if needed. Enable forwarding only if other hosts route through the VM; for a relay on the VM itself it is not needed.

## Using the tunnel
Caddy's `/azania/*` currently returns 501. Once the tunnel is up, replace that block in `infra/gateway/Caddyfile` with a `reverse_proxy` to the Azania internal address (reachable only through the tunnel) and re-run `setup.sh`.

## Secrets
The PSK is a secret. It must never be committed, pasted in chat or put in Vercel. Only the VM (root, mode 600) and the client's password manager hold it. Rotate it with Azania by editing the `secret` line and running `swanctl --load-all`.
