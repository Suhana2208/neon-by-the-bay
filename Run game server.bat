@echo off
rem Double-click to run the Python game server on this computer (multiplayer through your own server).
cd /d "%~dp0backend"
if not exist ".venv\Scripts\python.exe" (
  echo First time: setting up Python for the server...
  python -m venv .venv
  .venv\Scripts\python -m pip install -r requirements.txt
)
echo.
echo  Game server running. Open the game with your own server:
echo    https://suhana2208.github.io/neon-by-the-bay/?server=ws://localhost:8000
echo  AI shopkeepers: install Ollama (ollama.com), then once: ollama pull qwen2.5:3b  and  ollama pull nomic-embed-text
echo  Close this window to stop the server.
echo.
.venv\Scripts\python -m uvicorn app.main:app --port 8000
pause
