#!/usr/bin/env bash
set -euo pipefail

echo "[1/3] Installing hardened systemd units for 7/24 Social Autopilot..."
cp /root/golgesiber-dashboard/server/autopilot/systemd/golge-social-autopilot.service /etc/systemd/system/
cp /root/golgesiber-dashboard/server/autopilot/systemd/golge-social-autopilot.timer /etc/systemd/system/
chmod +x /root/golgesiber-dashboard/server/autopilot/lxc_social_autopilot.py

echo "[2/3] Reloading systemd and enabling 5-minute timer..."
systemctl daemon-reload
systemctl enable --now golge-social-autopilot.timer

echo "[3/3] Timer status:"
systemctl status golge-social-autopilot.timer --no-pager
