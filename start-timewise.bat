@echo off
REM =========================================================
REM  TimeWise — LOF Internal Timesheet System
REM  Database: PostgreSQL (lof_internal -> timesheet schema)
REM =========================================================
COLOR 0A
title TimeWise - Starting...

echo.
echo  ████████╗██╗███╗   ███╗███████╗██╗    ██╗██╗███████╗███████╗
echo  ╚══██╔══╝██║████╗ ████║██╔════╝██║    ██║██║██╔════╝██╔════╝
echo     ██║   ██║██╔████╔██║█████╗  ██║ █╗ ██║██║███████╗█████╗
echo     ██║   ██║██║╚██╔╝██║██╔══╝  ██║███╗██║██║╚════██║██╔══╝
echo     ██║   ██║██║ ╚═╝ ██║███████╗╚███╔███╔╝██║███████║███████╗
echo     ╚═╝   ╚═╝╚═╝     ╚═╝╚══════╝ ╚══╝╚══╝ ╚═╝╚══════╝╚══════╝
echo.
echo         Time Management System - Powered by LOF Internal Platform
echo ====================================================================
echo.

cd /d "%~dp0"

REM -- [1/5] Node.js ------------------------------------------------------------
echo [1/5] Checking Node.js...
node --version >nul 2>&1
if %errorlevel% neq 0 (
    COLOR 0C
    echo [ERROR] Node.js is not installed. Download from https://nodejs.org
    pause & exit /b 1
)
echo [OK] Node.js installed:
node --version
echo.

REM -- [2/5] Dependencies -------------------------------------------------------
echo [2/5] Checking dependencies...
if not exist "node_modules\" (
    COLOR 0E
    echo [INFO] Installing npm packages - this may take a few minutes...
    call npm install
    if %errorlevel% neq 0 ( echo [ERROR] npm install failed & pause & exit /b 1 )
    echo [OK] Dependencies installed.
) else (
    echo [OK] node_modules found.
)
echo.

REM -- [3/5] Environment --------------------------------------------------------
echo [3/5] Checking .env.local...
if not exist ".env.local" (
    COLOR 0C
    echo [ERROR] .env.local not found!
    echo.
    echo Please create .env.local with at minimum:
    echo   DATABASE_URL=postgresql://postgres:Lof%%40123@localhost:5432/lof_internal
    echo   JWT_SECRET=your-secret-here
    echo   NEXT_PUBLIC_PORTAL_URL=http://localhost:3001
    echo   NEXT_PUBLIC_LOF_API_URL=http://localhost:8000
    pause & exit /b 1
)
echo [OK] .env.local found.
echo.

REM -- [4/5] Prisma - sync PostgreSQL schema ------------------------------------
echo [4/5] Syncing PostgreSQL schema via Prisma...

REM Kill any leftover node processes holding the Prisma DLL lock
for /f "tokens=5" %%a in ('netstat -aon ^| find ":9002 " ^| find "LISTENING" 2^>nul') do (
    taskkill /f /pid %%a >nul 2>&1
)
REM Brief pause so the OS releases file locks
timeout /t 2 /nobreak >nul

REM Read DATABASE_URL from .env.local and export it for Prisma CLI
REM (Prisma CLI reads .env, not .env.local — we set it explicitly here)
for /f "tokens=1,* delims==" %%A in ('findstr /i "^DATABASE_URL=" .env.local') do set DATABASE_URL=%%B

if "%DATABASE_URL%"=="" (
    COLOR 0C
    echo [ERROR] DATABASE_URL not found in .env.local
    echo         Add: DATABASE_URL=postgresql://postgres:Lof%%40123@localhost:5432/lof_internal
    pause & exit /b 1
)

call npx prisma generate --no-hints >nul 2>&1
call npx prisma db push --accept-data-loss >nul 2>&1
if %errorlevel% neq 0 (
    COLOR 0E
    echo [WARN] Prisma db push reported an issue.
    echo        Ensure PostgreSQL is running and lof_internal database exists.
    echo        Continuing — if tables already exist this is safe to ignore.
) else (
    echo [OK] Database schema synced successfully.
)
echo.

REM -- [5/5] Start server -------------------------------------------------------
echo [5/5] Starting TimeWise server...
echo.
echo  Access Points:
echo    LOF Portal:     http://localhost:3001
echo    TimeWise App:   http://localhost:9002/timesheet
echo    Health Check:   http://localhost:9002/timesheet/api/health/db
echo.
echo  Press Ctrl+C to stop the server
echo ====================================================================
echo.

REM Kill any remaining process on port 9002
for /f "tokens=5" %%a in ('netstat -aon ^| find ":9002 " ^| find "LISTENING" 2^>nul') do (
    taskkill /f /pid %%a >nul 2>&1
)

REM Open browser after 8 seconds (give server time to compile)
start "" cmd /c "timeout /t 8 /nobreak >nul && start http://localhost:9002/timesheet"

title TimeWise - Running on http://localhost:9002
call npm run dev

COLOR 0E
echo.
echo ====================================================================
echo TimeWise has stopped.
echo.
echo If you encountered errors:
echo   1. Ensure PostgreSQL is running (lof_internal database exists)
echo   2. Check DATABASE_URL in .env.local
echo   3. Run manually: npx prisma db push
echo   4. Run manually: npm install
echo.
echo Press any key to exit...
pause >nul
