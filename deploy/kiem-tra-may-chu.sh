#!/bin/bash
# Chỉ đọc: xem hệ điều hành, tài nguyên, phần mềm và dịch vụ đang chạy trên máy chủ. Không cài, không sửa gì.
echo "=== He dieu hanh ==="; cat /etc/os-release 2>/dev/null | head -4; uname -a
echo "=== Ao hoa ==="; (systemd-detect-virt 2>/dev/null || true); [ -f /proc/user_beancounters ] && echo "OpenVZ/Virtuozzo container"
echo "=== Bo nho, o dia ==="; free -m; df -h / | tail -1
echo "=== Phan mem ==="; for p in docker podman nginx apache2 httpd caddy node npm psql pg_ctl git pm2 cloudflared; do printf "%-12s" "$p"; command -v $p || echo "-"; done
docker --version 2>&1 | head -1; docker info 2>&1 | grep -E "Server Version|Storage Driver|ERROR|Cannot" | head -5
echo "=== Cong dang nghe ==="; (ss -ltnp 2>/dev/null || netstat -ltnp 2>/dev/null) | head -40
echo "=== Dich vu dang chay ==="; systemctl list-units --type=service --state=running --no-pager 2>/dev/null | head -40
echo "=== Cau hinh web ==="; ls -la /etc/nginx/sites-enabled /etc/nginx/conf.d /etc/apache2/sites-enabled /etc/httpd/conf.d 2>/dev/null
grep -rhoE "server_name[^;]+" /etc/nginx 2>/dev/null | sort -u | head -30
grep -rhoE "ServerName[^#]+" /etc/apache2 /etc/httpd 2>/dev/null | sort -u | head -30
echo "=== Thu muc web ==="; ls /var/www /home 2>/dev/null | head -30
echo "=== Container Docker ==="; docker ps --format '{{.Names}} {{.Image}} {{.Ports}}' 2>/dev/null | head -20
echo "=== XONG ==="
