@echo off
setlocal
title Desinstalar SwiftPlay v2

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"

echo ========================================================
echo   DESINSTALADOR DE SWIFTPLAY v2
echo ========================================================
echo.
echo Carpeta: "%APP_DIR%"
echo Esto cerrara SwiftPlay v2 y eliminara sus accesos directos
echo y datos locales (%%LOCALAPPDATA%%\SwiftPlay-v2).
echo.
choice /C SN /N /M "Continuar con la limpieza de SwiftPlay v2? [S/N]: "
if errorlevel 2 goto :cancel

echo.
echo [1/4] Cerrando SwiftPlay v2...
taskkill /F /IM swiftplay-v2.exe /T >nul 2>&1
timeout /t 1 /nobreak >nul

echo [2/4] Eliminando accesos directos de v2...
del /f /q "%USERPROFILE%\Desktop\SwiftPlay v2*.lnk" >nul 2>&1
del /f /q "%PUBLIC%\Desktop\SwiftPlay v2*.lnk" >nul 2>&1
del /f /q "%APPDATA%\Microsoft\Windows\Start Menu\Programs\SwiftPlay v2*.lnk" >nul 2>&1
del /f /q "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\SwiftPlay v2*.lnk" >nul 2>&1
del /f /q "%APPDATA%\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\SwiftPlay v2*.lnk" >nul 2>&1

echo [3/4] Eliminando datos locales (%%LOCALAPPDATA%%\SwiftPlay-v2)...
if exist "%LOCALAPPDATA%\SwiftPlay-v2" rmdir /s /q "%LOCALAPPDATA%\SwiftPlay-v2" >nul 2>&1

echo [4/4] Actualizando cache de iconos de Windows...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class ShRef { [DllImport(\"shell32.dll\")] public static extern void SHChangeNotify(int e, uint f, IntPtr a, IntPtr b); }'; [ShRef]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)" >nul 2>&1

echo.
echo Limpieza del sistema completada.
choice /C SN /N /M "Deseas borrar tambien toda la carpeta SwiftPlay v2 (%APP_DIR%)? [S/N]: "
if errorlevel 2 goto :done

cd /d "%TEMP%"
start "" /b cmd /c "ping -n 3 127.0.0.1 >nul & rmdir /s /q \"%APP_DIR%\""
echo Eliminando carpeta "%APP_DIR%" en 2 segundos...
exit /b 0

:done
echo.
echo SwiftPlay v2 eliminado del sistema (carpeta conservada).
pause
exit /b 0

:cancel
echo.
echo Operacion cancelada.
pause
exit /b 1
