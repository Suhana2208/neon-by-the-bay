@echo off
rem Double-click to play the newest Python lesson (the game lives in the python-game folder).
cd /d "%~dp0python-game"
if not exist "%~dp0.venv\Scripts\python.exe" (
  echo First time: setting up Python for this game...
  python -m venv "%~dp0.venv"
  "%~dp0.venv\Scripts\python" -m pip install -r requirements.txt
)
"%~dp0.venv\Scripts\python" lesson7_graphics.py
if errorlevel 1 pause
