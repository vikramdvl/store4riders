# 🚀 Store4Riders — Production Deployment Guide

> **For Developers:** Follow this guide step-by-step to deploy Store4Riders onto the production VPS without downtime or breaking existing services.

---

## 📋 System Architecture Overview

```
                      [ Internet / User Browsers ]
                                   │
                                   ▼
                       [ Nginx Reverse Proxy ]
                       (Port 80 HTTP / 443 HTTPS)
                                   │
            ┌──────────────────────┴──────────────────────┐
            ▼                                             ▼
  [ /api/* requests ]                           [ All other traffic ]
   Node.js Backend                                Next.js Frontend
   (localhost:4000)                              (localhost:3000)
            │                                             │
      ┌─────┴───────────────┐                             │
      ▼                     ▼                             │
  [ MongoDB ]            [ Redis ]                        │
 (localhost:27017)     (localhost:6379)                   │
```

---

## 🛠️ Step 1: VPS Prerequisites (Check & Install)

On the VPS (AlmaLinux / Rocky / CentOS / Ubuntu), check if Node.js, PNPM, and PM2 are installed:

```bash
node -v   # Must be >= v20.0.0
pnpm -v   # Must be >= v9.0.0
pm2 -v
```

### If NOT installed, install them in 2 minutes:

```bash
# 1. Install Node.js 20 LTS (using NodeSource)
curl -fsSL https://rpm.nodesource.com/setup_20.x | sudo bash -   # For AlmaLinux/CentOS/RHEL
sudo dnf install -y nodejs                                        # or: sudo apt install -y nodejs (Ubuntu)

# 2. Install PNPM & PM2 globally
sudo npm install -g pnpm pm2
```

---

## 🛡️ Step 1.5: Enterprise RAM Protection & Spike Guard (MANDATORY)

To prevent Linux Kernel Out-Of-Memory (OOM) crashes during concurrent traffic rushes, configure these limits:

### A. Activate 4GB Swap Space (Emergency RAM Safety Net)
```bash
fallocate -l 4G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=4096
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
free -m   # Verify swap row shows ~4096 MB
```

### B. Cap MongoDB WiredTiger RAM Cache to 512MB
By default, MongoDB consumes 50% of available server RAM for its disk cache. Cap it in `/etc/mongod.conf`:
```yaml
storage:
  wiredTiger:
    engineConfig:
      cacheSizeGB: 0.5
```
Apply with: `sudo systemctl restart mongod`

### C. Cap Redis Cache to 256MB with LRU Eviction
In `/etc/redis.conf` (or `/etc/redis/redis.conf`):
```text
maxmemory 256mb
maxmemory-policy allkeys-lru
```
Apply with: `sudo systemctl restart redis`


---

## 📦 Step 2: Clone & Configure Environment Variables

> ⚠️ **SECURITY WARNING:** NEVER share your actual `.env` files with the developer. The developer should only create `.env` files from `.env.example` templates. The actual secret values (database passwords, JWT keys, payment gateway credentials, AWS keys) should be provided by the project owner ONLY on the VPS server directly.

```bash
# Clone the repository (or pull latest main)
cd /var/www/   # or your preferred deployment directory
git clone <repo-url> store4riders
cd store4riders
```

### 2.1 Configure Backend `.env` (`backend/.env`)

Ensure `backend/.env` has the local loopback connections for optimal performance and zero WAN latency:

```bash
cp backend/.env.example backend/.env
nano backend/.env
```

Key production values to verify:
```env
# Server & Port Configuration
PORT=4000
NODE_ENV=production

# Core Databases on VPS Localhost
MONGODB_URI=mongodb://store4riders_admin:RiderSecure2026Pass_mongo@127.0.0.1:27017/store4riders?authSource=admin
DATABASE_URL=mongodb://store4riders_admin:RiderSecure2026Pass_mongo@127.0.0.1:27017/store4riders?authSource=admin
REDIS_URL=redis://:RiderRedisPass2026traveller@127.0.0.1:6379

# Production URLs
API_URL=https://www.store4riders.com
FRONTEND_URL=https://www.store4riders.com
NEXT_PUBLIC_API_URL=https://www.store4riders.com/api/v1

# Admin Portal Gate Path
ADMIN_SECRET_PATH=rider-staff-gate
NEXT_PUBLIC_ADMIN_SECRET_PATH=rider-staff-gate

# Auth Secrets
JWT_SECRET=super_secret_jwt_access_token_key_store4riders_2026
JWT_ACCESS_SECRET=super_secret_jwt_access_token_key_store4riders_2026
JWT_REFRESH_SECRET=super_secret_jwt_refresh_token_key_store4riders_2026
```

### 2.2 Configure Frontend `.env` (`frontend/.env`)

> ⚠️ **CRITICAL WARNING:** `NEXT_PUBLIC_*` variables are baked into the frontend JavaScript bundle during `pnpm build`. Do **NOT** use `localhost:4000` here, otherwise customer browsers will attempt to call their own computer!

```bash
cp frontend/.env.example frontend/.env
nano frontend/.env
```

Ensure it contains:
```env
NEXT_PUBLIC_API_URL=https://www.store4riders.com/api/v1
NEXT_PUBLIC_SITE_URL=https://www.store4riders.com
NEXT_PUBLIC_ALLOW_INDEXING=true

ADMIN_SECRET_PATH=rider-staff-gate
NEXT_PUBLIC_ADMIN_SECRET_PATH=rider-staff-gate

NEXT_PUBLIC_PAYU_MODE=live
NEXT_PUBLIC_CCAVENUE_MODE=live
NEXT_PUBLIC_SNAPMINT_MODE=live
NEXT_PUBLIC_SNAPMINT_JS_URL=https://checkout.snapmint.com/js/v1/3844

NEXT_PUBLIC_CDN_URL=https://d2zuvpvc0pfkya.cloudfront.net
NEXT_PUBLIC_GA_MEASUREMENT_ID=G-JBF4G56C3Y
NEXT_PUBLIC_FB_PIXEL_ID=709784930980372
```

---

## 🏗️ Step 3: Install Dependencies & Build

From the project root:

```bash
# 1. Install all dependencies across monorepo workspaces
pnpm install

# 2. Build backend and frontend packages
pnpm build
```

---

## 🚦 Step 4: Start Applications with PM2

The repository includes a production-configured `ecosystem.config.cjs`:

```bash
# Start all services (Backend on 4000, Frontend on 3000, Worker queue)
pm2 start ecosystem.config.cjs

# Verify processes are running and healthy
pm2 status

# Save PM2 state so they automatically restart on server reboot
pm2 save
pm2 startup
```

---

## 🌐 Step 5: SSL Certificate & Nginx Reverse Proxy Setup (Live Cutover)

### 5.1 Install Nginx & Certbot (if not already installed)
```bash
sudo dnf install -y nginx certbot python3-certbot-nginx   # AlmaLinux/CentOS/RHEL
# or: sudo apt install -y nginx certbot python3-certbot-nginx   # Ubuntu/Debian
sudo systemctl enable nginx
sudo systemctl start nginx
```

### 5.2 Generate Free SSL Certificate (Let's Encrypt)
```bash
# Ensure port 80 is open in firewall
sudo certbot certonly --webroot -w /var/www/html -d store4riders.com -d www.store4riders.com
```

### 5.3 Copy Nginx Config & Activate
```bash
# Copy config to Nginx
sudo cp deploy/nginx/store4riders.conf /etc/nginx/conf.d/store4riders.conf

# Test Nginx syntax (MUST say "syntax is ok")
sudo nginx -t

# If syntax is OK, reload Nginx
sudo systemctl reload nginx
```

### 5.4 Auto-Renew SSL (Runs every 12 hours automatically)
```bash
sudo systemctl enable --now certbot-renew.timer
```

---

## ✅ Step 6: Post-Deployment Verification Checklist

Verify all endpoints from your browser or terminal:

1. **Backend Health Check:**
   ```bash
   curl -I https://www.store4riders.com/api/v1/health
   # Expected: HTTP/2 200 OK
   ```

2. **Frontend Storefront:**
   * Visit: `https://www.store4riders.com`
   * Check products load, cart drawer opens, search functions.

3. **Admin Portal Gate:**
   * Visit: `https://www.store4riders.com/admin/rider-staff-gate`
   * Check admin login page renders and authenticates staff.

4. **Monitor Logs:**
   ```bash
   pm2 logs
   # or inspect specific process
   pm2 logs s4r-backend
   pm2 logs s4r-frontend
   ```

---

## 🔄 How to Deploy Updates in the Future

When pushing new code:

```bash
git pull origin main
pnpm install
pnpm build
pm2 restart all
```
