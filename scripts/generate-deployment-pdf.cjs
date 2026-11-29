const fs = require('fs');
const path = require('path');
const PDFDocument = require(path.resolve(__dirname, '../backend/node_modules/pdfkit'));

const outputPath = path.resolve(__dirname, '../Store4Riders_Production_Deployment_Guide.pdf');
const doc = new PDFDocument({
  size: 'A4',
  margins: { top: 45, bottom: 45, left: 45, right: 45 },
  bufferPages: true,
  autoFirstPage: true
});

const writeStream = fs.createWriteStream(outputPath);
doc.pipe(writeStream);

// Colors
const PRIMARY_RED = '#AB1509';
const DARK_NAVY = '#0F172A';
const SLATE_GRAY = '#475569';
const BORDER_COLOR = '#CBD5E1';
const CODE_BG = '#F8FAFC';
const CODE_TEXT = '#0F172A';
const WARNING_BG = '#FEF2F2';
const WARNING_BORDER = '#F87171';
const WARNING_TEXT = '#991B1B';
const SUCCESS_BG = '#F0FDF4';
const SUCCESS_BORDER = '#4ADE80';
const SUCCESS_TEXT = '#166534';

// Helper: draw divider
function drawDivider(color = BORDER_COLOR, width = 1) {
  doc.strokeColor(color).lineWidth(width)
     .moveTo(45, doc.y)
     .lineTo(550, doc.y)
     .stroke();
  doc.moveDown(0.6);
}

// Helper: code box
function drawCodeBlock(codeLines) {
  const startX = 45;
  const boxWidth = 505;
  const padding = 8;
  const lineHeight = 11;
  const lines = Array.isArray(codeLines) ? codeLines : codeLines.split('\n');
  const boxHeight = (lines.length * lineHeight) + (padding * 2);

  // Check if we need a new page
  if (doc.y + boxHeight > 750) {
    doc.addPage();
  }

  const startY = doc.y;

  // Background
  doc.rect(startX, startY, boxWidth, boxHeight).fill(CODE_BG);
  doc.rect(startX, startY, boxWidth, boxHeight).strokeColor(BORDER_COLOR).lineWidth(0.8).stroke();

  // Code text
  doc.font('Courier').fontSize(8.5).fillColor(CODE_TEXT);
  lines.forEach((line, index) => {
    doc.text(line, startX + padding, startY + padding + (index * lineHeight), {
      width: boxWidth - (padding * 2),
      lineBreak: false
    });
  });

  doc.y = startY + boxHeight + 8;
  doc.font('Helvetica').fontSize(9.5).fillColor(SLATE_GRAY);
}

// Helper: alert box
function drawAlertBox(title, message, isWarning = true) {
  const startX = 45;
  const boxWidth = 505;
  const padding = 10;

  const bg = isWarning ? WARNING_BG : SUCCESS_BG;
  const border = isWarning ? WARNING_BORDER : SUCCESS_BORDER;
  const textColor = isWarning ? WARNING_TEXT : SUCCESS_TEXT;

  // Approximate height
  const boxHeight = 52;
  if (doc.y + boxHeight > 750) {
    doc.addPage();
  }

  const startY = doc.y;
  doc.rect(startX, startY, boxWidth, boxHeight).fill(bg);
  doc.rect(startX, startY, boxWidth, boxHeight).strokeColor(border).lineWidth(1).stroke();

  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(textColor);
  doc.text(title, startX + padding, startY + padding);
  doc.font('Helvetica').fontSize(8.5).fillColor(textColor);
  doc.text(message, startX + padding, startY + padding + 14, { width: boxWidth - (padding * 2) });

  doc.y = startY + boxHeight + 10;
  doc.font('Helvetica').fontSize(9.5).fillColor(SLATE_GRAY);
}

// Helper: Section title
function drawSectionTitle(number, title) {
  if (doc.y > 680) {
    doc.addPage();
  }
  doc.moveDown(0.5);
  doc.font('Helvetica-Bold').fontSize(13).fillColor(PRIMARY_RED);
  doc.text(`${number}. ${title}`);
  doc.moveDown(0.2);
  drawDivider(PRIMARY_RED, 1.5);
}

// Helper: Subsection title
function drawSubTitle(title) {
  if (doc.y > 700) {
    doc.addPage();
  }
  doc.moveDown(0.3);
  doc.font('Helvetica-Bold').fontSize(10.5).fillColor(DARK_NAVY);
  doc.text(title);
  doc.moveDown(0.2);
  doc.font('Helvetica').fontSize(9).fillColor(SLATE_GRAY);
}

// --- PAGE 1: TITLE & EXECUTIVE SUMMARY ---

// Top Header Banner
doc.rect(45, 45, 505, 55).fill(DARK_NAVY);
doc.font('Helvetica-Bold').fontSize(17).fillColor('#FFFFFF');
doc.text('STORE4RIDERS — PRODUCTION DEPLOYMENT GUIDE', 60, 58);
doc.font('Helvetica').fontSize(9.5).fillColor('#CBD5E1');
doc.text('Zero-Downtime Live Cutover & Server Crash-Prevention Protocol', 60, 78);

doc.y = 115;

// Metadata table
doc.rect(45, doc.y, 505, 42).fill('#F1F5F9');
doc.rect(45, doc.y, 505, 42).strokeColor(BORDER_COLOR).lineWidth(0.8).stroke();
doc.font('Helvetica-Bold').fontSize(8.5).fillColor(DARK_NAVY);
doc.text('Target Server:', 55, doc.y + 8);
doc.text('Architecture:', 220, doc.y + 8);
doc.text('Date & Version:', 390, doc.y + 8);

doc.font('Helvetica').fontSize(8.5).fillColor(SLATE_GRAY);
doc.text('65.254.81.79 (cPanel / Linux)', 55, doc.y + 22);
doc.text('Next.js 16 + Node API + PM2 + Nginx', 220, doc.y + 22);
doc.text('Production v1.0.0 (Nov 2026)', 390, doc.y + 22);

doc.y = 170;

drawAlertBox(
  'CRITICAL RULE: OLD WEBSITE & DATABASES MUST REMAIN SAFE',
  'The VPS currently hosts the live website, MySQL, MongoDB, and Redis. Do NOT stop Apache, drop databases, or alter cPanel configurations during the staging phase. Follow the isolated port and Nginx cutover strategy detailed below.',
  true
);

drawSectionTitle(1, 'SYSTEM ARCHITECTURE & PORT ALLOCATION');

doc.font('Helvetica').fontSize(9).fillColor(SLATE_GRAY);
doc.text(
  'The production stack is structured for high throughput, sub-100ms response times, and zero port conflicts between existing legacy services and the new platform:'
);
doc.moveDown(0.4);

// Port table
const tableData = [
  ['Component', 'Internal Port', 'Process Type', 'Memory Limit / Notes'],
  ['Next.js Frontend (Store + Admin)', '127.0.0.1:3000', 'PM2 (Node.js)', 'Max 600MB RAM (Single instance)'],
  ['Next.js Backend REST API', '127.0.0.1:4000', 'PM2 (Node.js)', 'Max 500MB RAM (API catch-all)'],
  ['Background Queue Worker', 'Worker Task', 'PM2 (tsx worker)', 'Max 300MB RAM (Email/BullMQ)'],
  ['MongoDB Database', '127.0.0.1:27017', 'systemd service', 'Shared existing database'],
  ['Redis Cache & Rate-Limiter', '127.0.0.1:6379', 'systemd service', 'Configured 256MB LRU policy'],
  ['Nginx Reverse Proxy', '80 / 443 (SSL)', 'systemd service', 'Routes /api to 4000, all else to 3000']
];

const colWidths = [155, 80, 100, 170];
let tableY = doc.y;

tableData.forEach((row, rowIndex) => {
  const isHeader = rowIndex === 0;
  const rowHeight = isHeader ? 18 : 16;
  const bgColor = isHeader ? PRIMARY_RED : (rowIndex % 2 === 0 ? '#F8FAFC' : '#FFFFFF');

  doc.rect(45, tableY, 505, rowHeight).fill(bgColor);
  doc.rect(45, tableY, 505, rowHeight).strokeColor(BORDER_COLOR).lineWidth(0.5).stroke();

  let curX = 50;
  row.forEach((cell, colIndex) => {
    doc.font(isHeader ? 'Helvetica-Bold' : 'Helvetica')
       .fontSize(8)
       .fillColor(isHeader ? '#FFFFFF' : DARK_NAVY);
    doc.text(cell, curX, tableY + 4, { width: colWidths[colIndex] - 8, lineBreak: false });
    curX += colWidths[colIndex];
  });

  tableY += rowHeight;
});

doc.y = tableY + 12;

drawSectionTitle(2, 'SERVER CRASH-PREVENTION & RAM PROTECTION');

doc.font('Helvetica').fontSize(9).fillColor(SLATE_GRAY);
doc.text(
  'To guarantee that the VPS never crashes from sudden RAM spikes (such as cPanel daily log analysis or traffic rushes), execute these safety configurations first:'
);
doc.moveDown(0.4);

drawSubTitle('2.1 Enable 4GB Emergency Swap Memory (MANDATORY)');
doc.text('Creates an isolated virtual RAM safety net on disk. Touches zero website files or database configs:');
drawCodeBlock([
  '# 1. Check free disk space (Ensure >= 15GB free on /)',
  'df -h /',
  '',
  '# 2. Allocate and activate 4GB Swap file',
  'fallocate -l 4G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=4096',
  'chmod 600 /swapfile',
  'mkswap /swapfile',
  'swapon /swapfile',
  'echo \'/swapfile none swap sw 0 0\' >> /etc/fstab',
  '',
  '# 3. Verify swap is active (Swap row should display ~4096 MB)',
  'free -m'
]);

drawSubTitle('2.2 Configure Redis Memory Bound & LRU Eviction');
doc.text('Ensures Redis never exceeds 256MB RAM and automatically evicts oldest cached keys:');
drawCodeBlock([
  '# Add to /etc/redis.conf (or /etc/redis/redis.conf):',
  'maxmemory 256mb',
  'maxmemory-policy allkeys-lru'
]);

drawSubTitle('2.3 Cap MongoDB WiredTiger Cache to 512MB (CRITICAL)');
doc.text('Prevents MongoDB from greedily claiming 50% of total server RAM for disk cache:');
drawCodeBlock([
  '# In /etc/mongod.conf under storage:',
  'storage:',
  '  wiredTiger:',
  '    engineConfig:',
  '      cacheSizeGB: 0.5',
  '',
  '# Restart mongod to apply: sudo systemctl restart mongod'
]);

drawSubTitle('2.4 Node.js V8 Generational Garbage Collection Flag');
doc.text('Configured in ecosystem.config.cjs via --max-old-space-size to force V8 GC before PM2 kill:');
drawCodeBlock([
  'Frontend: node_args: "--max-old-space-size=450" (PM2 max 600M)',
  'Backend:  node_args: "--max-old-space-size=400" (PM2 max 500M)',
  'Worker:   node_args: "--max-old-space-size=150" (PM2 max 250M)'
]);

// --- PAGE 2: PREREQUISITES & ENVIRONMENT CONFIGURATION ---
doc.addPage();

drawSectionTitle(3, 'VPS PREREQUISITES & ENVIRONMENT SETUP');

doc.font('Helvetica').fontSize(9).fillColor(SLATE_GRAY);
doc.text('The deployment requires Node.js >= 20.0.0, PNPM >= 9.0.0, and PM2 installed globally on the VPS:');
doc.moveDown(0.3);

drawCodeBlock([
  '# Verify installed versions:',
  'node -v   # Must be >= v20.0.0',
  'pnpm -v   # Must be >= v9.0.0',
  'pm2 -v',
  '',
  '# IF NOT INSTALLED OR OLD VERSION, run these 2 commands:',
  'curl -fsSL https://rpm.nodesource.com/setup_20.x | sudo bash -',
  'sudo dnf install -y nodejs   # On AlmaLinux / CentOS / RHEL (or: sudo apt install -y nodejs)',
  'sudo npm install -g pnpm pm2'
]);

drawSectionTitle(4, 'ENVIRONMENT CONFIGURATION (.ENV FILES)');

drawAlertBox(
  'WARNING #1 DEVELOPER TRAP: NEXT_PUBLIC_API_URL BAKE-IN',
  'Next.js compiles NEXT_PUBLIC_* variables directly into the browser JavaScript bundle during "pnpm build". You MUST set NEXT_PUBLIC_API_URL=https://www.store4riders.com/api/v1 BEFORE building. If left as localhost:4000, customer browsers will fail to connect!',
  true
);

drawSubTitle('4.1 Frontend Environment File (frontend/.env)');
doc.text('Create frontend/.env before running the build step:');
drawCodeBlock([
  'NEXT_PUBLIC_API_URL=https://www.store4riders.com/api/v1',
  'ADMIN_SECRET_PATH=rider-staff-gate',
  'NEXT_PUBLIC_ADMIN_SECRET_PATH=rider-staff-gate',
  '',
  'NEXT_PUBLIC_PAYU_MODE=live',
  'NEXT_PUBLIC_CCAVENUE_MODE=live',
  'NEXT_PUBLIC_SNAPMINT_MODE=live',
  'NEXT_PUBLIC_SNAPMINT_JS_URL=https://checkout.snapmint.com/js/v1/3844',
  '',
  'NEXT_PUBLIC_CDN_URL=https://d2zuvpvc0pfkya.cloudfront.net',
  'NEXT_PUBLIC_GA_MEASUREMENT_ID=G-JBF4G56C3Y',
  'NEXT_PUBLIC_FB_PIXEL_ID=709784930980372'
]);

drawSubTitle('4.2 Backend Environment File (backend/.env)');
doc.text('Create backend/.env pointing to local loopback 127.0.0.1 for 0ms internal latency:');
drawCodeBlock([
  'PORT=4000',
  'NODE_ENV=production',
  '',
  '# Core Databases (Localhost on VPS)',
  'MONGODB_URI=mongodb://store4riders_admin:RiderSecure2026Pass_mongo@127.0.0.1:27017/store4riders?authSource=admin',
  'DATABASE_URL=mongodb://store4riders_admin:RiderSecure2026Pass_mongo@127.0.0.1:27017/store4riders?authSource=admin',
  'REDIS_URL=redis://:RiderRedisPass2026traveller@127.0.0.1:6379',
  '',
  '# URLs & Gate',
  'API_URL=https://www.store4riders.com',
  'FRONTEND_URL=https://www.store4riders.com',
  'NEXT_PUBLIC_API_URL=https://www.store4riders.com/api/v1',
  'ADMIN_SECRET_PATH=rider-staff-gate',
  'NEXT_PUBLIC_ADMIN_SECRET_PATH=rider-staff-gate',
  '',
  '# JWT Authentication Secrets',
  'JWT_SECRET=super_secret_jwt_access_token_key_store4riders_2026',
  'JWT_ACCESS_SECRET=super_secret_jwt_access_token_key_store4riders_2026',
  'JWT_REFRESH_SECRET=super_secret_jwt_refresh_token_key_store4riders_2026'
]);

// --- PAGE 3: BUILD, PM2 & NGINX CUTOVER ---
doc.addPage();

drawSectionTitle(5, 'STEP-BY-STEP DEPLOYMENT EXECUTION');

doc.font('Helvetica').fontSize(9).fillColor(SLATE_GRAY);
doc.text('Follow these sequential commands in the project root directory:');
doc.moveDown(0.3);

drawSubTitle('Step 5.1: Clone / Pull Code and Install Dependencies');
drawCodeBlock([
  'cd /var/www/store4riders',
  'git pull origin main',
  'pnpm install'
]);

drawSubTitle('Step 5.2: Compile Production Bundles');
drawCodeBlock([
  '# Builds both backend and frontend workspaces with Next.js webpack compiler',
  'pnpm build'
]);

drawSubTitle('Step 5.3: Start Services with PM2 (Using Root ecosystem.config.cjs)');
doc.text('The repository contains an enterprise ecosystem.config.cjs with memory guards pre-configured:');
drawCodeBlock([
  '# Start Backend (4000), Frontend (3000), and Queue Worker',
  'pm2 start ecosystem.config.cjs',
  '',
  '# Verify running processes:',
  'pm2 status',
  '',
  '# Save PM2 state to survive server reboot:',
  'pm2 save',
  'pm2 startup'
]);

drawSectionTitle(6, 'NGINX REVERSE PROXY & LIVE CUTOVER');

doc.font('Helvetica').fontSize(9).fillColor(SLATE_GRAY);
doc.text(
  'Nginx routes public requests on ports 80 and 443 cleanly to Next.js on port 3000 and the REST API on port 4000. Use the verified config file at deploy/nginx/store4riders.conf:'
);
doc.moveDown(0.3);

drawCodeBlock([
  '# 1. Copy config into Nginx configuration directory',
  'sudo cp deploy/nginx/store4riders.conf /etc/nginx/conf.d/store4riders.conf',
  '',
  '# 2. Test syntax BEFORE applying (Must say "syntax is ok" and "test is successful")',
  'sudo nginx -t',
  '',
  '# 3. Reload Nginx without disconnecting active users',
  'sudo systemctl reload nginx'
]);

drawAlertBox(
  'INSTANT ROLLBACK PLAN (IF EVER NEEDED)',
  'If any unexpected behavior occurs, you can revert Nginx back to the old site in 5 seconds by running: sudo rm /etc/nginx/conf.d/store4riders.conf && sudo systemctl reload nginx. The old website will instantly resume.',
  false
);

// --- PAGE 4: POST-DEPLOYMENT VERIFICATION & TROUBLESHOOTING ---
doc.addPage();

drawSectionTitle(7, 'POST-DEPLOYMENT 10-POINT VERIFICATION CHECKLIST');

doc.font('Helvetica').fontSize(9).fillColor(SLATE_GRAY);
doc.text('Execute each check immediately after cutover to confirm 100% operational integrity:');
doc.moveDown(0.4);

const checks = [
  ['1', 'Backend API Health Check', 'curl -I https://www.store4riders.com/api/v1/health (Returns HTTP 200 OK)'],
  ['2', 'Storefront Homepage', 'Open https://www.store4riders.com in browser. Hero slider, categories, and footer load.'],
  ['3', 'Product Detail Page (PDP)', 'Click any product. Verify images, pricing, stock status, and add-to-cart work.'],
  ['4', 'Cart Drawer & Persistence', 'Add item to cart. Refresh page. Cart count and drawer must persist item.'],
  ['5', 'Checkout & Payment Routing', 'Proceed to /checkout. Verify address forms validate and payment options render.'],
  ['6', 'Customer Authentication', 'Test customer login and registration. Verify HttpOnly auth cookies are issued.'],
  ['7', 'Multi-Tab State Sync', 'Open site in 2 tabs. Verify token refresh and profile updates sync seamlessly.'],
  ['8', 'Admin Staff Gate', 'Visit https://www.store4riders.com/admin/rider-staff-gate. Verify secure login.'],
  ['9', 'PM2 Process Health', 'Run "pm2 status". Verify s4r-backend, s4r-frontend, s4r-worker show "online".'],
  ['10', 'Memory & Swap Stability', 'Run "free -m". Confirm RAM usage is balanced and Swap has headroom.']
];

let checkY = doc.y;
checks.forEach((item) => {
  doc.rect(45, checkY, 20, 15).fill(PRIMARY_RED);
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF');
  doc.text(item[0], 51, checkY + 3);

  doc.font('Helvetica-Bold').fontSize(8.5).fillColor(DARK_NAVY);
  doc.text(item[1], 72, checkY + 3);

  doc.font('Helvetica').fontSize(8).fillColor(SLATE_GRAY);
  doc.text(`— ${item[2]}`, 215, checkY + 3, { width: 330, lineBreak: false });

  checkY += 19;
});

doc.y = checkY + 10;

drawSectionTitle(8, 'MONITORING & LOGGING COMMANDS');

doc.font('Helvetica').fontSize(9).fillColor(SLATE_GRAY);
doc.text('Useful operational commands for ongoing maintenance:');
drawCodeBlock([
  '# View live logs across all services',
  'pm2 logs',
  '',
  '# View specific service logs',
  'pm2 logs s4r-backend --lines 100',
  'pm2 logs s4r-frontend --lines 100',
  '',
  '# Restart a specific service after code pull',
  'pm2 restart s4r-frontend',
  'pm2 restart s4r-backend',
  '',
  '# Check server memory & disk',
  'free -m',
  'df -h /'
]);

// --- FOOTERS & PAGE NUMBERS (Buffer Pages Loop) ---
const totalPages = doc.bufferedPageRange().count;
for (let i = 0; i < totalPages; i++) {
  doc.switchToPage(i);

  // Footer line
  doc.strokeColor(BORDER_COLOR).lineWidth(0.5)
     .moveTo(45, 785)
     .lineTo(550, 785)
     .stroke();

  doc.font('Helvetica').fontSize(8).fillColor('#94A3B8');
  doc.text('Store4Riders Enterprise Deployment Protocol • Confidential & Proprietary', 45, 792);
  doc.text(`Page ${i + 1} of ${totalPages}`, 500, 792, { align: 'right' });
}

doc.end();

writeStream.on('finish', () => {
  console.log(`PDF successfully generated at: ${outputPath}`);
});
