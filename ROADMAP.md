# 🎵 Wavelength — Roadmap e Ideas de Mejora

Documento vivo con el estado actual del proyecto, las funcionalidades ya completadas y las nuevas ideas pendientes de implementar.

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
- [x] **Autenticación y perfil propio:** Registro con comprobación de `@usuario` en vivo, login, recuperación de contraseña, edición de perfil con subida de foto desde galería/PC, diario, álbumes, listas, watchlist y exportación CSV.
- [x] **Listas personalizadas:** Crear, editar, añadir/quitar álbumes con búsqueda en vivo y explorar listas de la comunidad.

---

## 🚀 Ideas pendientes y su progreso

### 1. 🟡 Conectividad completa con Spotify
- **Progreso actual:** Integración completa implementada en código ([`frontend/api/spotify.ts`](frontend/api/spotify.ts), [`SpotifySuggestionsContext.tsx`](frontend/src/context/SpotifySuggestionsContext.tsx), [`SuggestionsBell.tsx`](frontend/src/components/spotify/SuggestionsBell.tsx) y [`Settings.tsx`](frontend/src/pages/Settings.tsx)).
- **Hecho:**
  - [x] Flujo OAuth PKCE con tokens cifrados AES-256-GCM en Supabase.
  - [x] Todos los endpoints en Vercel Serverless: `status`, `login`, `callback`, `now-playing`, `recent`, `top-albums`, `saved-albums`, `suggestions` y acciones (`watchlist`, `accept`, `dismiss`).
  - [x] Resolución automática de álbumes de Spotify a IDs del catálogo público (iTunes/Deezer) con caché en `spotify_album_map`.
  - [x] **Detección del 70% (±5% de margen → desde el 65%, ej. 67%):** pop-up automático flotante en móvil y escritorio para añadir el álbum con 1 clic a **«Escuchar más tarde»** (o valorarlo al momento).
- **Qué falta:**
  - [ ] Crear la app en Spotify Developer Dashboard y añadir `SPOTIFY_CLIENT_ID` y `SPOTIFY_CLIENT_SECRET` en Vercel (la Redirect URI exacta aparece lista para copiar en Ajustes).
  - [ ] Probar el flujo real con tu cuenta de Spotify en escritorio y PWA móvil.

---

### 2. ⬜ Estadísticas del perfil por mes y por género
- **Progreso actual:** El perfil ya muestra totales globales, nota media, distribución de estrellas y gráfico de barras por año.
- **Qué falta:**
  - [ ] Selector de año y vista **mes a mes** (enero–diciembre) de escuchas y nota media.
  - [ ] Desglose de **géneros escuchados en cada mes** (gráfico apilado o tarjetas interactivas al pulsar un mes concreto).
  - [ ] Ranking de géneros favoritos del usuario (por volumen de escuchas y por nota media más alta).
  - [ ] Normalización/agrupación de géneros para evitar duplicados menores (ej. `Hip Hop` / `Hip-Hop`).

---

### 3. ⬜ Perfiles de artistas (Discografía, Top 3 y Géneros)
- **Progreso actual:** Los nombres de artista se muestran como texto; aún no existe página dedicada de artista.
- **Qué falta:**
  - [ ] Nueva ruta y página dedicada `/artist/:id` accesible al pulsar el nombre de cualquier artista desde portadas, buscador o ficha de álbum.
  - [ ] **Discografía completa** organizada por tipo (*Álbumes de estudio*, *EPs*, *Directos / Recopilatorios*) obtenida en vivo vía APIs públicas (iTunes / Deezer / MusicBrainz).
  - [ ] Sección destacada con los **3 mejores álbumes del artista** (combinando valoración media de la comunidad en Wavelength y popularidad/ranking real).
  - [ ] Mostrar los **géneros principales del artista** en la cabecera y las **etiquetas de género individuales** de cada álbum.
  - [ ] Indicador visual en la discografía de qué discos ya has escuchado/puntuado (con tus estrellas) y tu progreso de escucha de ese artista.

---

### 4. ⬜ Página de recomendaciones
- **Progreso actual:** No iniciada.
- **Qué falta:**
  - [ ] Nueva sección/página de **Recomendaciones** accesible desde el menú o Inicio.
  - [ ] Motor de sugerencias basado en tu historial:
    - **Detección de hábitos recientes:** si la app nota que estás escuchando mucho un **género** o un **artista** concreto (tanto en tu diario como en Spotify), recomendarte automáticamente más álbumes y artistas de ese mismo tipo.
    - Álbumes relacionados con tus discos mejor valorados (≥ 4★).
    - Artistas similares a los que más escuchas.
    - Descubrimientos dentro de tus géneros más frecuentes que aún no están en tu diario.
  - [ ] Acciones rápidas desde cada recomendación: *«Quiero escucharlo»* (añadir a pendientes), *«Ya lo escuché»* (valorar) o *«No me interesa»* (descartar).

---

### 5. 🟡 Reviews (reseñas) en los álbumes
- **Progreso actual:** Ya se puede escribir una reseña al registrar una escucha y las reseñas aparecen listadas en la página del álbum.
- **Qué falta:**
  - [ ] Poder **editar** una reseña/valoración ya publicada sin tener que borrarla y volverla a crear.
  - [ ] Botón directo de **«Escribir reseña»** en la sección de reseñas del álbum.
  - [ ] Sistema de **«Me gusta» / votos útiles** en reseñas de otros usuarios (nueva tabla en Supabase con RLS).
  - [ ] Ordenar reseñas (*Más recientes*, *Mejor valoradas*, *Más útiles*) y filtrar por nota.
  - [ ] Soporte para reseñas largas con botón *«Leer más»* y opción de **marcar spoilers / notas de primera escucha**.

---

### 6. 🟡 Estrellas interactivas al evaluar (deslizar y más reactivo)
- **Progreso actual:** [`StarRating.tsx`](frontend/src/components/common/StarRating.tsx) soporta medias estrellas por clic y hover en escritorio.
- **Qué falta:**
  - [ ] Soporte completo de **deslizamiento fluido con el dedo y ratón** (`Pointer Events` con `setPointerCapture` y `touch-action: none`) para deslizar de `0.5★` a `5.0★` sin saltos ni scroll accidental en móvil.
  - [ ] **Animación elástica/pop** reactiva en cada estrella al pasar por encima y al soltar.
  - [ ] Indicador numérico dinámico en vivo (ej. `4.5 ★` con etiqueta descriptiva) mientras deslizas.
  - [ ] Vibración háptica sutil (`navigator.vibrate`) en dispositivos compatibles al cambiar cada media estrella.

---

### 7. ⬜ Mejora general de animaciones y micro-interacciones
- **Progreso actual:** Transiciones CSS básicas en hover de tarjetas y botones.
- **Qué falta:**
  - [ ] Transiciones suaves al cambiar de pestaña y navegar entre vistas.
  - [ ] Animaciones de entrada y salida para modales (valorar álbum, editar perfil, crear lista) con efecto *bottom-sheet* natural en móvil.
  - [ ] Micro-interacciones pulidas en la barra inferior móvil, botón central flotante (`＋`), corazones de *like*, chips de género y pestañas con indicador deslizante.
  - [ ] Entrada escalonada (*stagger*) en cuadrículas de álbumes y aparición suave de portadas al terminar de cargar (`fade-in`).
  - [ ] Respetar automáticamente la preferencia de accesibilidad `prefers-reduced-motion`.

---

## 🗂️ Orden sugerido de implementación

1. **Estrellas deslizables + mejora general de animaciones** *(impacto inmediato en la sensación táctil de la app en móvil y PC)*.
2. **Reviews completas en los álbumes** *(edición, likes, filtros y mejor lectura)*.
3. **Perfiles de artistas** *(discografía completa, Top 3 y géneros)*.
4. **Estadísticas mensuales por género** *(enriquecer la pestaña de Estadísticas del perfil)*.
5. **Página de recomendaciones** *(aprovechando los géneros, artistas y valoraciones ya registrados)*.
6. **Conectividad completa con Spotify** *(cuando quieras crear la app en Spotify Developer Dashboard)*.
