@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
where node >nul 2>nul
if errorlevel 1 (
  echo Cần cài Node.js 22 trở lên, sau đó mở lại tệp này.
  pause
  popd
  exit /b 1
)
node build.mjs
if errorlevel 1 (
  pause
  popd
  exit /b 1
)
node local.mjs
if errorlevel 1 pause
popd
