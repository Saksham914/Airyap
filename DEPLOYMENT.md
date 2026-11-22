# Airyap Hosting & Deployment Guide

This guide walks you through deploying **Airyap** to production across cloud platforms (Render, Railway, Fly.io) or your own VPS with automatic HTTPS via Caddy or Nginx.

---

## Prerequisites
- A domain name (e.g., `yourchat.com`) pointed to your hosting IP or CNAME.
- **HTTPS is required** for browser WebRTC voice chat (`navigator.mediaDevices.getUserMedia`).
- Node.js 18+ (already configured in `package.json`).

---

## Option 1: 1-Click Cloud Hosting (Easiest)

### A. Deploy to Render (Free / Paid)
1. Push this folder to a GitHub or GitLab repository.
2. Sign in to [Render](https://render.com).
3. Click **New +** -> **Blueprint** and connect your repository.
4. Render will automatically detect [`render.yaml`](file:///c:/Users/SAKSHAM%20SHUKLA/Downloads/Airyap/render.yaml) and configure:
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Healthcheck: `/health`
5. Click **Apply**.
6. Under **Custom Domains** in Render settings, add your custom domain (e.g., `chat.yourdomain.com`). Render automatically provisions free SSL/TLS certificates.

### B. Deploy to Railway
1. Sign in to [Railway](https://railway.app).
2. Click **New Project** -> **Deploy from GitHub repo**.
3. Select this repository. Railway automatically reads [`railway.json`](file:///c:/Users/SAKSHAM%20SHUKLA/Downloads/Airyap/railway.json) or [`Procfile`](file:///c:/Users/SAKSHAM%20SHUKLA/Downloads/Airyap/Procfile).
4. Add a Custom Domain in Railway's service settings.

### C. Deploy to Fly.io
1. Install flyctl: `powershell -Command "iwr https://fly.io/install.ps1 -useb | iex"`
2. Run `fly launch` in this folder (Fly detects the included [`Dockerfile`](file:///c:/Users/SAKSHAM%20SHUKLA/Downloads/Airyap/Dockerfile)).
3. Run `fly deploy`.

---

## Option 2: Self-Hosting on a VPS ($5/mo DigitalOcean, Hetzner, Linode, AWS)

### Step 1: Install Node.js & PM2 on your VPS
```bash
# Ubuntu / Debian
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs git
sudo npm install -g pm2
```

### Step 2: Clone & Install Airyap
```bash
git clone <your-repo-url> /var/www/airyap
cd /var/www/airyap
npm install --production
```

### Step 3: Run with PM2 Process Manager
```bash
# Start Airyap using the included ecosystem file
pm2 start ecosystem.config.js
pm2 save
pm2 startup
```

---

## Option 3: Configure HTTPS Reverse Proxy

> [!IMPORTANT]
> Voice chat WebRTC **requires** HTTPS in modern browsers.

### A. Using Caddy (Recommended — Automatic SSL)
Caddy automatically generates and renews Let's Encrypt certificates without any manual setup.

1. Install Caddy on your VPS:
   ```bash
   sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
   curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
   curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
   sudo apt update && sudo apt install caddy
   ```
2. Copy the included [`Caddyfile`](file:///c:/Users/SAKSHAM%20SHUKLA/Downloads/Airyap/Caddyfile) to `/etc/caddy/Caddyfile`:
   ```caddy
   yourchat.com {
       reverse_proxy localhost:3000 {
           header_up X-Forwarded-Proto {scheme}
       }
   }
   ```
   *(Replace `yourchat.com` with your domain)*
3. Restart Caddy:
   ```bash
   sudo systemctl restart caddy
   ```

### B. Using Nginx + Certbot
If using Nginx, use the included [`nginx.conf`](file:///c:/Users/SAKSHAM%20SHUKLA/Downloads/Airyap/nginx.conf):
1. Copy to `/etc/nginx/sites-available/airyap` and link to `sites-enabled`:
   ```bash
   sudo cp nginx.conf /etc/nginx/sites-available/airyap
   sudo ln -s /etc/nginx/sites-available/airyap /etc/nginx/sites-enabled/
   ```
2. Run Certbot to generate certificates:
   ```bash
   sudo certbot --nginx -d yourchat.com
   ```
3. Test and reload:
   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   ```

---

## WebRTC Voice Quality & TURN Server Setup

Airyap uses Google's public STUN server (`stun:stun.l.google.com:19302`) by default.
For users behind strict cellular/NAT firewalls (e.g. mobile 4G/5G), set up a TURN server using Coturn:

1. Install Coturn:
   ```bash
   sudo apt install coturn
   ```
2. Edit `/etc/turnserver.conf`:
   ```conf
   listening-port=3478
   fingerprint
   lt-cred-mech
   realm=turn.yourchat.com
   user=your_username:your_password
   ```
3. Set environment variables on your Airyap server (e.g. in `.env`):
   ```ini
   TURN_URL=turn:turn.yourchat.com:3478
   TURN_USERNAME=your_username
   TURN_CREDENTIAL=your_password
   ```
   Airyap's `/api/config` endpoint will automatically feed these credentials to connected clients.
