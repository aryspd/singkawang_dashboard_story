@echo off
setlocal
cd /d "%~dp0"
if not exist venv\Scripts\activate.bat (
  echo Virtual environment belum ada.
  echo Jalankan install_windows.bat terlebih dahulu.
  pause
  exit /b 1
)
call venv\Scripts\activate.bat
start "" http://127.0.0.1:5000
python app.py
pause
