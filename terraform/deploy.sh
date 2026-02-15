#!/bin/bash
# =============================================================================
#  Deploy game application files to EC2 instance
#  Usage: ./deploy.sh <EC2_PUBLIC_IP> <KEY_FILE>
# =============================================================================
set -euo pipefail

EC2_IP="${1:?Usage: ./deploy.sh <EC2_PUBLIC_IP> <KEY_FILE>}"
KEY_FILE="${2:?Usage: ./deploy.sh <EC2_PUBLIC_IP> <KEY_FILE>}"
APP_DIR="/opt/3d-fps-game"

echo "==> Deploying game files to $EC2_IP..."

# Copy application files
scp -i "$KEY_FILE" -o StrictHostKeyChecking=no \
  ../server.js \
  ../game.js \
  ../index.html \
  ../style.css \
  ../package.json \
  "ec2-user@$EC2_IP:$APP_DIR/"

# Install dependencies and restart service
ssh -i "$KEY_FILE" -o StrictHostKeyChecking=no "ec2-user@$EC2_IP" << 'EOF'
cd /opt/3d-fps-game
npm install --production
sudo systemctl restart game-server
echo "==> Game server deployed and running!"
EOF

echo "==> Done! Access the game at: http://$EC2_IP:3000"
