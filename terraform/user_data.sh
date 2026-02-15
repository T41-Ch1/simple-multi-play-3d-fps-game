#!/bin/bash
set -euo pipefail

# ============================================================
#  3D FPS Multiplayer Game Server Setup
# ============================================================

# Update system
dnf update -y

# Install Node.js 20.x
dnf install -y nodejs npm git

# Create application directory
APP_DIR="/opt/${project_name}"
mkdir -p "$APP_DIR"

# Clone or copy application files
# For initial deployment, we create a placeholder and expect code deployment via CI/CD or manual upload
cat > "$APP_DIR/package.json" << 'PACKAGE_EOF'
{
  "name": "3d-fps-multiplayer",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "start": "node server.js"
  },
  "dependencies": {
    "express": "^4.21.0",
    "ws": "^8.18.0"
  }
}
PACKAGE_EOF

# Install dependencies
cd "$APP_DIR"
npm install --production

# Create systemd service for the game server
cat > /etc/systemd/system/game-server.service << 'SERVICE_EOF'
[Unit]
Description=3D FPS Multiplayer Game Server
After=network.target

[Service]
Type=simple
User=ec2-user
WorkingDirectory=/opt/${project_name}
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production
Environment=PORT=3000

[Install]
WantedBy=multi-user.target
SERVICE_EOF

# Set ownership
chown -R ec2-user:ec2-user "$APP_DIR"

# Enable and start the service (will start after code is deployed)
systemctl daemon-reload
systemctl enable game-server.service

# Install CloudWatch agent for monitoring
dnf install -y amazon-cloudwatch-agent

echo "=== Game server setup complete ==="
echo "Deploy your application files to $APP_DIR and run: sudo systemctl start game-server"
