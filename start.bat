@echo off
node -v
if not exist node_modules\ws call npm install
node server.mjs
pause
