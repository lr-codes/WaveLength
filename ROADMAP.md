# 🎵 Wavelength — Roadmap e Ideas de Mejora

Documento vivo con el estado actual del proyecto, las funcionalidades ya completadas y las nuevas ideas pendientes de implementar.

---

## ✅ Configuración de Supabase (Completada)

- [x] [`supabase/migrations/0002_review_likes.sql`](supabase/migrations/0002_review_likes.sql) *(likes / votos útiles en reseñas)*.
- [x] [`supabase/migrations/0003_profile_listening_favorites.sql`](supabase/migrations/0003_profile_listening_favorites.sql) *(estado «Escuchando ahora», privacidad de Spotify en directo y Top 5 favoritos)*.
- [x] [`supabase/migrations/0004_watchlist_priority.sql`](supabase/migrations/0004_watchlist_priority.sql) *(prioridades 1–4 en la lista «Por escuchar»)*.
- [x] [`supabase/migrations/0005_external_ratings.sql`](supabase/migrations/0005_external_ratings.sql) *(caché de «Nota media general» desde MusicBrainz)*.
- [x] Revisado en **Supabase → Authentication → URL Configuration** que **Site URL** apunte a `https://wave-length-five.vercel.app`.

---

## 📊 Resumen de Progreso

| Estado | Significado |
| :---: | :--- |
| ✅ | Completado y funcional |
| 🟡 | Base creada / En progreso (falta completar o pulir) |
| ⬜ | Pendiente de implementar |

---

## ✅ Ya implementado (Base actual)

- [x] **Arquitectura en la nube autosuficiente:** Frontend y funciones Serverless en **Vercel** + Base de datos PostgreSQL, Auth y RLS en **Supabase**.
- [x] **PWA instalable en móvil:** Manifest, iconos, Service Worker y HTTPS automático en Vercel.
- [x] **Diseño tema oscuro estilo Rate Your Music (RYM):** Paleta azul medianoche, estrellas doradas y barra inferior móvil de 5 pestañas (`Inicio`, `Buscar`, `＋ Valorar`, `Listas`, `Perfil`).
- [x] **Catálogo musical en vivo con APIs públicas (sin placeholders):** Rankings reales de Apple Music RSS + Deezer Charts, buscador combinado (iTunes + Deezer + MusicBrainz) y detalle de álbumes con portadas HD y lista de canciones.
- [x] **Autenticación y perfil propio:** Registro con comprobación de `@usuario` en vivo, login, recuperación de contraseña, edición de perfil con subida de foto desde galería/PC, estado «Escuchando ahora» (desde perfil y mini-menú Liquid Glass del botón `＋`), Spotify en directo público opcional, Top 5 favoritos / por género, últimos escuchados, vista «Todos los álbumes» con ordenación/filtros avanzados, diario, listas, watchlist y exportación CSV.
- [x] **Listas personalizadas:** Crear, editar, añadir/quitar álbumes con búsqueda en vivo, privacidad Pública/Privada y explorar listas de la comunidad.
- [x] **Top Global público de la comunidad (`/leaderboard`):** Ranking público de quién ha escuchado más álbumes únicos en total y por cada género musical *(pendiente: Top por artista basado en escuchas de pistas > 50 canciones)*.

---

## 🚀 Ideas pendientes y su progreso

### 1. 🟡 Conectividad completa con Spotify
- **Progreso actual:** Integración completa implementada en código ([`frontend/api/spotify.ts`](frontend/api/spotify.ts), [`SpotifySuggestionsContext.tsx`](frontend/src/context/SpotifySuggestionsContext.tsx), [`SuggestionsBell.tsx`](frontend/src/components/spotify/SuggestionsBell.tsx) y [`Settings.tsx`](frontend/src/pages/Settings.tsx)).
- **Hecho:**
  - [x] Flujo OAuth PKCE con tokens cifrados AES-256-GCM en Supabase.
  - [x] Todos los endpoints en Vercel Serverless: `status`, `login`, `callback`, `now-playing`, `recent`, `top-albums`, `saved-albums`, `suggestions` y acciones (`watchlist`, `accept`, `dismiss`).
  - [x] Resolución automática de álbumes de Spotify a IDs del catálogo público (iTunes/Deezer) con caché en `spotify_album_map`.
  - [x] **Detección del 70% (±5% de margen → desde el 65%, ej. 67%):** pop-up automático flotante en móvil y escritorio para añadir el álbum con 1 clic a **«Escuchar más tarde»** (o valorarlo al momento).
  - [x] App creada en Spotify Developer Dashboard, `SPOTIFY_CLIENT_ID` y `SPOTIFY_CLIENT_SECRET` configurados en Vercel y widget en directo funcionando.
- **Qué falta:**
  - [ ] **Tabla ligera de escuchas de pistas en Supabase (> 50 canciones vista):** guardar las pistas individuales escuchadas en base de datos para ir acumulándolas y:
    - Detectar el 65% de un álbum aunque se escuche repartido en varios días o con más de 50 canciones entre medias (superando el límite de `recently-played?limit=50` de Spotify).
    - Alimentar el **Top Global por Artista** (quién ha escuchado más música de cada artista en la comunidad).

---

### 2. ✅ Estadísticas del perfil por mes, género, año y artista
- **Progreso actual:** Completado ([`ProfileStats.tsx`](frontend/src/components/music/ProfileStats.tsx), [`RatingDistribution.tsx`](frontend/src/components/music/RatingDistribution.tsx), [`index.css`](frontend/src/index.css)).
- **Hecho:**
  - [x] Rediseño completo en paleta azul medianoche / azul cobalto / cian (sin naranja en gráficos).
  - [x] Selector de año y vista interactiva **mes a mes (Ene–Dic)** con desglose de **géneros escuchados cada mes**, nota media mensual y portadas de los discos de ese mes.
  - [x] Ranking de **Top géneros** (normalizados) y **Artistas más escuchados** ordenables por volumen o por mejor nota media.
  - [x] Distribución de notas (`0.5★–5★`) y línea temporal **Por año de escucha** y **Por década de lanzamiento**.

---

### 3. ✅ Perfiles de artistas (Discografía, Top 3, Ediciones y Géneros)
- **Progreso actual:** Completado ([`ArtistProfile.tsx`](frontend/src/pages/ArtistProfile.tsx), [`ArtistDiscography.tsx`](frontend/src/components/music/ArtistDiscography.tsx), [`music.ts`](frontend/api/_lib/music.ts)).
- **Hecho:**
  - [x] Rutas dedicadas `/artist/:id` y `/artist/name/:name` con cabecera propia (foto HD, fans, recuento, **géneros principales clicables**, tu nota media y **barra de progreso de escucha**).
  - [x] Sección destacada con los **Top 3 mejores álbumes del artista** en la parte superior del perfil.
  - [x] **Discografía separada por formato y edición** (*Álbumes de estudio*, *Ediciones Deluxe y Remasters*, *Álbumes en directo*, *EPs*, *Singles*, *Recopilatorios*, *Remixes, BSO y otros*) en orden **cronológico por defecto (primeros primero)** y selector propio por sección.
  - [x] **Coexistencia de álbumes originales con sus ediciones Deluxe / Remaster / Aniversario** y corrección automática de **fechas originales** mediante MusicBrainz (`first-release-date`) para evitar que las reediciones modernas sustituyan la fecha real del disco.
  - [x] Etiquetas de género individuales por álbum y estrellas de valoración en las portadas.

---

### 4. ✅ Página de recomendaciones
- **Progreso actual:** Completado ([`Recommendations.tsx`](frontend/src/pages/Recommendations.tsx), [`music.ts`](frontend/api/_lib/music.ts), [`search.ts`](frontend/api/search.ts), [`api.ts`](frontend/src/services/api.ts)).
- **Hecho:**
  - [x] Nueva página dedicada `/recommendations` accesible desde la barra superior (*«✨ Para ti»*) y desde Inicio.
  - [x] Motor personalizado basado en tu historial:
    - **Detección de hábitos recientes (45 días):** combina tu diario y tu actividad reciente de Spotify para recomendarte discos de los géneros y artistas que más escuchas últimamente.
    - **Afinidad con tus ≥ 4★:** discos pendientes de tus artistas favoritos y álbumes clave de artistas relacionados vía Deezer Related Artists.
    - **Artistas similares para descubrir:** tarjetas de artistas afines con foto HD, motivo y acceso directo a su perfil.
    - **Joyas en tus géneros favoritos:** descubrimientos en tus subgéneros más escuchados que aún no están en tu diario ni en Por escuchar.
  - [x] Acciones rápidas en 1 clic por tarjeta: *«⏱ Quiero»* (Por escuchar), *«✓ Escuchado»* (sin nota), *«★ Valorar»* y *«✕ No me interesa»* (descartado persistente + botón de restaurar y renovar sugerencias).

---

### 5. ✅ Reviews (reseñas) en los álbumes
- **Progreso actual:** Completado ([`AlbumDetail.tsx`](frontend/src/pages/AlbumDetail.tsx), [`EntryRow.tsx`](frontend/src/components/music/EntryRow.tsx), [`LogModal.tsx`](frontend/src/components/music/LogModal.tsx), [`0002_review_likes.sql`](supabase/migrations/0002_review_likes.sql)).
- **Hecho:**
  - [x] **Editar** cualquier reseña/valoración ya publicada (desde la ficha del álbum y desde tu diario en el Perfil).
  - [x] Botón directo de **«✍️ Escribir reseña»** en la sección de reseñas del álbum.
  - [x] Sistema de **«Me gusta / Útil»** en reseñas con contador y animación (`public.review_likes` en Supabase con RLS).
  - [x] Ordenar reseñas (*Más recientes*, *Más útiles*, *Nota más alta*, *Nota más baja*) y filtrar por nota (*Todas*, *4★+*, *3★*, *≤2.5★*).
  - [x] Reseñas largas plegables (*«Leer reseña completa»*) y opción de **marcar spoilers** con desbloqueo al pulsar.

---

### 6. ✅ Estrellas interactivas al evaluar (deslizar y más reactivo)
- **Progreso actual:** Completado ([`StarRating.tsx`](frontend/src/components/common/StarRating.tsx) + [`index.css`](frontend/src/index.css)).
- **Hecho:**
  - [x] **Deslizamiento táctil y con ratón continuo** (`Pointer Events` + `setPointerCapture` + `touch-action: none`) sin scroll accidental en móvil.
  - [x] **Animación elástica/pop** reactiva y brillo dorado en la estrella activa y al soltar.
  - [x] **Lectura dinámica en vivo** con nota numérica y etiqueta descriptiva (*Horrible* → *Obra maestra*) mientras deslizas.
  - [x] **Vibración háptica sutil** (`navigator.vibrate`) al pasar cada media estrella en móviles compatibles + soporte de teclado.

---

### 7. ✅ Mejora general de animaciones y micro-interacciones
- **Progreso actual:** Completado ([`App.tsx`](frontend/src/App.tsx) + [`index.css`](frontend/src/index.css)).
- **Hecho:**
  - [x] Transiciones suaves al navegar entre páginas.
  - [x] Animaciones *spring* en modales de escritorio y efecto **bottom-sheet** deslizante en móvil.
  - [x] Micro-interacciones táctiles en botones, chips, tarjetas, portadas, likes y barra inferior móvil.
  - [x] Entrada escalonada (*stagger*) en cuadrículas y filas de álbumes.
  - [x] Soporte automático de accesibilidad `prefers-reduced-motion`.

---

### 8. 🟡 Precisión de géneros y subgéneros (estilo RYM)
- **Progreso actual:** Base completa implementada ([`genres.ts`](frontend/src/utils/genres.ts), [`music.ts`](frontend/api/_lib/music.ts), [`albums.ts`](frontend/api/albums.ts), [`Search.tsx`](frontend/src/pages/Search.tsx), [`AlbumDetail.tsx`](frontend/src/pages/AlbumDetail.tsx)).
- **Objetivos:**
  - [x] Enriquecer automáticamente **todos los álbumes** (incluidos los cargados desde iTunes y Deezer) con los **subgéneros oficiales de MusicBrainz** (`?inc=ratings+genres+tags`) para sustituir categorías genéricas por subgéneros precisos (*Shoegaze, Blackgaze, Deep House, Microhouse, Math Rock, Art Pop, Dub Techno, Jazz Rap, Funeral Doom…*).
  - [x] Explorador jerárquico **Género Padre → Subgéneros** en Buscar (Rock, Metal, Pop, Electrónica, House, Hip-Hop, Jazz, R&B/Soul, Folk/Country y Otros, con más de 130 subgéneros reales).
  - [x] Hacer clicables los subgéneros en la ficha de cada álbum para explorar más artistas y discos de ese mismo subgénero.
  - [ ] *(Futuro)* Votación comunitaria de géneros primarios y secundarios por álbum (como en RYM).

---

### 9. ⬜ Catálogo profundo (nicho RYM) y nuevos lanzamientos añadidos por usuarios
- **Progreso actual:** Pendiente de implementar.
- **Objetivos:**
  - [ ] **Respaldo profundo con MusicBrainz en discografías de artistas:** combinar Deezer + MusicBrainz (o botón «Cargar discografía completa») para que aparezcan discos underground, maquetas, ediciones raras y lanzamientos de Bandcamp que no están en streaming comercial.
  - [ ] **Importación guiada por enlace:** permitir pegar una URL de MusicBrainz, Bandcamp, Discogs o Spotify para importar un lanzamiento que aún no aparece en el buscador.
  - [ ] **Formulario «Proponer nuevo lanzamiento» con control de veracidad:**
    - Estado `pending` hasta validación (el usuario que lo propone ya puede registrarlo en su diario, pero no entra en búsquedas globales hasta aprobarse).
    - **Fuente verificable obligatoria** (URL de Bandcamp, sello, Discogs, SoundCloud, YouTube oficial…), detección automática de duplicados y límite diario para cuentas nuevas.
    - Cola de moderación (admin) + futuro sistema de **votos comunitarios de verificación** por usuarios de confianza.
  - [ ] **Optimización de almacenamiento en Supabase:** cuando la caché de álbumes crezca, guardar solo metadatos ligeros en PostgreSQL (~350 bytes/álbum) y servir los `tracklist` con caché HTTP en Vercel para multiplicar la capacidad dentro del plan gratuito.

---

### 10. ⬜ Posible migración del backend a NestJS (Arquitectura escalable)
- **Progreso actual:** Evaluado *(actualmente producción funciona de forma serverless con Supabase + 3 funciones API en Vercel, sin coste y con mantenimiento mínimo; la carpeta `backend/` en Express es legacy)*.
- **Cuándo dar el salto:** Cuando la app necesite lógica de servidor persistente (cron jobs, colas, WebSockets, caché propia) o se busque una arquitectura backend profesional centralizada alojada en Railway, Render, Fly.io o VPS.
- **Beneficios principales de migrar a NestJS:**
  - **Arquitectura modular y mantenible:** separación clara por módulos (`auth`, `albums`, `reviews`, `lists`, `spotify`, `radar`, `recommendations`) con inyección de dependencias y TypeScript estricto de extremo a extremo.
  - **Validación y seguridad unificadas:** `Guards` (JWT/roles/moderación), `Pipes` con DTOs validados automáticamente, `Interceptors` y *rate limiting* centralizado en un solo punto.
  - **Tareas en segundo plano y cron jobs nativos (`@nestjs/schedule` / BullMQ):** ideal para sincronizar escuchas de Spotify periódicamente, actualizar el *Release Radar* de artistas seguidos, enviar notificaciones push y refrescar rankings sin depender de que el usuario abra la app.
  - **Caché y rendimiento compartido:** caché en memoria o Redis para respuestas de iTunes, Deezer y MusicBrainz, reduciendo latencia y evitando límites de peticiones (*rate limits*).
  - **Tiempo real y documentación automática:** soporte nativo para WebSockets (actividad en directo de amigos / *Now Playing*) y documentación OpenAPI/Swagger generada desde el código.
  - **Migración sin perder datos:** integración directa con **Prisma** o **TypeORM** apuntando al mismo PostgreSQL de Supabase, permitiendo migrar endpoints de forma progresiva.
- **Plan orientativo si se decide implementar:**
  - [ ] Inicializar proyecto NestJS + Prisma conectado al PostgreSQL actual de Supabase.
  - [ ] Portar los endpoints proxy actuales (`/api/albums`, `/api/search`, `/api/spotify`) con caché compartida y *rate limiting*.
  - [ ] Añadir cron jobs para seguimiento de Spotify (detección acumulada del 65% de álbumes) y *Release Radar*.
  - [ ] Desplegar en servidor persistente (Railway / Render / Fly.io) y retirar la carpeta legacy `backend/` en Express.

---

### 11. ⬜ Publicación en tiendas móviles (Google Play y Apple App Store)
- **Progreso actual:** Base inicial preparada ([`frontend/capacitor.config.json`](frontend/capacitor.config.json) y assets PWA en `frontend/public/`), pero aún sin paquetes de Capacitor instalados ni proyectos nativos `android/` / `ios/`.
- **Preparación técnica común (Capacitor):**
  - [ ] Instalar `@capacitor/core`, `@capacitor/cli`, `@capacitor/android` y `@capacitor/ios` en `frontend/` y generar proyectos nativos tras `npm run build`.
  - [ ] Definir un `appId` único definitivo (revisar si `com.wavelength.app` está libre), eliminar `"cleartext": true` en producción y asegurar llamadas 100% HTTPS.
  - [ ] Configurar **Deep Links / URL Schemes** para redirecciones de autenticación (Supabase / Spotify OAuth) de vuelta a la app.
  - [ ] Adaptar `safe-area-inset` (notch y barra inferior en iOS), iconos adaptativos y splash screens nativos.
  - [ ] Implementar **eliminación de cuenta in-app** (y enlace web), obligatorio en ambas tiendas al permitir registro de usuarios.
  - [ ] Publicar una **Política de privacidad** en URL pública.
- **Google Play (Android):**
  - [ ] Crear cuenta en **Google Play Console** ($25 USD pago único) y completar verificación de identidad.
  - [ ] Compilar y firmar el **Android App Bundle (`.aab`)** con **Android Studio** (compatible con Windows) y Play App Signing.
  - [ ] Superar la **prueba cerrada obligatoria** para cuentas personales nuevas: mínimo **12 testers activos durante 14 días consecutivos**.
  - [ ] Completar ficha de tienda (icono `512×512`, gráfico `1024×500`, capturas, clasificación IARC y formulario de Seguridad de datos).
- **Apple App Store (iOS):**
  - [ ] Suscribirse al **Apple Developer Program** ($99 USD/año).
  - [ ] Configurar entorno de compilación en **macOS + Xcode** (Mac físico/en la nube o CI/CD con runners macOS como GitHub Actions, Codemagic o Ionic Appflow) para generar y subir el `.ipa`.
  - [ ] Pulir la experiencia nativa para cumplir la **Guideline 4.2** (evitar rechazo por "web envuelta": navegación fluida, soporte móvil cuidado y funciones nativas como háptica, compartir nativo o notificaciones push).
  - [ ] Añadir **Sign in with Apple** si se ofrece cualquier otro inicio de sesión social (Google, etc.).
  - [ ] Completar pruebas en **TestFlight**, etiquetas de privacidad (*App Privacy*), capturas para iPhone y cuenta demo para los revisores de Apple.

---

### 12. 🟡 Notificaciones push nativas en móvil (Web Push PWA)
- **Progreso actual:** Implementación completa en código ([`frontend/public/sw.js`](frontend/public/sw.js), [`frontend/api/push.ts`](frontend/api/push.ts), [`frontend/api/_lib/push.ts`](frontend/api/_lib/push.ts), [`frontend/src/utils/push.ts`](frontend/src/utils/push.ts), [`Settings.tsx`](frontend/src/pages/Settings.tsx), [`0010_push_subscriptions.sql`](supabase/migrations/0010_push_subscriptions.sql)). Solo falta ejecutar la migración SQL y añadir las claves VAPID en Vercel.
- **Hecho:**
  - [x] Tabla `push_subscriptions` en Supabase con RLS por `user_id` ([`0010_push_subscriptions.sql`](supabase/migrations/0010_push_subscriptions.sql)).
  - [x] Opción en **Ajustes** (*«Activar notificaciones en este dispositivo»* + botón *«Enviar prueba»* + guía iOS PWA) con suscripción mediante `pushManager.subscribe(...)`.
  - [x] Listeners `push` y `notificationclick` en [`frontend/public/sw.js`](frontend/public/sw.js) con portada, título, artista y navegación directa al álbum.
  - [x] Envío instantáneo de push al recomendar un álbum a un amigo y al detectar un álbum ≥ 65% en Spotify.
  - [x] Endpoint `/api/push?action=cron` (protegido con `CRON_SECRET`) listo para revisar Spotify en segundo plano.
- **Qué falta (configuración en producción):**
  - [ ] Ejecutar [`0010_push_subscriptions.sql`](supabase/migrations/0010_push_subscriptions.sql) en Supabase → SQL Editor.
  - [ ] Generar par de claves **VAPID** (`npx web-push generate-vapid-keys`) y configurar `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY` en Vercel.
  - [ ] *(Opcional)* Configurar un cron externo o Vercel Cron cada 15 min llamando a `https://wave-length-five.vercel.app/api/push?action=cron` con `CRON_SECRET`.

---

## 🗂️ Orden sugerido de implementación

1. ✅ **Conectividad completa con Spotify + Pop-up 70% (±5%)** *(credenciales y widget activos; pendiente solo tabla ligera de escuchas de pistas en Supabase)*.
2. ✅ **Estrellas deslizables + mejora general de animaciones + interfaz minimalista móvil**.
3. ✅ **Reviews completas en los álbumes** *(edición, likes, orden, filtros y spoilers)*.
4. ✅ **Estadísticas mensuales por género, año, década y artista**.
5. ✅ **Perfiles de artistas** *(Top 3, géneros, barra de progreso, separación por formato/edición, coexistencia Original/Deluxe y fechas reales vía MusicBrainz)*.
6. 🟡 **Precisión de géneros y subgéneros (estilo RYM)** *(árbol de 3 niveles + MusicBrainz hechos; pendiente solo votación comunitaria a futuro)*.
7. 🟡 **Notificaciones push nativas en móvil (Web Push PWA)** *(código completo: Service Worker, `/api/push`, Ajustes y push al recomendar álbumes; pendiente solo ejecutar migración `0010` y añadir claves VAPID en Vercel)*.
8. ⬜ **Nuevos lanzamientos añadidos por usuarios + control de veracidad**.
9. ⬜ **Página de recomendaciones** *(detección de géneros/artistas que más escuchas + sugerencias personalizadas)*.
10. ⬜ **Posible migración del backend a NestJS** *(cuando se necesiten cron jobs, caché compartida, WebSockets o una API centralizada dedicada)*.
11. ⬜ **Publicación en Google Play y Apple App Store** *(empaquetado con Capacitor, requisitos legales/técnicos y despliegue Android/iOS)*.
