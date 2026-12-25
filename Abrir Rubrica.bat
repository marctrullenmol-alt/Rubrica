@echo off
rem Abre Rubrica en el navegador con un servidor local (todo sigue en tu equipo).
rem Cierra esta ventana para apagarlo.
cd /d "%~dp0rubrica"
echo Rubrica funcionando en http://localhost:8080
echo Cierra esta ventana cuando termines.
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8080"
python -m http.server 8080 --bind 127.0.0.1
