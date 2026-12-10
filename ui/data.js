window.SP = window.SP || {};

window.SP.THEMES = [
  {
    id: "matte_silver",
    name: "Grafito Plata",
    base: "#0B0C0E",
    surface1: "#121418",
    surface2: "#1A1E26",
    border: "#262B36",
    text: "#F1F3F6",
    text2: "#9299A8",
    accent: "#CFD5DF",
    accentText: "#0B0C0E",
    activeBg: "#2D3647",
  },
  {
    id: "obsidian_indigo",
    name: "Obsidiana Índigo",
    base: "#0D0F14",
    surface1: "#151821",
    surface2: "#1E2330",
    border: "#2B3245",
    text: "#F3F5F8",
    text2: "#9AA4BA",
    accent: "#6366F1",
    accentText: "#FFFFFF",
    activeBg: "#252B48",
  },
  {
    id: "carbon_emerald",
    name: "Carbón Esmeralda",
    base: "#0E1212",
    surface1: "#141A1A",
    surface2: "#1C2424",
    border: "#283535",
    text: "#F2F7F6",
    text2: "#8FA8A3",
    accent: "#34D399",
    accentText: "#0B0C0E",
    activeBg: "#19352E",
  },
  {
    id: "paper_cobalt",
    name: "Papel Cobalto",
    base: "#F5F2EB",
    surface1: "#EAE5DB",
    surface2: "#DFD9CE",
    border: "#C9C2B5",
    text: "#111827",
    text2: "#4B5563",
    accent: "#2563EB",
    accentText: "#FFFFFF",
    activeBg: "#D6E2FA",
  },
];

window.SP.PLATFORMS = [
  { id: "youtube", label: "YouTube", color: "#FF0033", inRotation: true },
  { id: "ytmusic", label: "YT Music", color: "#FF0033", inRotation: true },
  { id: "twitch", label: "Twitch", color: "#9146FF", inRotation: true },
  { id: "kick", label: "Kick", color: "#53FC18", inRotation: true },
  { id: "discord", label: "Discord", color: "#5865F2", inRotation: true },
  { id: "gemini", label: "Gemini", color: "#4E8CFF", inRotation: true },
  { id: "web", label: "Web", color: "#38BDF8", inRotation: true },
  { id: "watchparty", label: "WatchParty", color: null, inRotation: true },
];

window.SP.ANIM_SPEEDS = [0.5, 0.75, 1.0, 1.5, 2.0];

window.SP.VIDEO_PAGES = [
  [
    { id: "yt1", kind: "video", title: "Cómo optimizar tu PC sin perder calidad visual", author: "TechLatino", meta: "142K vistas · hace 2 días", dur: "14:22", bg: "#1E293B" },
    { id: "yt2", kind: "video", title: "Resumen completo del torneo mundial — Finales", author: "Esports Hub", meta: "89K vistas · hace 5 horas", dur: "22:10", bg: "#292524" },
    { id: "yt3", kind: "video", title: "Música Lofi para programar sin distracciones", author: "Chill Beats", meta: "EN VIVO", dur: "EN VIVO", bg: "#1E1B4B", live: true },
    { id: "yt4", kind: "video", title: "Probando periféricos minimalistas 2026", author: "SetupLab", meta: "54K vistas · hace 1 día", dur: "11:05", bg: "#172554" },
    { id: "yt5", kind: "video", title: "Guía definitiva de audio limpio y micrófonos", author: "AudioPro", meta: "31K vistas · hace 4 días", dur: "18:40", bg: "#14532D" },
    { id: "yt6", kind: "video", title: "Top 10 juegos indie que sorprendieron este mes", author: "PixelReview", meta: "210K vistas · hace 3 días", dur: "16:15", bg: "#3B0764" },
    { id: "yt7", kind: "video", title: "Diseño minimalista: por qué menos es más", author: "UX Español", meta: "19K vistas · hace 6 días", dur: "09:48", bg: "#3F1D2B" },
    { id: "yt8", kind: "video", title: "Análisis de rendimiento nativo en Windows 11", author: "CoreBench", meta: "63K vistas · hace 1 semana", dur: "15:30", bg: "#0F172A" },
    { id: "yt9", kind: "video", title: "Construyendo interfaces fluidas a 60fps", author: "DevCraft", meta: "44K vistas · hace 3 días", dur: "12:55", bg: "#1E293B" },
    { id: "yt10", kind: "video", title: "Los mejores monitores OLED del año", author: "HardwareX", meta: "120K vistas · hace 5 días", dur: "17:08", bg: "#312E81" },
    { id: "yt11", kind: "video", title: "Historia detrás de los motores de videojuegos", author: "RetroCode", meta: "76K vistas · hace 2 semanas", dur: "24:19", bg: "#1F2937" },
    { id: "yt12", kind: "video", title: "Tutorial rápido de iluminación y color sólido", author: "StudioArt", meta: "28K vistas · hace 4 días", dur: "10:12", bg: "#064E3B" },
  ],
  [
    { id: "yt13", kind: "video", title: "Página 2 — Configurando escritorio minimalista", author: "DeskTour", meta: "95K vistas · hace 1 día", dur: "13:04", bg: "#3B0764" },
    { id: "yt14", kind: "video", title: "Página 2 — Comparativa de codecs AV1 vs H264", author: "MediaLab", meta: "38K vistas · hace 3 días", dur: "19:22", bg: "#1E3A8A" },
    { id: "yt15", kind: "video", title: "Página 2 — Sesión nocturna synthwave en vivo", author: "NeonWave", meta: "EN VIVO", dur: "EN VIVO", bg: "#4C1D95", live: true },
    { id: "yt16", kind: "video", title: "Página 2 — Teclados custom silenciosos paso a paso", author: "KeyLab", meta: "67K vistas · hace 6 días", dur: "15:40", bg: "#14532D" },
    { id: "yt17", kind: "video", title: "Página 2 — Secretos de latencia baja en streaming", author: "NetStream", meta: "41K vistas · hace 2 días", dur: "11:33", bg: "#1F2937" },
    { id: "yt18", kind: "video", title: "Página 2 — Review honesto tras 6 meses de uso", author: "TechCheck", meta: "108K vistas · hace 5 días", dur: "14:51", bg: "#3F1D2B" },
    { id: "yt19", kind: "video", title: "Página 2 — Cómo organizar tus flujos diarios", author: "FocusLab", meta: "23K vistas · hace 1 semana", dur: "08:45", bg: "#1E293B" },
    { id: "yt20", kind: "video", title: "Página 2 — Documental corto: arquitectura de GPU", author: "SiliconES", meta: "184K vistas · hace 4 días", dur: "27:10", bg: "#0F172A" },
    { id: "yt21", kind: "video", title: "Página 2 — Audio espacial explicado fácil", author: "SoundWave", meta: "52K vistas · hace 3 días", dur: "12:18", bg: "#172554" },
    { id: "yt22", kind: "video", title: "Página 2 — Compilación de partidas épicas", author: "ArenaClips", meta: "310K vistas · hace 2 días", dur: "20:05", bg: "#292524" },
    { id: "yt23", kind: "video", title: "Página 2 — Por qué el contraste sólido cansa menos", author: "ColorLab", meta: "34K vistas · hace 5 días", dur: "09:12", bg: "#064E3B" },
    { id: "yt24", kind: "video", title: "Página 2 — Resumen semanal de tecnología", author: "ByteNews", meta: "79K vistas · hace 1 día", dur: "16:28", bg: "#312E81" },
  ],
  [
    { id: "yt25", kind: "video", title: "Página 3 — Lo mejor en animaciones web nativas", author: "MotionLab", meta: "61K vistas · hace 2 días", dur: "11:44", bg: "#1E293B" },
    { id: "yt26", kind: "video", title: "Página 3 — Rust en escritorio: guía visual rápida", author: "SystemsES", meta: "48K vistas · hace 4 días", dur: "18:02", bg: "#3B0764" },
    { id: "yt27", kind: "video", title: "Página 3 — Música ambiental para concentrarse", author: "DeepFocus", meta: "EN VIVO", dur: "EN VIVO", bg: "#14532D", live: true },
    { id: "yt28", kind: "video", title: "Página 3 — Trucos de cámara rápida y edición", author: "FilmCraft", meta: "92K vistas · hace 3 días", dur: "13:50", bg: "#3F1D2B" },
    { id: "yt29", kind: "video", title: "Página 3 — Probando micrófonos dinámicos USB", author: "MicCheck", meta: "37K vistas · hace 6 días", dur: "10:36", bg: "#1F2937" },
    { id: "yt30", kind: "video", title: "Página 3 — Top 5 juegos cooperativos para amigos", author: "CoopZone", meta: "155K vistas · hace 2 días", dur: "15:19", bg: "#172554" },
    { id: "yt31", kind: "video", title: "Página 3 — Cómo reducir ruido de fondo con IA", author: "CleanMic", meta: "29K vistas · hace 5 días", dur: "09:24", bg: "#064E3B" },
    { id: "yt32", kind: "video", title: "Página 3 — Benchmarks reales de memorias DDR5", author: "OverClock", meta: "84K vistas · hace 1 semana", dur: "17:45", bg: "#292524" },
    { id: "yt33", kind: "video", title: "Página 3 — Diseño de íconos vectoriales nítidos", author: "VectorPro", meta: "22K vistas · hace 4 días", dur: "12:08", bg: "#312E81" },
    { id: "yt34", kind: "video", title: "Página 3 — Final de campeonato internacional", author: "ProLeague", meta: "420K vistas · hace 1 día", dur: "29:15", bg: "#0F172A" },
    { id: "yt35", kind: "video", title: "Página 3 — Ajustes ideales para pantalla 144Hz", author: "DisplayLab", meta: "71K vistas · hace 3 días", dur: "10:52", bg: "#1E3A8A" },
    { id: "yt36", kind: "video", title: "Página 3 — Resumen mensual de lanzamientos", author: "PlayDigest", meta: "112K vistas · hace 2 días", dur: "21:00", bg: "#4C1D95" },
  ],
];

window.SP.MUSIC_SHELVES = [
  {
    title: "Volver a escuchar",
    items: [
      { id: "m1", kind: "music", title: "Alone (slowed and reverb)", author: "Alan Walker · Eargasm", dur: "2:58", bg: "#312E81" },
      { id: "m2", kind: "music", title: "Die Young", author: "Ke$ha", dur: "3:32", bg: "#7C2D12" },
      { id: "m3", kind: "music", title: "Paparazzi", author: "Lady Gaga", dur: "3:29", bg: "#1E3A8A" },
      { id: "m4", kind: "music", title: "Midnight City", author: "M83", dur: "4:03", bg: "#4C1D95" },
      { id: "m5", kind: "music", title: "Digital Love", author: "Daft Punk", dur: "4:58", bg: "#0F766E" },
      { id: "m6", kind: "music", title: "Resonance", author: "HOME", dur: "3:32", bg: "#581C87" },
      { id: "m7", kind: "music", title: "Nightcall", author: "Kavinsky", dur: "4:18", bg: "#7F1D1D" },
      { id: "m8", kind: "music", title: "Genesis", author: "Justice", dur: "3:54", bg: "#1F2937" },
      { id: "m9", kind: "music", title: "Instant Crush", author: "Daft Punk · Julian Casablancas", dur: "5:37", bg: "#3730A3" },
      { id: "m10", kind: "music", title: "Location", author: "Playboi Carti", dur: "2:48", bg: "#14532D" },
    ],
  },
  {
    title: "Vuelve a escucharlo",
    items: [
      { id: "m11", kind: "music", title: "Just Dance", author: "Lady Gaga · Colby O'Donis", dur: "4:02", bg: "#1E293B" },
      { id: "m12", kind: "music", title: "Mind Control", author: "Waterflame", dur: "3:14", bg: "#064E3B" },
      { id: "m13", kind: "music", title: "Blinding Lights", author: "The Weeknd", dur: "3:20", bg: "#991B1B" },
      { id: "m14", kind: "music", title: "As the World Caves In", author: "Matt Maltese", dur: "3:38", bg: "#3F1D2B" },
      { id: "m15", kind: "music", title: "I Got No Time", author: "The Living Tombstone", dur: "2:55", bg: "#1E1B4B" },
      { id: "m16", kind: "music", title: "My Ordinary Life", author: "The Living Tombstone", dur: "3:50", bg: "#4C1D95" },
      { id: "m17", kind: "music", title: "The Less I Know The Better", author: "Tame Impala", dur: "3:36", bg: "#047857" },
      { id: "m18", kind: "music", title: "Veridis Quo", author: "Daft Punk", dur: "5:45", bg: "#1D4ED8" },
      { id: "m19", kind: "music", title: "After Dark", author: "Mr.Kitty", dur: "4:17", bg: "#312E81" },
      { id: "m20", kind: "music", title: "Memory Reboot", author: "VØJ · Narvent", dur: "3:28", bg: "#111827" },
    ],
  },
  {
    title: "Tu descubrimiento diario",
    items: [
      { id: "m21", kind: "music", title: "Cheap Thrills (slowed + reverb)", author: "Sia", dur: "4:19", bg: "#3B0764" },
      { id: "m22", kind: "music", title: "It Ain't Me (slowed)", author: "Kygo · Selena Gomez", dur: "4:03", bg: "#155E75" },
      { id: "m23", kind: "music", title: "Burn", author: "Ellie Goulding", dur: "3:59", bg: "#78350F" },
      { id: "m24", kind: "music", title: "Disconnected", author: "Pegboard Nerds", dur: "4:01", bg: "#1E293B" },
      { id: "m25", kind: "music", title: "Unity", author: "TheFatRat", dur: "4:09", bg: "#065F46" },
      { id: "m26", kind: "music", title: "Sweater Weather", author: "The Neighbourhood", dur: "4:00", bg: "#292524" },
      { id: "m27", kind: "music", title: "Starboy", author: "The Weeknd", dur: "3:50", bg: "#881337" },
      { id: "m28", kind: "music", title: "Let It Happen", author: "Tame Impala", dur: "7:46", bg: "#4338CA" },
      { id: "m29", kind: "music", title: "Time", author: "Hans Zimmer", dur: "4:35", bg: "#1F2937" },
      { id: "m30", kind: "music", title: "Outro", author: "M83", dur: "4:07", bg: "#312E81" },
    ],
  },
];

window.SP.TWITCH_PAGES = [
  [
    { id: "tw1", kind: "twitch", title: "RANKEDS HASTA RADIANTE · !sorteo", author: "Mixwell", meta: "Valorant · 4.3 K espectadores", viewers: "4.3 K", bg: "#311B4D", live: true, region: "ES" },
    { id: "tw2", kind: "twitch", title: "CHARLANDO CON EL CHAT + REACCIONES", author: "IlloJuan", meta: "Just Chatting · 18.2 K espectadores", viewers: "18.2 K", bg: "#3B1D5E", live: true, region: "ES" },
    { id: "tw3", kind: "twitch", title: "Speedrun Any% sin daños — Intento WR", author: "ElRichMC", meta: "Minecraft · 3.1 K espectadores", viewers: "3.1 K", bg: "#1E293B", live: true, region: "ES" },
    { id: "tw4", kind: "twitch", title: "Música en vivo + producción desde cero", author: "ChicoteBeats", meta: "Music · 1.4 K espectadores", viewers: "1.4 K", bg: "#2E1065", live: true, region: "ES" },
    { id: "tw5", kind: "twitch", title: "Torneo Nocturno Duo con subs", author: "Nissaxter", meta: "League of Legends · 5.8 K espectadores", viewers: "5.8 K", bg: "#1F2937", live: true, region: "ES" },
    { id: "tw6", kind: "twitch", title: "Probando demos nuevas de Steam", author: "Alexelcapo", meta: "Variety · 6.7 K espectadores", viewers: "6.7 K", bg: "#3730A3", live: true, region: "ES" },
    { id: "tw7", kind: "twitch", title: "Coding en directo: creando juego 2D", author: "MoureDev", meta: "Software · 1.9 K espectadores", viewers: "1.9 K", bg: "#0F172A", live: true, region: "ES" },
    { id: "tw8", kind: "twitch", title: "Final Copa — Narración en español", author: "LVPes", meta: "Esports · 12.4 K espectadores", viewers: "12.4 K", bg: "#4C1D95", live: true, region: "ES" },
    { id: "tw9", kind: "twitch", title: "Noche de terror indie con el chat", author: "Zeling", meta: "Horror · 4.1 K espectadores", viewers: "4.1 K", bg: "#2E1065", live: true, region: "ES" },
    { id: "tw10", kind: "twitch", title: "IRL caminando por Tokio de noche", author: "JaponTV", meta: "IRL · 2.6 K espectadores", viewers: "2.6 K", bg: "#311B4D", live: true, region: "ES" },
    { id: "tw11", kind: "twitch", title: "Scrims equipos latam · !bracket", author: "Knekro", meta: "LoL · 9.5 K espectadores", viewers: "9.5 K", bg: "#1E1B4B", live: true, region: "ES" },
    { id: "tw12", kind: "twitch", title: "Especial preguntas y música chill", author: "Reven", meta: "Just Chatting · 3.8 K espectadores", viewers: "3.8 K", bg: "#3B0764", live: true, region: "ES" },
  ],
  [
    { id: "tw13", kind: "twitch", title: "VCT Masters — Watchparty oficial", author: "Tarik", meta: "Valorant · 41.2 K espectadores", viewers: "41.2 K", bg: "#311B4D", live: true, region: "ALL" },
    { id: "tw14", kind: "twitch", title: "Just Chatting + Reacting to trailers", author: "Sodapoppin", meta: "Variety · 14.8 K espectadores", viewers: "14.8 K", bg: "#1E293B", live: true, region: "ALL" },
    { id: "tw15", kind: "twitch", title: "24/7 Chill Synth Radio", author: "LofiGirl", meta: "Music · 8.4 K espectadores", viewers: "8.4 K", bg: "#2E1065", live: true, region: "ALL" },
    { id: "tw16", kind: "twitch", title: "CS2 FPL High Elo Lobby", author: "ohnePixel", meta: "Counter-Strike 2 · 22.1 K espectadores", viewers: "22.1 K", bg: "#1F2937", live: true, region: "ALL" },
    { id: "tw17", kind: "twitch", title: "Building Rust Apps Live", author: "NoBoilerplate", meta: "Software · 1.6 K espectadores", viewers: "1.6 K", bg: "#0F172A", live: true, region: "ALL" },
    { id: "tw18", kind: "twitch", title: "Speedrun Marathon Charity", author: "GDQ", meta: "Games · 19.3 K espectadores", viewers: "19.3 K", bg: "#4C1D95", live: true, region: "ALL" },
    { id: "tw19", kind: "twitch", title: "Ranked Grind to Challenger", author: "Caedrel", meta: "LoL · 28.0 K espectadores", viewers: "28.0 K", bg: "#3730A3", live: true, region: "ALL" },
    { id: "tw20", kind: "twitch", title: "Elden Ring Randomizer No-Hit", author: "Distortion2", meta: "Souls · 7.9 K espectadores", viewers: "7.9 K", bg: "#3B0764", live: true, region: "ALL" },
    { id: "tw21", kind: "twitch", title: "Apex Legends Global Scrims", author: "ImperialHal", meta: "Apex · 15.2 K espectadores", viewers: "15.2 K", bg: "#311B4D", live: true, region: "ALL" },
    { id: "tw22", kind: "twitch", title: "Late Night Piano Requests", author: "PianoLive", meta: "Music · 2.1 K espectadores", viewers: "2.1 K", bg: "#1E1B4B", live: true, region: "ALL" },
    { id: "tw23", kind: "twitch", title: "Chess Bullet Arena vs Viewers", author: "Hikaru", meta: "Chess · 16.4 K espectadores", viewers: "16.4 K", bg: "#1F2937", live: true, region: "ALL" },
    { id: "tw24", kind: "twitch", title: "Digital Illustration Stream", author: "ArtStudio", meta: "Art · 1.1 K espectadores", viewers: "1.1 K", bg: "#2E1065", live: true, region: "ALL" },
  ],
];

window.SP.KICK_PAGES = [
  [
    { id: "kk1", kind: "kick", title: "NOCHE DE IRL EN LA CIUDAD + RETOS", author: "Lonche", meta: "IRL · 9.6 K espectadores", viewers: "9.6 K", bg: "#132A1A", live: true },
    { id: "kk2", kind: "kick", title: "TORNEO MILLONARIO · FINAL EN VIVO", author: "WestCOL", meta: "Just Chatting · 34.1 K espectadores", viewers: "34.1 K", bg: "#0F291E", live: true },
    { id: "kk3", kind: "kick", title: "CS2 FACEIT LVL 10 CON AMIGOS", author: "Kiko", meta: "Counter-Strike 2 · 2.2 K espectadores", viewers: "2.2 K", bg: "#1A2E22", live: true },
    { id: "kk4", kind: "kick", title: "GTA RP — HISTORIA NUEVA HOY", author: "Reborn", meta: "GTA V · 7.4 K espectadores", viewers: "7.4 K", bg: "#14261C", live: true },
    { id: "kk5", kind: "kick", title: "Reaccionando a videos de la comunidad", author: "Spreen", meta: "Variety · 15.0 K espectadores", viewers: "15.0 K", bg: "#172E1E", live: true },
    { id: "kk6", kind: "kick", title: "Partidas privadas con seguidores", author: "elxokas", meta: "WoW · 11.3 K espectadores", viewers: "11.3 K", bg: "#122419", live: true },
    { id: "kk7", kind: "kick", title: "Charla de madrugada + música", author: "Carreraaa", meta: "Just Chatting · 6.1 K espectadores", viewers: "6.1 K", bg: "#1C3023", live: true },
    { id: "kk8", kind: "kick", title: "Reto 24h sin perder partida", author: "Robleis", meta: "Fortnite · 4.9 K espectadores", viewers: "4.9 K", bg: "#15291D", live: true },
    { id: "kk9", kind: "kick", title: "AMANECIMOS CON TODO EL POWER", author: "NaimDarrechi", meta: "Just Chatting · 8.2 K espectadores", viewers: "8.2 K", bg: "#0F291E", live: true },
    { id: "kk10", kind: "kick", title: "SCRIMS VS ELMILLOR (BO3)", author: "Th3Antonio", meta: "LoL · 5.4 K espectadores", viewers: "5.4 K", bg: "#132A1A", live: true },
    { id: "kk11", kind: "kick", title: "ESPECIAL 10 HORAS EN VIVO", author: "AQUINO", meta: "No Asteroids · 6.8 K espectadores", viewers: "6.8 K", bg: "#172E1E", live: true },
    { id: "kk12", kind: "kick", title: "CRYXMAS DIA 3 MODO SHOPPING", author: "Cry", meta: "Just Chatting · 11.3 K espectadores", viewers: "11.3 K", bg: "#14261C", live: true },
  ],
  [
    { id: "kk13", kind: "kick", title: "Global Championship Watchalong", author: "xQc", meta: "Just Chatting · 42.0 K espectadores", viewers: "42.0 K", bg: "#132A1A", live: true },
    { id: "kk14", kind: "kick", title: "IRL Miami Night Drive", author: "N3on", meta: "IRL · 19.4 K espectadores", viewers: "19.4 K", bg: "#0F291E", live: true },
    { id: "kk15", kind: "kick", title: "Late Night Music Mixing", author: "DJPulse", meta: "Music · 3.2 K espectadores", viewers: "3.2 K", bg: "#1A2E22", live: true },
    { id: "kk16", kind: "kick", title: "High Stakes Chess Match", author: "GMChess", meta: "Chess · 4.7 K espectadores", viewers: "4.7 K", bg: "#14261C", live: true },
    { id: "kk17", kind: "kick", title: "GTA RP — Bank Heist Prep", author: "Buddha", meta: "GTA V · 12.1 K espectadores", viewers: "12.1 K", bg: "#172E1E", live: true },
    { id: "kk18", kind: "kick", title: "Sim Racing Endurance Cup", author: "ApexSim", meta: "iRacing · 2.9 K espectadores", viewers: "2.9 K", bg: "#122419", live: true },
    { id: "kk19", kind: "kick", title: "Custom Maps Fortnite Lobby", author: "Clix", meta: "Fortnite · 14.5 K espectadores", viewers: "14.5 K", bg: "#1C3023", live: true },
    { id: "kk20", kind: "kick", title: "Retro Speedruns SNL", author: "RetroKing", meta: "Retro · 1.8 K espectadores", viewers: "1.8 K", bg: "#15291D", live: true },
    { id: "kk21", kind: "kick", title: "Pro Valorant Coaching", author: "Woohoojin", meta: "Valorant · 6.3 K espectadores", viewers: "6.3 K", bg: "#0F291E", live: true },
    { id: "kk22", kind: "kick", title: "Minecraft Hardcore Day 100", author: "Conan", meta: "Minecraft · 4.4 K espectadores", viewers: "4.4 K", bg: "#132A1A", live: true },
    { id: "kk23", kind: "kick", title: "Apex Ranked Predator Push", author: "Sweet", meta: "Apex · 7.0 K espectadores", viewers: "7.0 K", bg: "#172E1E", live: true },
    { id: "kk24", kind: "kick", title: "Q&A + Gaming News", author: "TechKick", meta: "Variety · 2.5 K espectadores", viewers: "2.5 K", bg: "#14261C", live: true },
  ],
];

window.SP.expandShelfTo16 = function (shelf, shelfIdx) {
  const out = shelf.items.slice();
  const bgs = ["#312E81", "#7C2D12", "#1E3A8A", "#4C1D95", "#0F766E", "#581C87", "#7F1D1D", "#1F2937", "#065F46", "#3F1D2B"];
  const titles = [
    "Echoes of Midnight", "Neon Horizon", "Starlight Drive", "Velvet Static",
    "Lost in Stereo", "Crystal Skyline"
  ];
  const artists = ["M83", "Daft Punk", "Kavinsky", "HOME", "The Midnight", "Carpenter Brut"];
  for (let i = 0; out.length < 16; i++) {
    const src = shelf.items[i % shelf.items.length];
    out.push({
      id: `${src.id}_x${shelfIdx}_${i}`,
      kind: "music",
      title: `${titles[i % titles.length]} (${i + 1})`,
      author: artists[(i + shelfIdx) % artists.length],
      dur: src.dur || "3:42",
      bg: bgs[(i + shelfIdx * 3) % bgs.length],
    });
  }
  return { ...shelf, items: out };
};

window.SP.MUSIC_SHELVES_16 = window.SP.MUSIC_SHELVES.map((s, idx) => window.SP.expandShelfTo16(s, idx));

window.SP.expandPageTo24 = function (arr, prefix) {
  if (arr.length >= 24) return arr;
  const extraTitles = [
    "Guía práctica de optimización y fluidez",
    "Sesión nocturna comentada en directo",
    "Lo mejor de la semana — Resumen",
    "Setup minimalista paso a paso",
    "Audio limpio y ecualización en minutos",
    "Partidas destacadas con la comunidad",
    "Comparativa real de rendimiento 2026",
    "Probando novedades recién salidas",
    "Charla técnica y trucos de escritorio",
    "Top momentos épicos del torneo",
    "Música concentrada para trabajar",
    "Especial preguntas y respuestas en vivo",
  ];
  const out = arr.slice();
  for (let i = 0; out.length < 24; i++) {
    const src = arr[i % arr.length];
    out.push({
      ...src,
      id: `${src.id}_${prefix}_${i}`,
      title: `${extraTitles[i % extraTitles.length]} · ${src.author}`,
    });
  }
  return out;
};

window.SP.VIDEO_PAGES_24 = window.SP.VIDEO_PAGES.map((pg, idx) => window.SP.expandPageTo24(pg, `v${idx}`));
window.SP.TWITCH_PAGES_24 = window.SP.TWITCH_PAGES.map((pg, idx) => window.SP.expandPageTo24(pg, `t${idx}`));
window.SP.KICK_PAGES_24 = window.SP.KICK_PAGES.map((pg, idx) => window.SP.expandPageTo24(pg, `k${idx}`));

window.SP.platformIconSvg = function (id, color, size = 20) {
  if (id === "youtube") {
    const inner = color.toUpperCase() === "#FFFFFF" ? "#0B0C0E" : "#FFFFFF";
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="4" fill="${color}"/><polygon points="10,9 16,12 10,15" fill="${inner}"/></svg>`;
  }
  if (id === "ytmusic") {
    const inner = color.toUpperCase() === "#FFFFFF" ? "#0B0C0E" : "#FFFFFF";
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="${color}"/><circle cx="12" cy="12" r="5.5" fill="none" stroke="${inner}" stroke-width="1.6"/><polygon points="10.2,9.1 15.2,12 10.2,14.9" fill="${inner}"/></svg>`;
  }
  if (id === "twitch") {
    const inner = color.toUpperCase() === "#FFFFFF" ? "#0B0C0E" : "#FFFFFF";
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24"><path d="M5 3h16v11l-4 4h-4l-3 3v-3H5V3z" fill="${color}"/><path d="M7 5v10h4v2.5L13.5 15H17l2-2V5H7z" fill="${inner}"/><rect x="11" y="7.5" width="1.8" height="4.5" fill="${color}"/><rect x="15" y="7.5" width="1.8" height="4.5" fill="${color}"/></svg>`;
  }
  if (id === "kick") {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${color}"><rect x="4" y="4" width="4.5" height="16"/><rect x="8.5" y="9.5" width="3" height="5"/><rect x="11.5" y="6.8" width="3.5" height="3.5"/><rect x="15" y="4" width="4.5" height="3.5"/><rect x="11.5" y="13.7" width="3.5" height="3.5"/><rect x="15" y="16.5" width="4.5" height="3.5"/></svg>`;
  }
  if (id === "discord") {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"><path fill="${color}" d="M19.73 4.87a18.2 18.2 0 0 0-4.6-1.44c-.2.36-.42.84-.58 1.22a16.7 16.7 0 0 0-5.1 0c-.16-.38-.39-.86-.59-1.22a18.2 18.2 0 0 0-4.6 1.44C1.36 9.2.57 13.42.96 17.58a18.4 18.4 0 0 0 5.64 2.86c.46-.62.86-1.28 1.21-1.97-.67-.25-1.31-.56-1.92-.92.16-.12.32-.24.47-.37 3.7 1.71 7.72 1.71 11.38 0 .15.13.31.25.47.37-.61.36-1.25.67-1.92.92.35.69.75 1.35 1.21 1.97a18.4 18.4 0 0 0 5.64-2.86c.46-4.82-.79-9-3.41-12.71ZM8.34 15.02c-1.1 0-2-.99-2-2.21s.88-2.22 2-2.22c1.13 0 2.02 1 2 2.22 0 1.22-.88 2.21-2 2.21Zm7.32 0c-1.1 0-2-.99-2-2.21s.88-2.22 2-2.22c1.13 0 2.02 1 2 2.22 0 1.22-.87 2.21-2 2.21Z"/></svg>`;
  }
  if (id === "watchparty") {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2"><circle cx="9" cy="8" r="3"/><path d="M4 19c0-3 2.5-5 5-5s5 2 5 5"/><circle cx="16.5" cy="9.5" r="2.2"/><path d="M14.5 18.5c.4-2.1 2-3.5 4-3.5 1.7 0 3 1.2 3.3 3.5"/></svg>`;
  }
  if (id === "gemini") {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"><path fill="${color}" d="M12 2c.7 5.2 4.8 9.3 10 10-5.2.7-9.3 4.8-10 10-.7-5.2-4.8-9.3-10-10 5.2-.7 9.3-4.8 10-10Z"/></svg>`;
  }
  if (id === "web") {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18"/><path d="M12 3a14 14 0 0 0 0 18"/></svg>`;
  }
  if (id === "tickets") {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="17" rx="2.4"/><path d="M9 3.5h6v2.2a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V3.5z"/><path d="M8.5 11h7"/><path d="M8.5 15h4.5"/></svg>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2"><path d="M4 5h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/></svg>`;
};

window.SP.brandLogoSvg = function (accentColor, bgColor, size = 28, circular = false) {
  const vb = circular ? "0 0 100 100" : "7 7 86 86";
  const bg = circular
    ? `<defs><radialGradient id="spbg" cx="50%" cy="34%" r="65%"><stop offset="0%" stop-color="${accentColor}" stop-opacity="0.16"/><stop offset="100%" stop-color="${bgColor}" stop-opacity="1"/></radialGradient></defs><circle cx="50" cy="50" r="48" fill="${bgColor}"/><circle cx="50" cy="50" r="48" fill="url(#spbg)" stroke="${accentColor}" stroke-opacity="0.34" stroke-width="1.5"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${vb}">
    ${bg}
    <g fill="${accentColor}">
      <path fill-rule="evenodd" d="
        M 50 14
        C 69.5 14, 81.5 26.5, 83.8 49
        C 85.2 52, 90.5 55, 91.5 63.5
        C 92.6 73, 88.5 86.2, 78.2 86.8
        C 73.5 87, 72.5 82, 72.8 74.5
        C 73.2 65, 74.8 52, 76.2 48
        C 75.5 31.5, 65 22.8, 50 22.8
        C 35 22.8, 24.5 31.5, 23.8 48
        C 25.2 52, 26.8 65, 27.2 74.5
        C 27.5 82, 26.5 87, 21.8 86.8
        C 11.5 86.2, 7.4 73, 8.5 63.5
        C 9.5 55, 14.8 52, 16.2 49
        C 18.5 26.5, 30.5 14, 50 14 Z
        M 16.2 58.5 C 19.6 56.8, 22.2 62.5, 22.2 70.2 C 22.2 77.4, 19.4 80.5, 16.8 78.2 C 14 75.6, 12.8 61.2, 16.2 58.5 Z
        M 83.8 58.5 C 87.2 61.2, 86 75.6, 83.2 78.2 C 80.6 80.5, 77.8 77.4, 77.8 70.2 C 77.8 62.5, 80.4 56.8, 83.8 58.5 Z"/>
      <rect x="36.3" y="37" width="6.4" height="36.5" rx="3.2"/>
      <circle cx="39.5" cy="82.8" r="3.3"/>
      <rect x="46.6" y="27.5" width="6.8" height="58" rx="3.4"/>
      <rect x="57.3" y="44" width="6.4" height="28.5" rx="3.2"/>
      <circle cx="60.5" cy="34.8" r="3.3"/>
      <path d="M 26.5 57.5 C 34.5 56.5, 38 53, 50 52.8 C 62 53, 65.5 56.5, 73.5 57.5 C 65.5 58.5, 62 62, 50 62.2 C 38 62, 34.5 58.5, 26.5 57.5 Z"/>
    </g>
  </svg>`;
};
