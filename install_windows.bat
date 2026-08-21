@echo off
setlocal
cd /d "%~dp0"
echo =============================================
echo INSTALL DASHBOARD STORY SINGKAWANG - FLASK
echo =============================================
python --version
if errorlevel 1 (
  echo.
  echo Python tidak ditemukan. Install Python 3.11+ dan centang Add Python to PATH.
  pause
  exit /b 1
)
if not exist venv (
  echo Membuat virtual environment...
  python -m venv venv
)
call venv\Scripts\activate.bat
echo Menginstall library...
python -m pip install --upgrade pip
pip install -r requirements.txt
if errorlevel 1 (
  echo Instalasi gagal. Periksa koneksi internet dan pesan error di atas.
  pause
  exit /b 1
)
echo.
echo Instalasi selesai. Jalankan run_windows.bat
pause
