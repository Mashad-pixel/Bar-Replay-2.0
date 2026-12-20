@echo off
setlocal enabledelayedexpansion

set "FROM_DATE=%~1"
if "%FROM_DATE%"=="" set "FROM_DATE=2023-12-19"
set "TO_DATE=%~2"
if "%TO_DATE%"=="" set "TO_DATE=2026-12-19"
set "PRICE_TYPE=%~3"
if "%PRICE_TYPE%"=="" set "PRICE_TYPE=bid"

set "SCRIPT_DIR=%~dp0"
set "ROOT_DIR=%SCRIPT_DIR%.."
set "CACHE_DIR=%ROOT_DIR%\data\.dukascopy-cache"
if not exist "%CACHE_DIR%" mkdir "%CACHE_DIR%"

echo [ReplayDesk] Sequential Dukascopy 1m Downloader (Windows, 8 GB RAM safe, resumable cache)
echo Window: %FROM_DATE% -^> %TO_DATE% ^| Price type: %PRICE_TYPE%
echo NOTE: USD/INR is skipped; it requires a separately verified provider.

call :dl forex EURUSD eurusd
call :dl forex GBPUSD gbpusd
call :dl forex USDJPY usdjpy
call :dl forex AUDUSD audusd
call :dl forex USDCHF usdchf
call :dl forex NZDUSD nzdusd
call :dl metals XAUUSD xauusd
call :dl metals XAGUSD xagusd
call :dl commodities USOIL lightcmdusd

echo.
echo [SKIPPED] USD/INR requires a separately verified historical data provider.
echo Next step: python scripts\process_historical_data.py
exit /b 0

:dl
set "CAT=%~1"
set "SYM=%~2"
set "ID=%~3"
set "OUT=%ROOT_DIR%\data\raw\%CAT%\%SYM%"
if not exist "%OUT%" mkdir "%OUT%"
echo.
echo ^>^>^> Downloading %SYM% (%ID%) sequentially...
npx --yes dukascopy-node -i %ID% -from %FROM_DATE% -to %TO_DATE% -t m1 -p %PRICE_TYPE% -f csv -v -r 3 -bp 1000 -fr -ch -chpath "%CACHE_DIR%" -dir "%OUT%"
if errorlevel 1 echo [WARN] Download failed or incomplete for %SYM% (%ID%). Re-run to resume from cache.
exit /b 0
