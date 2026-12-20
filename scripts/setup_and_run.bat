@echo off
setlocal
set "SCRIPT_DIR=%~dp0"
set "ROOT_DIR=%SCRIPT_DIR%.."
cd /d "%ROOT_DIR%"

if not exist ".venv" (
    python -m venv .venv
)
call .venv\Scripts\activate.bat
pip install -r requirements.txt
python -m unittest discover -s tests -v
python "%ROOT_DIR%\scripts\process_historical_data.py" --root "%ROOT_DIR%"

if exist "%ROOT_DIR%\frontend\package.json" (
    cd /d "%ROOT_DIR%\frontend"
    call npm install
    call npm run build
)
cd /d "%ROOT_DIR%"
echo.
echo [ReplayDesk] Starting backend + built React UI on http://127.0.0.1:8000 ...
python run_backend.py
