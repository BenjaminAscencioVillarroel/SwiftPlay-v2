# Posibles mejoras e ideas futuras

> **AVISO PARA ASISTENTES DE IA Y DESARROLLADORES:**
> Este archivo es **únicamente un banco de ideas opcionales** para no olvidarlas (a diferencia de [`TICKETS.md`](../TICKETS.md), que contiene tareas confirmadas para ejecutar).
> **NO implementes ninguna idea de este documento sin una instrucción explícita del usuario.**

---

## Audio y YouTube Music

- **Modo aleatorio (Shuffle) y repetir lista completa en YT Music**
  Añadir botones de modo aleatorio (shuffle) y repetir toda la cola en la barra o controles del reproductor. Complementaría el botón *Bucle* (repetir canción actual), el reordenamiento manual por arrastre y *Reproducir a continuación*.

- **Windows Media Controls nativos (SMTC)**
  Conectar el reproductor con el overlay multimedia nativo de Windows 11 para mostrar carátula, título y artista en la bandeja rápida y pantalla de bloqueo. Permitir además controlar Play/Pausa, Siguiente y Anterior con las teclas multimedia físicas de teclados y audífonos.

- **Ecualizador ligero y normalizador (Web Audio API)**
  Ofrecer presets simples de audio (*Normal*, *Bass Boost*, *Vocal*, *Noche*, *Nightcore*, *Slowed*, *Reverb*, *etc*) y nivelación básica de volumen directamente sobre el elemento `<audio>`. Al usar APIs nativas del navegador (`BiquadFilterNode`), no añade dependencias externas ni consumo notable de RAM.

---

## WatchParty

---

## Comodidad y rendimiento

- **Paleta rápida de comandos (`Ctrl+K`)**
  Buscador flotante universal para saltar entre módulos, abrir favoritos o marcadores web y ejecutar acciones rápidas desde el teclado. Reduce clics repetitivos cuando la aplicación ya está llena de atajos y vistas.

- **Exportar e importar configuración**
  Permitir guardar y restaurar `state.json` (favoritos, marcadores web, temas y atajos) en un archivo `.json` portable. Útil para respaldos rápidos o al formatear y cambiar de PC. O si es posible ver el tema de guardar la configuración en la cuenta del WatchParty.

---

## Arquitectura interna

- **Extraer `AudioDeck` y `VideoDeck` de `ui/app.js`**
  Separar el motor de reproducción de audio y video en módulos propios (`ui/decks/audio_controller.js` y `ui/decks/video_controller.js`). Dejaría `ui/app.js` más liviano y simétrico con el resto de los controladores en `ui/modules/`.
