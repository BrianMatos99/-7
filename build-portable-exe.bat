@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   IDEAL OTICA - Gerador de EXE Portable (Windows)
echo ==================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado. Instale o Node.js LTS em https://nodejs.org e tente novamente.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/4] Instalando dependencias do projeto...
  call npm install
  if errorlevel 1 goto :erro
)

echo [2/4] Instalando Electron e Electron Builder para empacotamento...
call npm install --no-save electron@^35.0.0 electron-builder@^26.0.0
if errorlevel 1 goto :erro

echo [3/4] Gerando build de producao (Vite)...
call npm run build
if errorlevel 1 goto :erro

echo [4/4] Gerando Ideal-Otica-Portable.exe...
call npx electron-builder --config electron-builder.json --win portable
if errorlevel 1 goto :erro

echo.
echo [SUCESSO] Arquivo gerado em: release\Ideal-Otica-Portable.exe
pause
exit /b 0

:erro
echo.
echo [ERRO] Falha ao gerar o executavel portable. Verifique as mensagens acima.
pause
exit /b 1
