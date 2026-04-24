@echo off
title GST ITC Reconciliation v3

echo.
echo  ============================================
echo    GST ITC Reconciliation Tool  v3
echo  ============================================
echo.

:: pushd handles both local AND UNC network paths automatically
pushd "%~dp0"
if errorlevel 1 (
    echo  ERROR: Could not access the tool folder.
    echo  Path: %~dp0
    pause
    exit /b 1
)

:: Check Node.js
where node >nul 2>&1
if errorlevel 1 (
    echo  ERROR: Node.js is not installed.
    echo.
    echo  Download and install from: https://nodejs.org
    echo  Then run this file again.
    echo.
    pause
    popd
    exit /b 1
)

:: Install dependencies if missing
if not exist "node_modules\" (
    echo  First-time setup: installing dependencies...
    echo  This may take a minute, please wait.
    echo.
    call npm install
    if errorlevel 1 (
        echo.
        echo  ERROR: npm install failed. Check internet connection.
        pause
        popd
        exit /b 1
    )
    echo.
    echo  Done! Starting app...
    echo.
)

:: Kill any old instance on port 8091
for /f "tokens=5" %%a in ('netstat -aon 2^>nul ^| findstr ":8091 "') do (
    taskkill /PID %%a /F >nul 2>&1
)

:: Open browser after 3 seconds (gives server time to start)
start "" /B cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:8091"

echo  Starting server...
echo.
echo  ============================================
echo   Once browser opens, use: http://localhost:8091
echo   Close this window to STOP the server.
echo  ============================================
echo.

:: This line keeps the window open AND runs the server
node server.js

popd
