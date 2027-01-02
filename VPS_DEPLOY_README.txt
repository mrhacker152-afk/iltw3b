ILTMC -> VPS deployment guide
================================

This ZIP is a complete snapshot taken from the live site: the website code,
the live database (database_export/*.json), uploaded documents (uploads/),
an .env.example template and the scripts below.

QUICK START (Ubuntu/Debian VPS with Node.js 20+, MongoDB and nginx)
-------------------------------------------------------------------
1. Upload and unzip into /var/www/iltmc:
     sudo mkdir -p /var/www/iltmc && cd /var/www/iltmc
     sudo unzip iltmc-vps-deploy-YYYY-MM-DD.zip
2. Create the env file from the template and fill in real values:
     cp .env.example .env.local
     nano .env.local        # MONGO_URL, DB_NAME, JWT_SECRET, UPLOAD_DIR
   Keep your uploaded documents OUTSIDE the code folder so future code
   uploads never delete them:
     sudo mkdir -p /var/www/iltmc-uploads
     sudo cp -r uploads/. /var/www/iltmc-uploads/
     # set UPLOAD_DIR=/var/www/iltmc-uploads in .env.local
3. Restore the database (it first saves a backup of any existing data in
   pre-restore-backup-<timestamp>/):
     node deploy/restore-database.mjs
4. Start the site:
     bash deploy/start.sh
   or install it as a service (starts automatically, restarts on crash):
     sudo cp deploy/iltmc.service /etc/systemd/system/
     sudo systemctl daemon-reload && sudo systemctl enable --now iltmc
5. Put nginx in front of port 3000 (reverse proxy) and point your domain at
   the server. Open http://your-domain to check it loads.

IF THIS ZIP HAS NO server.js (source bundle)
--------------------------------------------
It contains the full source code instead of a pre-built server. Step 4's
start script runs "npm ci" and "npm run build" first automatically, or do it
yourself:
     npm ci && npm run build
     npm start

KEEPING THE SITE SAFE
---------------------
- The restore script backs up existing database data before replacing it.
- Back up daily: run "npm run backup" or download the Website + Database ZIP
  from Admin -> Backups & Downloads on a schedule.
- Never change UPLOAD_DIR to a path inside the code folder that gets replaced.
- Keep .env.local private; it is not included in any download.
