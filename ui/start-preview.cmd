@echo off
setlocal
cd /d "%~dp0"
rem Sync helper (read-only game reader) for the /api proxy on 5175.
start "ROX sync helper" /min "%~dp0..\..\claude\runtime\node\node.exe" "%~dp0..\..\claude\app\server\lab-server.mjs" --port 5175 --api-only
"%~dp0..\..\claude\runtime\node\node.exe" "%~dp0..\..\node_modules\vite\bin\vite.js" --host 127.0.0.1 --port 5181 --strictPort
