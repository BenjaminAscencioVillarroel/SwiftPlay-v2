@echo off
setlocal
cd /d "%~dp0"
set "SILENT_MODE=0"
if /I "%~1"=="--silent" set "SILENT_MODE=1"

echo Preparando y actualizando SwiftPlay v2 en:
echo %CD%
echo.

taskkill /F /IM swiftplay-v2.exe >nul 2>&1
timeout /t 1 /nobreak >nul

if exist "src-tauri\target\release\swiftplay-v2.next.exe" (
    echo Aplicando actualizacion preparada...
    move /Y "src-tauri\target\release\swiftplay-v2.next.exe" "src-tauri\target\release\swiftplay-v2.exe" >nul
    if not errorlevel 1 (
        powershell -NoProfile -ExecutionPolicy Bypass -File "install_windows_v2.ps1" >nul 2>&1
        start "" /D "%CD%\src-tauri\target\release" "%CD%\src-tauri\target\release\swiftplay-v2.exe"
        exit /b 0
    )
)

if exist ".git" (
    where git >nul 2>&1
    if not errorlevel 1 (
        set "DIRTY_TREE="
        for /f "delims=" %%i in ('git status --porcelain 2^>nul') do set "DIRTY_TREE=1"
        if defined DIRTY_TREE (
            echo [Aviso] Hay cambios locales sin guardar; omitiendo git pull.
        ) else (
            echo Descargando ultimas actualizaciones desde GitHub...
            git pull --ff-only
            if errorlevel 1 echo [Aviso] No se pudo completar git pull; continuando con la version local...
        )
        echo.
    )
)

set "PATH=%USERPROFILE%\.cargo\bin;%LOCALAPPDATA%\Microsoft\WinGet\Links;%PATH%"

where cargo >nul 2>&1
if errorlevel 1 (
    echo Instalando compilador nativo ^(Rust + MinGW^)...
    where winget >nul 2>&1
    if errorlevel 1 (
        echo [Error] No se encontro cargo ni winget. Instala Rust desde https://rustup.rs/ y vuelve a intentar.
        pause
        exit /b 1
    )
    winget install -e --id Rustlang.Rustup --accept-package-agreements --accept-source-agreements
    winget install -e --id MartinStorsjo.LLVM-MinGW.UCRT --accept-package-agreements --accept-source-agreements
)

for /f "delims=" %%p in ('powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine')"') do set "PATH=%USERPROFILE%\.cargo\bin;%%p"

rustup toolchain list | findstr /C:"x86_64-pc-windows-gnullvm" >nul 2>&1
if errorlevel 1 (
    echo Configurando toolchain Windows nativo...
    rustup toolchain install stable-x86_64-pc-windows-gnullvm --profile minimal
    rustup default stable-x86_64-pc-windows-gnullvm
) else (
    rustup default stable-x86_64-pc-windows-gnullvm >nul 2>&1
)

echo Compilando SwiftPlay v2 ^(sin consola y optimizado^)...
set "SP_CARGO_TARGET=%LOCALAPPDATA%\SwiftPlay-v2\cargo_target"
if not exist "%SP_CARGO_TARGET%" mkdir "%SP_CARGO_TARGET%" >nul 2>&1
cargo build --release --manifest-path "src-tauri\Cargo.toml" --target-dir "%SP_CARGO_TARGET%"
if errorlevel 1 (
    echo.
    echo [Error] Fallo la compilacion de SwiftPlay v2.
    if "%SILENT_MODE%"=="0" pause
    exit /b 1
)

if not exist "src-tauri\target\release" mkdir "src-tauri\target\release" >nul 2>&1
copy /Y "%SP_CARGO_TARGET%\release\swiftplay-v2.exe" "src-tauri\target\release\swiftplay-v2.exe" >nul
if exist "%SP_CARGO_TARGET%\release\WebView2Loader.dll" (
    copy /Y "%SP_CARGO_TARGET%\release\WebView2Loader.dll" "src-tauri\target\release\WebView2Loader.dll" >nul
) else (
    for /f "delims=" %%d in ('dir /b /s "%SP_CARGO_TARGET%\release\build\WebView2Loader.dll" 2^>nul') do (
        echo %%d | findstr /I "x64" >nul && copy /Y "%%d" "src-tauri\target\release\WebView2Loader.dll" >nul
    )
)

powershell -NoProfile -ExecutionPolicy Bypass -File "install_windows_v2.ps1"
if errorlevel 1 (
    echo.
    echo [Error] No se pudieron actualizar los accesos directos e iconos de Windows.
    if "%SILENT_MODE%"=="0" pause
    exit /b 1
)

echo.
echo Listo! SwiftPlay v2 preparado y actualizado. Abriendo aplicacion...
start "" /D "%CD%\src-tauri\target\release" "%CD%\src-tauri\target\release\swiftplay-v2.exe"
exit /b 0
