@echo off
rem La Hermandad del Alba - bot de voces. Doble clic antes de la partida.
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Falta Node.js. Instalalo desde https://nodejs.org (version LTS) y vuelve a abrir esto.
  pause
  exit /b 1
)

if not exist config.json (
  echo Falta config.json. Copia config.ejemplo.json a config.json y rellenalo (lee LEEME.md^).
  pause
  exit /b 1
)

if not exist node_modules (
  echo Primera vez: instalando lo que necesita el bot...
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

rem Si esta Caddy en esta carpeta (el HTTPS de Foundry), se abre en otra ventana.
if exist caddy.exe (
  start "Caddy (HTTPS de Foundry)" caddy.exe run --config Caddyfile
)

node bot.mjs
pause
