# SwiftPlay v2

Cliente de escritorio nativo para Windows construido con **Rust + Tauri 2 + HTML/CSS**, diseñado para unificar **YouTube**, **YouTube Music**, **Twitch**, **Kick**, **WatchParty**, **Chats privados** y **Discord Web** en una interfaz fluida y cuidada bajo un presupuesto estricto de memoria (**< 1 GB de RAM**).

---

## Estructura del proyecto

- `src-tauri/` — Backend nativo en Rust (gestión de ventana sin bordes, instancia única, bandeja del sistema, iconos adaptativos Win32, monitor de recursos CPU/GPU/RAM por árbol de procesos y comandos Tauri).
- `ui/` — Interfaz web ligera (`index.html`, `styles.css`, `data.js`, `views.js`, `app.js`) con temas dinámicos (Grafito Plata, Obsidiana Índigo, Carbón Esmeralda, Papel Cobalto y color personalizado/sistema).
- `Actualizar_SwiftPlay_v2.bat` — Script todo-en-uno para actualizar desde GitHub (`git pull`), compilar en modo release e instalar/actualizar los accesos directos en Windows.
- `install_windows_v2.ps1` — Crea los accesos directos del Escritorio y Menú Inicio con iconos sincronizados y limpia dependencias locales (`WebView2Loader.dll`).

> Los datos privados de usuario, cachés e iconos generados se almacenan fuera del repositorio en `%LOCALAPPDATA%\SwiftPlay-v2`.

---

## Requisitos en Windows

1. **Windows 10/11** con **Microsoft Edge WebView2** (incluido por defecto en Windows 11).
2. **Rust (`rustup`)** con toolchain `stable-x86_64-pc-windows-gnullvm` + **LLVM-MinGW**.
   *(El script `Actualizar_SwiftPlay_v2.bat` puede instalarlos automáticamente con `winget` si no están presentes).*
3. **Binarios multimedia locales (`bin/`, no incluidos en Git por tamaño):** `libmpv-2.dll`, `ffmpeg.exe` y `ffprobe.exe` se colocan localmente en `bin/` cuando se conecte la reproducción nativa en Fase 1+.

---

## Instalación y compilación rápida

Ejecuta directamente:

```bat
Actualizar_SwiftPlay_v2.bat
```

O compila manualmente desde PowerShell:

```powershell
cargo build --release --manifest-path "src-tauri\Cargo.toml"
powershell -NoProfile -ExecutionPolicy Bypass -File "install_windows_v2.ps1"
```

---

## Estado actual y hoja de ruta

- **Completado (Maquetado Base + Shell Nativo):**
  - Interfaz unificada completa, animaciones optimizadas, modo teatro `[T]`, pantalla completa `[F]` con cápsula flotante auto-ocultable, volumen dinámico con rueda (`1% -> 3% -> 5%`), instancia única, barra de tareas/bandeja y monitor en vivo de **CPU / GPU / RAM física (Working Set) / RAM asignada (Commit)** en la barra lateral.
- **Próximas fases planificadas:**
  - **Fase 0–1:** Almacenamiento local en `%LOCALAPPDATA%\SwiftPlay-v2`, **Twitch y Kick** en vivo (con calidades, favoritos, chat opcional bajo demanda y avisos con sonido suave).
  - **Fase 2:** **YouTube** real (sin Shorts), vista de canales, historial, descripción y comentarios.
  - **Fase 3:** **YouTube Music** real, Radio infinita y Mi música local.
  - **Fase 4:** **Discord Web oficial** embebido bajo demanda (`0 MB` al cerrarlo).
  - **Fase 5:** **WatchParty** y **Chats privados** en tiempo real por código de sala.
