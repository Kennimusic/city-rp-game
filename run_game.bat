@echo off
setlocal EnableExtensions
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 goto no_node
where npm >nul 2>&1
if errorlevel 1 goto no_npm

if not exist "node_modules\express\package.json" goto install_deps
if not exist "node_modules\ws\package.json" goto install_deps
if not exist "node_modules\better-sqlite3\package.json" goto install_deps
if not exist "node_modules\three\package.json" goto install_deps
goto choose_port

:install_deps
echo Installing game packages. This may take a few minutes...
call npm install --no-audit --no-fund
if errorlevel 1 goto install_failed

:choose_port
set "PORT=3000"
:find_port
netstat -ano | findstr /R /C:":%PORT% .*LISTENING" >nul
if errorlevel 1 goto port_ready
set /a PORT+=1
if %PORT% LEQ 3020 goto find_port
goto no_port

:port_ready
call npm run check
if errorlevel 1 goto check_failed
call npm test
if errorlevel 1 goto test_failed

echo Starting CITY RP 3D server on port %PORT%...
start "CITY RP SERVER" /D "%~dp0" cmd.exe /k "set PORT=%PORT%&& npm start"
timeout /t 3 /nobreak >nul
start "" "http://localhost:%PORT%"
echo.
echo The game should open in your browser.
echo Keep the CITY RP SERVER window open while playing.
echo Friends can connect to http://YOUR_HOST_IP:%PORT%
echo.
pause
exit /b 0

:no_node
echo Node.js was not found.
echo Install the LTS version from https://nodejs.org/en/download/
echo During setup, keep the option to add Node.js to PATH enabled.
echo Then close this window and run run_game.bat again.
pause
exit /b 1

:no_npm
echo npm was not found. Reinstall Node.js LTS from https://nodejs.org/en/download/
pause
exit /b 1

:install_failed
echo.
echo Package installation failed. Check your Internet connection and try again.
pause
exit /b 1

:check_failed
echo The project check failed. Please send a screenshot of this window.
pause
exit /b 1

:test_failed
echo Automated game tests failed. Please send a screenshot of this window.
pause
exit /b 1

:no_port
echo No free port found between 3000 and 3020.
echo Close another local server and try again.
pause
exit /b 1
