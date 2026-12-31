@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo   Daily Lexicon · 每日英语词笺（支持本机与同 Wi-Fi 手机访问）
echo ============================================================
echo.
echo [提示] 你也可以不启动本脚本，直接双击 index.html 离线使用！
echo.
python -c "import socket; ips=[i[4][0] for i in socket.getaddrinfo(socket.gethostname(),None,socket.AF_INET) if i[4][0].startswith(('192.168.','10.','172.'))]; print('  本机访问地址:  http://127.0.0.1:8765'); [print(f'  手机/平板访问: http://{ip}:8765  (需在同一 Wi-Fi 下)') for ip in dict.fromkeys(ips)]" 2>nul || echo   本机访问地址:  http://127.0.0.1:8765
start "" "http://127.0.0.1:8765"
python -m http.server 8765 --bind 0.0.0.0
pause
