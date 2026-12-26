<div align="center">
  <img src="frontend/public/icon.svg" alt="Wavelength Logo" width="110" height="110" />
  <h1>Wavelength</h1>
  <p>
    <strong>Tu diario musical social estilo Rate Your Music &amp; Letterboxd — como PWA instalable, rápida y 100% serverless.</strong>
  </p>

  <p>
    <a href="https://wave-length-five.vercel.app">
      <img src="https://img.shields.io/badge/Live_Demo-wave--length--five.vercel.app-0ea5e9?style=for-the-badge&logo=vercel&logoColor=white" alt="Live Demo" />
    </a>
    <img src="https://img.shields.io/badge/React-19-61dafb?style=for-the-badge&logo=react&logoColor=black" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-5.8-3178c6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Supabase-PostgreSQL_%2B_RLS-3ecf8e?style=for-the-badge&logo=supabase&logoColor=black" alt="Supabase" />
    <img src="https://img.shields.io/badge/PWA-Mobile_Ready-6366f1?style=for-the-badge&logo=pwa&logoColor=white" alt="PWA" />
  </p>
</div>

---

## ¿Qué es Wavelength?

**Wavelength** es una aplicación web progresiva (PWA) para descubrir, registrar, puntuar y compartir álbumes musicales. Combina la profundidad de catálogo y subgéneros de **Rate Your Music**, el enfoque visual y social de **Letterboxd**, e integración en tiempo real con **Spotify** — todo diseñado en tema oscuro azul medianoche pensado para sentirse como una app nativa en móvil y escritorio.

🌐 **Pruébala en vivo:** [wave-length-five.vercel.app](https://wave-length-five.vercel.app)

---

## ✨ Funcionalidades principales

### 💿 Diario musical, reseñas y colección
- **Valoración con estrellas deslizables (`0.5★ – 5★`):** gesto continuo táctil y con ratón, vibración háptica en móvil y etiquetas descriptivas.
- **Reseñas completas:** edición en cualquier momento, soporte de **spoilers** plegables, sistema de **Me gusta / Útil**, **respuestas en hilo**, ordenación y filtros por nota.
- **Lista «Por escuchar» (Watchlist):** prioridades del 1 al 4 y gestión rápida desde cualquier portada.
- **Listas personalizadas:** crea colecciones temáticas públicas o privadas con buscador en vivo y explora las de la comunidad.
- **Importación y exportación:** importa tu historial completo desde **Rate Your Music** (CSV o HTML *Print this page*) y exporta toda tu colección a CSV con metadatos completos.

### 🔎 Catálogo en vivo y perfiles de artistas
- **Catálogo real sin claves de pago:** combina **Apple Music / iTunes**, **Deezer** y **MusicBrainz** para portadas HD, tracklists, notas externas y más de **130 subgéneros reales** organizados en árbol jerárquico.
- **Perfiles de artistas dedicados:** Top 3 mejores discos, barra de progreso de tu escucha, discografía separada por formato y edición (*Álbumes de estudio*, *Deluxe/Remasters*, *En directo*, *EPs*, *Singles*, *Recopilatorios*) y corrección de fechas originales vía MusicBrainz.

### 🎧 Integración completa con Spotify
- **OAuth PKCE con tokens cifrados AES-256-GCM** en Supabase.
- **Widget «Escuchando ahora» en directo** (privado o público en tu perfil y en el feed de amigos).
- **Detección inteligente del 70% (±5% → ≥ 65%):** historial acumulado de pistas en Supabase (> 50 canciones, ventana de 14 días) que lanza un pop-up y notificación push para guardar o valorar el álbum que acabas de escuchar.

### 🤝 Comunidad, recomendaciones y estadísticas
- **Feed social y amigos:** sigue a otros usuarios, ve qué están escuchando en directo, recomienda álbumes a amigos y recibe **notificaciones Web Push** nativas en móvil (respuestas, likes, seguidores, recomendaciones y Spotify).
- **Motor «✨ Para ti» (`/recommendations`):** combina tus hábitos recientes (diario + Spotify), discos ≥ 4★, artistas relacionados y joyas de tus subgéneros favoritos.
- **Top 10 Global (`/leaderboard`):** rankings públicos de la comunidad por **álbumes escuchados**, **por género** y **por artista** (con filtros Histórico, 1m, 3m, 6m y 1 año).
- **Estadísticas detalladas del perfil:** actividad mes a mes por género, curva de distribución de notas, top artistas, top subgéneros y evolución por década.

---

## 🛠️ Stack tecnológico

| Capa | Tecnología |
| :--- | :--- |
| **Frontend** | React 19 · TypeScript · Vite 6 (code-splitting por rutas + `manualChunks`) · React Router 7 |
| **Backend Serverless** | Vercel Functions (`frontend/api/`) para proxy musical, Spotify OAuth y Web Push |
| **Base de datos y Auth** | Supabase (PostgreSQL, Row Level Security, Auth, RPCs SQL) |
| **APIs Musicales** | iTunes Search API · Apple Music RSS · Deezer API · MusicBrainz · Spotify Web API |
| **Móvil / PWA** | Web App Manifest · Service Worker (`sw.js`) · Web Push (VAPID) · Base preparada para Capacitor |

---

## 📁 Estructura del proyecto

```text
Wavelength/
├── frontend/
│   ├── api/                  # Vercel Serverless Functions (albums, search, spotify, push)
│   ├── public/               # Iconos PWA, manifest.webmanifest y Service Worker (sw.js)
│   └── src/
│       ├── components/       # UI reutilizable (common, layout, music, social, spotify)
│       ├── context/          # Auth, NowPlaying, SpotifySuggestions, LogModal, etc.
│       ├── pages/            # Rutas lazy-loaded (Home, Search, Profile, Leaderboard, ...)
│       ├── services/
│       │   ├── api.ts        # Barrel principal de API
│       │   └── api/          # 12 módulos por dominio (auth, albums, diary, social, spotify, ...)
│       └── utils/            # Caché, géneros, importación CSV/RYM, push, helpers
├── supabase/
│   └── migrations/           # Migraciones SQL incrementales (0001 → 0012)
├── ROADMAP.md                # Estado del proyecto y próximas mejoras
├── DEPLOYMENT_GUIDE.md       # Guía rápida de despliegue en Vercel + Supabase
└── vercel.json               # Configuración de build y rewrites
```

---

## 🚀 Cómo ejecutarlo en local

### 1. Requisitos previos
- **Node.js 18+** y **npm**
- Una cuenta gratuita en [Supabase](https://supabase.com)

### 2. Clonar e instalar dependencias
```bash
git clone https://github.com/lr-codes/WaveLength.git
cd WaveLength/frontend
npm install
```

### 3. Configurar la base de datos en Supabase
En tu proyecto de **Supabase → SQL Editor**, ejecuta en orden las migraciones de la carpeta [`supabase/migrations/`](supabase/migrations/) (de `0001_init.sql` hasta `0012_spotify_track_plays.sql`).

### 4. Variables de entorno
Crea un archivo `frontend/.env.local` con tus credenciales:

| Variable | Requerida | Descripción |
| :--- | :---: | :--- |
| `VITE_SUPABASE_URL` | ✅ | Project URL de tu proyecto Supabase |
| `VITE_SUPABASE_ANON_KEY` | ✅ | Clave pública `anon` de Supabase |
| `SUPABASE_URL` | ✅ | Project URL (usada por las funciones serverless) |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Clave `service_role` (solo servidor, nunca exponer en cliente) |
| `ENCRYPTION_KEY` | ✅ | Cadena aleatoria de 32 caracteres para cifrar tokens de Spotify |
| `SPOTIFY_CLIENT_ID` | Opcional | Client ID de tu app en Spotify Developer Dashboard |
| `SPOTIFY_CLIENT_SECRET` | Opcional | Client Secret de Spotify |
| `VAPID_PUBLIC_KEY` | Opcional | Clave pública VAPID para notificaciones Web Push |
| `VAPID_PRIVATE_KEY` | Opcional | Clave privada VAPID para notificaciones Web Push |

### 5. Arrancar el servidor de desarrollo
```bash
# Desde la raíz del repositorio
npm run dev

# O con funciones serverless /api en local usando Vercel CLI
npx vercel dev
```

Para compilar a producción:
```bash
npm run build
```

---

## 📱 Instalar como app móvil (PWA)

1. Abre [wave-length-five.vercel.app](https://wave-length-five.vercel.app) en tu teléfono.
2. **Android (Chrome):** Menú `⋮` → **Instalar aplicación**.
3. **iOS (Safari):** Botón **Compartir** → **Añadir a pantalla de inicio**.
4. Una vez instalada, puedes activar las **notificaciones push** desde **Ajustes**.

---

## 🗺️ Roadmap

Puedes consultar todas las funcionalidades completadas y las próximas mejoras planificadas (tarjetas compartibles personalizables, cron automático de Spotify, objetivos de escucha, catálogo profundo y publicación en tiendas móviles) en **[ROADMAP.md](ROADMAP.md)**.

Para el paso a paso completo de despliegue en producción, consulta **[DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)**.
