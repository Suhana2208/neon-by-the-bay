@echo off
rem Double-click to play the newest Python lesson.
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo First time: setting up Python for this game...
  python -m venv .venv
  .venv\Scripts\python -m pip install -r requirements.txt
)
.venv\Scripts\python lesson4_alive.py
if errorlevel 1 pause
