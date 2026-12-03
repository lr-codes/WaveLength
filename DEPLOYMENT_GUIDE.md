# Guía de Despliegue de Wavelength (Vercel + Supabase + PWA Móvil)

Wavelength ahora es una aplicación **100% autosuficiente y serverless**:
- **Frontend y Funciones API:** Alojados en **Vercel** (con HTTPS automático para instalación PWA en móvil).
- **Base de Datos y Autenticación:** Gestionados en **Supabase** (PostgreSQL con Row Level Security y Auth).
- **Búsqueda musical:** Conexión híbrida a **iTunes Search API** (portadas en alta resolución 600x600 instantáneas) y **MusicBrainz** (metadatos y pistas) **sin coste ni necesidad de claves de API**.
- **Interfaz Móvil:** Barra inferior de 5 pestañas, tema azul medianoche estilo *Rate Your Music* (RYM), estrellas doradas y creación de listas temáticas personalizadas.

---

## Paso 1: Configurar Supabase (2 minutos)

1. Entra en [supabase.com](https://supabase.com) y crea un nuevo proyecto gratuito.
2. En el panel izquierdo de tu proyecto en Supabase, entra en **SQL Editor**.
3. Abre el archivo [`supabase/migrations/0001_init.sql`](file:///c:/Users/Luisr/OneDrive/Escritorio/Proyectos%20Visual%20Studio/Wavelength/supabase/migrations/0001_init.sql), copia todo su contenido, pégalo en el editor SQL de Supabase y pulsa **Run**.
   - Esto creará todas las tablas (`profiles`, `albums`, `log_entries`, `watchlist`, `lists`, `list_items`, etc.), triggers automáticos y políticas de seguridad RLS.
4. En el panel izquierdo, ve a **Project Settings** (el icono de engranaje) → **API**:
   - Copia la **Project URL**.
   - Copia la **anon public key**.
   - Copia la **service_role secret key** (pulsando en revelar).

*(Opcional: Si quieres permitir que los usuarios entren inmediatamente sin esperar un correo de confirmación, en Supabase ve a **Authentication** → **Providers** → **Email** y desmarca "Confirm email").*

---

## Paso 2: Subir el proyecto a GitHub

En tu terminal o consola:

```bash
git add .
git commit -m "Wavelength: Migración a Vercel, Supabase y PWA Móvil"
```

Crea un repositorio en GitHub (público o privado) y enlázalo:

```bash
git branch -M main
git remote add origin https://github.com/TU_USUARIO/TU_REPOSITORIO.git
git push -u origin main
```

---

## Paso 3: Desplegar en Vercel (1 minuto)

1. Entra en [vercel.com](https://vercel.com) e inicia sesión con GitHub.
2. Pulsa en **"Add New..."** → **"Project"** y selecciona tu repositorio.
3. En la configuración del proyecto:
   - **Framework Preset**: Selecciona `Vite`.
   - **Root Directory**: Pulsa en `Edit` y selecciona la carpeta `frontend`.
4. En la sección **Environment Variables**, añade las siguientes variables:

| Variable | Valor |
| :--- | :--- |
| `VITE_SUPABASE_URL` | Tu Project URL de Supabase |
| `VITE_SUPABASE_ANON_KEY` | Tu anon public key de Supabase |
| `SUPABASE_URL` | Tu Project URL de Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Tu service_role secret key de Supabase |
| `ENCRYPTION_KEY` | 32 caracteres cualquiera (ej: `abcdef0123456789abcdef0123456789`) |

*(Si además deseas conectar Spotify opcionalmente, puedes añadir `SPOTIFY_CLIENT_ID` y `SPOTIFY_CLIENT_SECRET`).*

5. Pulsa en **Deploy**. ¡En menos de un minuto tu aplicación estará publicada y accesible en internet con HTTPS!

---

## Paso 4: Instalar en el móvil como App Independiente (PWA)

Una vez desplegada en Vercel:

1. Abre el navegador en tu teléfono móvil e introduce la URL de Vercel de tu app (ejemplo: `https://wavelength-xyz.vercel.app`).
2. **En Android (Google Chrome):**
   - Pulsa el menú de tres puntos arriba a la derecha.
   - Toca en **"Instalar aplicación"** o **"Añadir a la pantalla de inicio"**.
3. **En iPhone (Safari):**
   - Pulsa el icono central de **Compartir** (el cuadrado con la flecha hacia arriba).
   - Desliza hacia abajo y toca en **"Añadir a la pantalla de inicio"**.
4. ¡Listo! Se creará un icono con el logotipo de Wavelength en tu pantalla de inicio que abre la app a pantalla completa (sin barras de navegador), funcionando como una app nativa.
