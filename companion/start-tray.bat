@echo off
cd /d "%~dp0"
if not exist ".venv" (
    echo Setting up Ninety7 Connect Windows Tray Companion...
    python -m venv .venv
    .venv\Scripts\pip install -r tray-deps.txt
)
start "" ".venv\Scripts\pythonw.exe" ninety7_tray.py
