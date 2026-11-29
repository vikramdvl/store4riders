const fs = require('fs');
const path = require('path');
const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType,
  BorderStyle,
  HeadingLevel,
  ShadingType
} = require('docx');

const outputPath = path.resolve(__dirname, '../Store4Riders_Production_Deployment_Guide.docx');

// Brand Colors
const COLOR_BRAND = 'AB1509';
const COLOR_DARK = '0F172A';
const COLOR_TEXT = '334155';
const COLOR_MUTED = '64748B';
const COLOR_BG_LIGHT = 'F8FAFC';
const COLOR_BORDER = 'CBD5E1';
const COLOR_WARNING_BG = 'FEF2F2';
const COLOR_WARNING_BORDER = 'F87171';
const COLOR_WARNING_TEXT = '991B1B';
const COLOR_SUCCESS_BG = 'F0FDF4';
const COLOR_SUCCESS_BORDER = '86EFAC';
const COLOR_SUCCESS_TEXT = '166534';

// Helper: Paragraph with default styling
function createP(text = '', opts = {}) {
  const runs = Array.isArray(text) ? text : [new TextRun({ text, font: 'Segoe UI', size: 21, color: COLOR_TEXT, ...opts })];
  return new Paragraph({
    spacing: { after: 120, line: 276 },
    children: runs,
    alignment: opts.alignment || AlignmentType.LEFT
  });
}

// Helper: Section Heading
function createH1(title) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 360, after: 140 },
    children: [
      new TextRun({
        text: title,
        font: 'Segoe UI',
        size: 30,
        bold: true,
        color: COLOR_BRAND
      })
    ]
  });
}

// Helper: Sub Heading
function createH2(title) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 100 },
    children: [
      new TextRun({
        text: title,
        font: 'Segoe UI',
        size: 24,
        bold: true,
        color: COLOR_DARK
      })
    ]
  });
}

// Helper: Sub-Sub Heading
function createH3(title) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 180, after: 80 },
    children: [
      new TextRun({
        text: title,
        font: 'Segoe UI',
        size: 22,
        bold: true,
        color: COLOR_DARK
      })
    ]
  });
}

// Helper: Code block box
function createCodeBlock(lines) {
  const codeLines = Array.isArray(lines) ? lines : lines.split('\n');
  const paragraphs = codeLines.map(line =>
    new Paragraph({
      spacing: { before: 20, after: 20, line: 240 },
      children: [
        new TextRun({
          text: line,
          font: 'Consolas',
          size: 19,
          color: '0F172A'
        })
      ]
    })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            children: paragraphs,
            shading: { type: ShadingType.CLEAR, fill: 'F1F5F9' },
            margins: { top: 120, bottom: 120, left: 160, right: 160 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              left: { style: BorderStyle.SINGLE, size: 16, color: COLOR_BRAND },
              right: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER }
            }
          })
        ]
      })
    ]
  });
}

// Helper: Callout / Alert Box
function createAlertBox(title, message, isWarning = true) {
  const fill = isWarning ? COLOR_WARNING_BG : COLOR_SUCCESS_BG;
  const borderColor = isWarning ? COLOR_WARNING_BORDER : COLOR_SUCCESS_BORDER;
  const textColor = isWarning ? COLOR_WARNING_TEXT : COLOR_SUCCESS_TEXT;

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            children: [
              new Paragraph({
                spacing: { before: 40, after: 60 },
                children: [
                  new TextRun({
                    text: (isWarning ? '⚠️ ' : '✅ ') + title,
                    font: 'Segoe UI',
                    size: 22,
                    bold: true,
                    color: textColor
                  })
                ]
              }),
              new Paragraph({
                spacing: { before: 0, after: 40, line: 260 },
                children: [
                  new TextRun({
                    text: message,
                    font: 'Segoe UI',
                    size: 20,
                    color: textColor
                  })
                ]
              })
            ],
            shading: { type: ShadingType.CLEAR, fill },
            margins: { top: 120, bottom: 120, left: 160, right: 160 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: borderColor },
              bottom: { style: BorderStyle.SINGLE, size: 6, color: borderColor },
              left: { style: BorderStyle.SINGLE, size: 24, color: borderColor },
              right: { style: BorderStyle.SINGLE, size: 6, color: borderColor }
            }
          })
        ]
      })
    ]
  });
}

// Helper: Clean Data Table
function createTable(headers, rows) {
  const tableRows = [];

  // Header Row
  tableRows.push(
    new TableRow({
      tableHeader: true,
      children: headers.map(h =>
        new TableCell({
          children: [
            new Paragraph({
              spacing: { before: 60, after: 60 },
              alignment: AlignmentType.LEFT,
              children: [
                new TextRun({
                  text: h,
                  font: 'Segoe UI',
                  size: 20,
                  bold: true,
                  color: 'FFFFFF'
                })
              ]
            })
          ],
          shading: { type: ShadingType.CLEAR, fill: COLOR_BRAND },
          margins: { top: 100, bottom: 100, left: 120, right: 120 },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BRAND },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BRAND },
            left: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BRAND },
            right: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BRAND }
          }
        })
      )
    })
  );

  // Data Rows
  rows.forEach((row, rIdx) => {
    const bgFill = rIdx % 2 === 0 ? 'F8FAFC' : 'FFFFFF';
    tableRows.push(
      new TableRow({
        children: row.map((cellText, cIdx) =>
          new TableCell({
            children: [
              new Paragraph({
                spacing: { before: 40, after: 40 },
                children: [
                  new TextRun({
                    text: cellText,
                    font: 'Segoe UI',
                    size: 19,
                    bold: cIdx === 0,
                    color: COLOR_DARK
                  })
                ]
              })
            ],
            shading: { type: ShadingType.CLEAR, fill: bgFill },
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 2, color: COLOR_BORDER },
              bottom: { style: BorderStyle.SINGLE, size: 2, color: COLOR_BORDER },
              left: { style: BorderStyle.SINGLE, size: 2, color: COLOR_BORDER },
              right: { style: BorderStyle.SINGLE, size: 2, color: COLOR_BORDER }
            }
          })
        )
      })
    );
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: tableRows
  });
}

// Assemble Document Content
const docChildren = [
  // Document Header Banner
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 200, after: 80 },
    children: [
      new TextRun({
        text: 'STORE4RIDERS ENTERPRISE',
        font: 'Segoe UI',
        size: 36,
        bold: true,
        color: COLOR_BRAND
      })
    ]
  }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 0, after: 240 },
    children: [
      new TextRun({
        text: 'Production Deployment, RAM Protection & Live Cutover Playbook',
        font: 'Segoe UI',
        size: 24,
        color: COLOR_MUTED
      })
    ]
  }),

  // Metadata Card
  createTable(
    ['Key Parameter', 'Production Setting / Value'],
    [
      ['Target Canonical URL', 'https://www.store4riders.com (Automatic 301 from non-www)'],
      ['Target Server IP', '65.254.81.79 (cPanel / Linux VPS)'],
      ['Production Tech Stack', 'Next.js 16 + Node.js API + MongoDB + Redis + PM2 + Nginx'],
      ['Deployment Strategy', 'Zero-Downtime Reverse Proxy Cutover (Old site safely preserved)'],
      ['Document Version', 'Release 1.0.0 — Production Verified (November 2026)']
    ]
  ),

  new Paragraph({ spacing: { before: 180, after: 120 }, children: [] }),

  createAlertBox(
    'CRITICAL SAFETY RULE FOR DEPLOYMENT ENGINEERS',
    'The VPS currently hosts the live website, MySQL database, and cPanel services. You must NOT stop Apache, drop any database, or modify existing cPanel configurations during the staging phase. Follow the isolated port allocation and reverse proxy steps exactly as documented.',
    true
  ),

  // SECTION 1
  createH1('1. System Architecture & Port Allocation'),
  createP('The production stack is architected for zero port conflicts with existing legacy services while delivering high-throughput sub-100ms response times:'),
  createTable(
    ['Component', 'Internal Port', 'Process Type', 'Memory Limit & Guardrail'],
    [
      ['Next.js Frontend (Storefront & Admin)', '127.0.0.1:3000', 'PM2 (Node.js)', 'Max 600MB RAM (V8 GC at 450MB)'],
      ['Node.js Backend REST API', '127.0.0.1:4000', 'PM2 (Node.js)', 'Max 500MB RAM (V8 GC at 400MB)'],
      ['BullMQ / SES Email Queue Worker', 'Internal Worker', 'PM2 (tsx)', 'Max 250MB RAM (V8 GC at 150MB)'],
      ['MongoDB Database (Shared)', '127.0.0.1:27017', 'systemd (mongod)', 'WiredTiger Cache capped at 512MB'],
      ['Redis Cache & Rate Limiter', '127.0.0.1:6379', 'systemd (redis)', 'Capped at 256MB with allkeys-lru'],
      ['Nginx Reverse Proxy', '80 / 443 (SSL)', 'systemd (nginx)', 'Routes /api to 4000, all other to 3000']
    ]
  ),

  // SECTION 2
  createH1('2. RAM Protection & Server Crash Prevention (MANDATORY FIRST STEPS)'),
  createP('To guarantee that the VPS never crashes from sudden RAM spikes (e.g. cPanel daily log analysis or flash sales), execute these 4 commands on the VPS before starting builds:'),

  createH2('2.1 Activate 4GB Emergency Swap Memory'),
  createP('Creates an isolated virtual RAM safety net on the NVMe SSD. Touches ZERO existing website files or database configs:'),
  createCodeBlock([
    '# 1. Check free disk space (Ensure >= 15GB free on /):',
    'df -h /',
    '',
    '# 2. Allocate and initialize 4GB Swap file:',
    'fallocate -l 4G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=4096',
    'chmod 600 /swapfile',
    'mkswap /swapfile',
    'swapon /swapfile',
    'echo \'/swapfile none swap sw 0 0\' >> /etc/fstab',
    '',
    '# 3. Verify swap is active (Swap line must display ~4096 MB):',
    'free -m'
  ]),

  createH2('2.2 Cap MongoDB WiredTiger Cache to 512MB'),
  createP('By default, MongoDB consumes 50% of available RAM for disk cache. Setting cacheSizeGB: 0.5 prevents database memory hogging while providing 10x headroom for Store4Riders catalog (~50MB active working set):'),
  createCodeBlock([
    '# In /etc/mongod.conf under the storage block:',
    'storage:',
    '  wiredTiger:',
    '    engineConfig:',
    '      cacheSizeGB: 0.5',
    '',
    '# Apply changes without data loss:',
    'sudo systemctl restart mongod'
  ]),

  createH2('2.3 Cap Redis Cache to 256MB with LRU Eviction'),
  createP('Ensures Redis never consumes unbounded memory. Automatically evicts least-recently-used cache keys when reaching 256MB:'),
  createCodeBlock([
    '# Add to /etc/redis.conf (or /etc/redis/redis.conf):',
    'maxmemory 256mb',
    'maxmemory-policy allkeys-lru',
    '',
    '# Restart redis service:',
    'sudo systemctl restart redis'
  ]),

  createH2('2.4 Disable Heavy cPanel Analog Stats Runner'),
  createP('cPanel default analog log analyzer consumes 2.6GB RAM daily at 7:00 AM. Modern stores use Google Analytics/PostHog instead:'),
  createCodeBlock([
    '# Run in terminal to prevent daily 7:00 AM memory crash:',
    '/usr/local/cpanel/bin/whmapi1 set_tweaksetting key=skipanalog value=1'
  ]),

  // SECTION 3
  createH1('3. VPS Prerequisites Installation (2-Minute Setup)'),
  createP('Verify installed packages on the VPS:'),
  createCodeBlock([
    'node -v   # Must be >= v20.0.0',
    'pnpm -v   # Must be >= v9.0.0',
    'pm2 -v'
  ]),
  createP('If any tool is missing or on an older version, run these exact installation commands:'),
  createCodeBlock([
    '# 1. Install Node.js 20 LTS (using NodeSource on AlmaLinux / CentOS / RHEL):',
    'curl -fsSL https://rpm.nodesource.com/setup_20.x | sudo bash -',
    'sudo dnf install -y nodejs   # On AlmaLinux/CentOS (or: sudo apt install -y nodejs)',
    '',
    '# 2. Install PNPM & PM2 globally:',
    'sudo npm install -g pnpm pm2'
  ]),

  // SECTION 4
  createH1('4. Environment Configuration (.env Files)'),
  createAlertBox(
    'DEVELOPER SECURITY WARNING: NEVER COMMIT OR TRANSMIT RAW SECRETS',
    'The developer should ONLY use .env.example files as templates. Actual live credentials (database passwords, payment gateway salts, AWS keys) must be entered DIRECTLY on the VPS server by the project owner via SSH.',
    true
  ),

  createH2('4.1 Frontend Environment File (frontend/.env)'),
  createAlertBox(
    'CRITICAL: NEXT_PUBLIC_API_URL BAKE-IN RULE',
    'Next.js bakes NEXT_PUBLIC_* variables into the browser client bundle during "pnpm build". You MUST set NEXT_PUBLIC_API_URL=https://www.store4riders.com/api/v1 BEFORE building. If left as localhost:4000, customer browsers will fail to connect!',
    true
  ),
  createP('Place this in frontend/.env on the server:'),
  createCodeBlock([
    '# ============================================================================== #',
    '# STORE4RIDERS FRONTEND PRODUCTION CONFIG                                         #',
    '# ============================================================================== #',
    'NEXT_PUBLIC_API_URL=https://www.store4riders.com/api/v1',
    '',
    '# Admin Portal Secret Path Gate',
    'ADMIN_SECRET_PATH=rider-staff-gate',
    'NEXT_PUBLIC_ADMIN_SECRET_PATH=rider-staff-gate',
    '',
    '# Payment Gateways (live)',
    'NEXT_PUBLIC_PAYU_MODE=live',
    'NEXT_PUBLIC_CCAVENUE_MODE=live',
    'NEXT_PUBLIC_SNAPMINT_MODE=live',
    'NEXT_PUBLIC_SNAPMINT_JS_URL=https://checkout.snapmint.com/js/v1/3844',
    '',
    '# AWS CloudFront Media CDN',
    'NEXT_PUBLIC_CDN_URL=https://d2zuvpvc0pfkya.cloudfront.net',
    '',
    '# Tracking & Analytics',
    'NEXT_PUBLIC_GA_MEASUREMENT_ID=G-JBF4G56C3Y',
    'NEXT_PUBLIC_FB_PIXEL_ID=709784930980372'
  ]),

  createH2('4.2 Backend Environment File (backend/.env)'),
  createP('Place this in backend/.env on the server (using local 127.0.0.1 connections for 0ms latency):'),
  createCodeBlock([
    '# ============================================================================== #',
    '# STORE4RIDERS BACKEND PRODUCTION CONFIG                                          #',
    '# ============================================================================== #',
    '# Server Configuration & Port',
    'PORT=4000',
    'NODE_ENV=production',
    '',
    '# Core Databases (Localhost loopback on VPS)',
    'MONGODB_URI=mongodb://store4riders_admin:<SECURE_PASSWORD>@127.0.0.1:27017/store4riders?authSource=admin',
    'DATABASE_URL=mongodb://store4riders_admin:<SECURE_PASSWORD>@127.0.0.1:27017/store4riders?authSource=admin',
    'REDIS_URL=redis://:<REDIS_PASSWORD>@127.0.0.1:6379',
    '',
    '# Production Canonical URLs',
    'API_URL=https://www.store4riders.com',
    'FRONTEND_URL=https://www.store4riders.com',
    'NEXT_PUBLIC_API_URL=https://www.store4riders.com/api/v1',
    'STORE_EMAIL=support@store4riders.com',
    '',
    '# Authentication Secrets',
    'JWT_SECRET=<YOUR_JWT_SECRET>',
    'JWT_ACCESS_SECRET=<YOUR_JWT_ACCESS_SECRET>',
    'JWT_REFRESH_SECRET=<YOUR_JWT_REFRESH_SECRET>',
    'ADMIN_SECRET_PATH=rider-staff-gate',
    'NEXT_PUBLIC_ADMIN_SECRET_PATH=rider-staff-gate',
    '',
    '# Payment Gateway Credentials (Live)',
    'PAYU_MERCHANT_KEY=<YOUR_PAYU_MERCHANT_KEY>',
    'PAYU_SALT=<YOUR_PAYU_SALT>',
    'PAYU_MODE=live',
    'CCAVENUE_MERCHANT_ID=<YOUR_CCAVENUE_MERCHANT_ID>',
    'CCAVENUE_ACCESS_CODE=<YOUR_CCAVENUE_ACCESS_CODE>',
    'CCAVENUE_WORKING_KEY=<YOUR_CCAVENUE_WORKING_KEY>',
    'CCAVENUE_MODE=live',
    'SNAPMINT_MERCHANT_ID=<YOUR_SNAPMINT_MERCHANT_ID>',
    'SNAPMINT_SECRET=<YOUR_SNAPMINT_SECRET>',
    'SNAPMINT_MID=<YOUR_SNAPMINT_MID>',
    'SNAPMINT_MODE=live',
    'SNAPMINT_MIN_ORDER_VALUE=1500',
    '',
    '# Shipping & Logistics',
    'SHIPROCKET_EMAIL=<YOUR_SHIPROCKET_EMAIL>',
    'SHIPROCKET_PASSWORD=<YOUR_SHIPROCKET_PASSWORD>',
    '',
    '# AWS S3 Storage & CloudFront CDN',
    'AWS_ACCESS_KEY_ID=<YOUR_AWS_ACCESS_KEY_ID>',
    'AWS_SECRET_ACCESS_KEY=<YOUR_AWS_SECRET_ACCESS_KEY>',
    'AWS_REGION=ap-south-1',
    'AWS_S3_BUCKET=store4riders-media',
    'S3_ENDPOINT=https://s3.ap-south-1.amazonaws.com',
    'NEXT_PUBLIC_CDN_URL=https://d2zuvpvc0pfkya.cloudfront.net',
    '',
    '# AWS SES Email Service',
    'SES_ACCESS_KEY_ID=<YOUR_SES_ACCESS_KEY_ID>',
    'SES_SECRET_ACCESS_KEY=<YOUR_SES_SECRET_ACCESS_KEY>',
    'SES_REGION=us-east-1',
    'SES_FROM_EMAIL=noreply@store4riders.com',
    '',
    '# Meilisearch Local Engine',
    'MEILISEARCH_HOST=http://127.0.0.1:7700',
    'MEILISEARCH_KEY=<YOUR_MEILISEARCH_MASTER_KEY>',
    '',
    '# Meta Pixel & Conversions API',
    'FB_PIXEL_ID=<YOUR_FB_PIXEL_ID>',
    'NEXT_PUBLIC_FB_PIXEL_ID=<YOUR_FB_PIXEL_ID>',
    'CRON_SECRET=<YOUR_CRON_SECRET>'
  ]),

  // SECTION 5
  createH1('5. Step-by-Step Build & PM2 Process Startup'),
  createP('Execute these commands in sequence on the VPS in the project root:'),
  createCodeBlock([
    '# Step 5.1: Navigate to repository and pull latest main',
    'cd /var/www/store4riders',
    'git pull origin main',
    '',
    '# Step 5.2: Install all monorepo workspace dependencies',
    'pnpm install',
    '',
    '# Step 5.3: Build production bundles (Backend & Frontend)',
    'pnpm build',
    '',
    '# Step 5.4: Launch all services via PM2 (Uses root ecosystem.config.cjs)',
    'pm2 start ecosystem.config.cjs',
    '',
    '# Step 5.5: Verify services are online',
    'pm2 status',
    '',
    '# Step 5.6: Persist PM2 across server reboots',
    'pm2 save',
    'pm2 startup'
  ]),

  // SECTION 6
  createH1('6. SSL Certificate & Nginx Reverse Proxy (Live Cutover)'),
  createP('Configure Nginx to route live traffic to Next.js on port 3000 and the REST API on port 4000:'),

  createH2('6.1 Install Nginx & Certbot (If Not Present)'),
  createCodeBlock([
    'sudo dnf install -y nginx certbot python3-certbot-nginx   # AlmaLinux / CentOS / RHEL',
    '# or: sudo apt install -y nginx certbot python3-certbot-nginx   # Ubuntu',
    'sudo systemctl enable nginx',
    'sudo systemctl start nginx'
  ]),

  createH2('6.2 Issue Let\'s Encrypt SSL Certificate'),
  createCodeBlock([
    '# Generates valid SSL certificate for both apex and www domains:',
    'sudo certbot certonly --webroot -w /var/www/html -d store4riders.com -d www.store4riders.com',
    '',
    '# Enable automatic renewal:',
    'sudo systemctl enable --now certbot-renew.timer'
  ]),

  createH2('6.3 Deploy Nginx Configuration'),
  createP('Copy the repository config into the active Nginx conf directory:'),
  createCodeBlock([
    '# Copy configuration:',
    'sudo cp deploy/nginx/store4riders.conf /etc/nginx/conf.d/store4riders.conf',
    '',
    '# Test configuration syntax (MUST show "syntax is ok" and "test is successful"):',
    'sudo nginx -t',
    '',
    '# Reload Nginx with zero downtime:',
    'sudo systemctl reload nginx'
  ]),

  createAlertBox(
    'EMERGENCY ROLLBACK PROTOCOL (10 SECONDS)',
    'If any critical regression occurs, revert Nginx back to the legacy website in 10 seconds: sudo rm /etc/nginx/conf.d/store4riders.conf && sudo systemctl reload nginx. The legacy Apache site will immediately resume handling traffic.',
    false
  ),

  // SECTION 7
  createH1('7. Post-Deployment 10-Point Verification Checklist'),
  createP('Run these 10 verification steps immediately after cutover:'),
  createTable(
    ['#', 'Test Name', 'Exact Verification Command / Browser Action', 'Expected Result'],
    [
      ['1', 'Backend API Health', 'curl -I https://www.store4riders.com/api/v1/health', 'HTTP/2 200 OK'],
      ['2', 'Apex to WWW 301', 'curl -I https://store4riders.com', '301 Redirect to https://www.store4riders.com'],
      ['3', 'Storefront Homepage', 'Open https://www.store4riders.com in browser', 'Hero slider, catalog & categories render'],
      ['4', 'Product Detail Page', 'Click any helmet/jacket item', 'Images load, price matches, Add to Cart works'],
      ['5', 'Cart Persistence', 'Add product, refresh page', 'Cart badge counter & drawer retain items'],
      ['6', 'Checkout Form', 'Navigate to /checkout', 'Address input validates, payment gates render'],
      ['7', 'Customer Auth', 'Register/Login customer account', 'HttpOnly s4r_access_token cookie set'],
      ['8', 'Admin Staff Gate', 'Visit https://www.store4riders.com/admin/rider-staff-gate', 'Staff portal login form loads'],
      ['9', 'PM2 Process Health', 'pm2 status', 's4r-backend, s4r-frontend, s4r-worker online'],
      ['10', 'Memory Stability', 'free -m', 'RAM usage balanced, Swap active with headroom']
    ]
  ),

  // SECTION 8
  createH1('8. Operational Troubleshooting & Monitoring Commands'),
  createP('Quick commands for live maintenance:'),
  createCodeBlock([
    '# Inspect live logs across all PM2 processes:',
    'pm2 logs',
    '',
    '# View last 100 lines of Backend API logs:',
    'pm2 logs s4r-backend --lines 100',
    '',
    '# View last 100 lines of Frontend logs:',
    'pm2 logs s4r-frontend --lines 100',
    '',
    '# Restart specific service after git pull:',
    'pm2 restart s4r-backend',
    'pm2 restart s4r-frontend',
    '',
    '# Check real-time CPU & RAM usage per process:',
    'pm2 monit',
    '',
    '# Check server memory and swap status:',
    'free -m'
  ]),

  // Footer Note
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 360, after: 120 },
    children: [
      new TextRun({
        text: 'Store4Riders Enterprise Infrastructure • Confidential & Proprietary • Verified Production Playbook',
        font: 'Segoe UI',
        size: 18,
        color: COLOR_MUTED
      })
    ]
  })
];

const doc = new Document({
  sections: [
    {
      properties: {
        page: {
          margin: {
            top: 1000,
            bottom: 1000,
            left: 1200,
            right: 1200
          }
        }
      },
      children: docChildren
    }
  ]
});

Packer.toBuffer(doc).then(buffer => {
  fs.writeFileSync(outputPath, buffer);
  console.log(`Word Document successfully created at: ${outputPath}`);
});
