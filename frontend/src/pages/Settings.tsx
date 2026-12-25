import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import * as api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { compressAvatarFile, formatDate, isCreatorAccount } from '../utils/helpers';
import { getVinylHoverEnabled, setVinylHoverEnabled } from '../utils/preferences';
import {
  getCurrentPushSubscription,
  isIosDevice,
  isPushSupported,
  isStandalonePwa,
  subscribeBrowserPush,
  unsubscribeBrowserPush,
} from '../utils/push';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import BugReportModal, { BUG_CATEGORIES } from '../components/common/BugReportModal';
import type { BugReport, BugReportStatus, CsvImportResult } from '../types';

export default function Settings() {
  const { user, setUser, refreshUser, logout } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const [username, setUsername] = useState(user?.username || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [avatar, setAvatar] = useState(user?.profilePicture || '');
  const [showLiveSpotify, setShowLiveSpotify] = useState(user?.showLiveSpotify !== false);
  const [vinylHover, setVinylHover] = useState(() => getVinylHoverEnabled());
  const [savingProfile, setSavingProfile] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<CsvImportResult | null>(null);
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [wishlistTagList, setWishlistTagList] = useState<string[]>([]);
  const [wishlistTagDraft, setWishlistTagDraft] = useState('');
  const [exportIncludeWatchlist, setExportIncludeWatchlist] = useState(true);
  const [busy, setBusy] = useState<'' | 'dry' | 'import' | 'export' | 'unlink'>('');
  const [csvProgress, setCsvProgress] = useState<{ done: number; total: number; phase?: string } | null>(null);
  const [spotifyStatus, setSpotifyStatus] = useState<{ configured: boolean; redirectUri: string } | null>(null);
  const [pushStatus, setPushStatus] = useState<{ configured: boolean; publicKey: string | null } | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState<'' | 'toggle' | 'test'>('');
  const [pushFeedback, setPushFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [bugModalOpen, setBugModalOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetIncludeWatchlist, setResetIncludeWatchlist] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetProgress, setResetProgress] = useState<{ deleted: number; total: number } | null>(null);

  const pushSupported = isPushSupported();
  const iosNeedsInstall = isIosDevice() && !isStandalonePwa();

  // Buzón privado de bugs (solo para el creador)
  const isCreator = isCreatorAccount(user?.username, user?.email);
  const [bugReports, setBugReports] = useState<BugReport[] | null>(null);
  const [bugFilter, setBugFilter] = useState<'all' | BugReportStatus>('open');
  const [bugError, setBugError] = useState('');
  const [loadingBugs, setLoadingBugs] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const avatarFileRef = useRef<HTMLInputElement>(null);
  const importAbortRef = useRef<AbortController | null>(null);

  const loadBugReports = async () => {
    if (!isCreator) return;
    setLoadingBugs(true);
    setBugError('');
    try {
      const list = await api.getBugReports();
      setBugReports(list);
    } catch (err) {
      setBugError(api.errorMessage(err, 'No se pudieron cargar los reportes (¿has ejecutado la migración 0008_bug_reports.sql?).'));
      setBugReports([]);
    } finally {
      setLoadingBugs(false);
    }
  };

  useEffect(() => {
    document.title = 'Ajustes · Wavelength';
    api.getSpotifyStatus().then(setSpotifyStatus).catch(() => setSpotifyStatus(null));
    api.getPushStatus().then(setPushStatus).catch(() => setPushStatus(null));
    getCurrentPushSubscription()
      .then((sub) => setPushSubscribed(Boolean(sub)))
      .catch(() => setPushSubscribed(false));
  }, []);

  useEffect(() => {
    if (isCreator) {
      loadBugReports();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCreator]);

  useEffect(() => {
    setUsername(user?.username || '');
    setBio(user?.bio || '');
    setAvatar(user?.profilePicture || '');
    setShowLiveSpotify(user?.showLiveSpotify !== false);
  }, [user]);

  useEffect(() => {
    if (params.get('recovery') === '1') {
      setToast({ type: 'ok', msg: 'Enlace verificado. Ya puedes establecer tu nueva contraseña abajo.' });
      params.delete('recovery');
      setParams(params, { replace: true });
    }
    const s = params.get('spotify');
    if (!s) return;
    if (s === 'connected') {
      setToast({ type: 'ok', msg: '¡Spotify conectado correctamente!' });
      refreshUser();
    } else if (s === 'not_configured') {
      setToast({
        type: 'err',
        msg: 'Faltan SPOTIFY_CLIENT_ID y SPOTIFY_CLIENT_SECRET en las variables de entorno de Vercel.',
      });
    } else if (s === 'expired') {
      setToast({ type: 'err', msg: 'La solicitud de Spotify caducó. Inténtalo de nuevo.' });
    } else {
      setToast({ type: 'err', msg: 'No se pudo conectar con Spotify.' });
    }
    params.delete('spotify');
    setParams(params, { replace: true });
  }, [params, setParams, refreshUser]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const handleAvatarUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const dataUrl = await compressAvatarFile(f);
      setAvatar(dataUrl);
      setToast({ type: 'ok', msg: 'Foto cargada. Pulsa «Guardar cambios» para aplicarla.' });
    } catch (err) {
      setToast({ type: 'err', msg: api.errorMessage(err) });
    } finally {
      e.target.value = '';
    }
  };

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const updated = await api.updateMe({
        username: username.trim(),
        bio: bio.trim(),
        profilePicture: avatar.trim(),
        showLiveSpotify,
      });
      setUser(updated);
      setToast({ type: 'ok', msg: 'Perfil actualizado correctamente.' });
    } catch (err) {
      setToast({ type: 'err', msg: api.errorMessage(err) });
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      setToast({ type: 'err', msg: 'La nueva contraseña debe tener al menos 6 caracteres.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setToast({ type: 'err', msg: 'Las contraseñas no coinciden.' });
      return;
    }
    setSavingPassword(true);
    try {
      await api.updatePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setToast({ type: 'ok', msg: 'Contraseña actualizada correctamente.' });
    } catch (err) {
      setToast({ type: 'err', msg: api.errorMessage(err) });
    } finally {
      setSavingPassword(false);
    }
  };

  const unlink = async () => {
    setBusy('unlink');
    try {
      await api.disconnectSpotify();
      await refreshUser();
      setToast({ type: 'ok', msg: 'Spotify desconectado' });
    } catch (err) {
      setToast({ type: 'err', msg: api.errorMessage(err) });
    } finally {
      setBusy('');
    }
  };

  const togglePush = async () => {
    if (pushBusy) return;
    setPushBusy('toggle');
    setPushFeedback(null);
    try {
      if (pushSubscribed) {
        const endpoint = await unsubscribeBrowserPush();
        if (endpoint) {
          await api.removePushSubscription(endpoint).catch(() => undefined);
        }
        setPushSubscribed(false);
        const msg = 'Notificaciones push desactivadas en este dispositivo.';
        setPushFeedback({ type: 'ok', msg });
        setToast({ type: 'ok', msg });
      } else {
        let status = pushStatus;
        if (!status) {
          status = await api.getPushStatus();
          setPushStatus(status);
        }
        if (!status?.configured || !status.publicKey) {
          throw new Error('Faltan VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY en Vercel.');
        }
        const sub = await subscribeBrowserPush(status.publicKey);
        await api.savePushSubscription(sub.toJSON());
        setPushSubscribed(true);
        const msg = '🔔 Notificaciones push activadas en este dispositivo.';
        setPushFeedback({ type: 'ok', msg });
        setToast({ type: 'ok', msg });
      }
    } catch (err) {
      const msg = api.errorMessage(err, 'No se pudieron configurar las notificaciones push.');
      setPushFeedback({ type: 'err', msg });
      setToast({ type: 'err', msg });
    } finally {
      setPushBusy('');
    }
  };

  const handleTestPush = async () => {
    if (pushBusy) return;
    setPushBusy('test');
    setPushFeedback(null);
    try {
      const res = await api.sendTestPush();
      const msg =
        res.sent > 0
          ? 'Notificación de prueba enviada. Debería aparecer en unos segundos.'
          : 'No se encontró ninguna suscripción activa para tu cuenta.';
      setPushFeedback({ type: res.sent > 0 ? 'ok' : 'err', msg });
      setToast({ type: res.sent > 0 ? 'ok' : 'err', msg });
    } catch (err) {
      const msg = api.errorMessage(err, 'No se pudo enviar la notificación de prueba.');
      setPushFeedback({ type: 'err', msg });
      setToast({ type: 'err', msg });
    } finally {
      setPushBusy('');
    }
  };

  const doExport = async () => {
    setBusy('export');
    try {
      const blob = await api.exportCsv({ includeWatchlist: exportIncludeWatchlist });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wavelength-${user?.username}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setToast({ type: 'ok', msg: 'CSV completo descargado correctamente.' });
    } catch (err) {
      setToast({ type: 'err', msg: api.errorMessage(err) });
    } finally {
      setBusy('');
    }
  };

  const parseTagString = (raw: string) =>
    raw
      .split(/[,;\n]+/)
      .map((s) => s.trim().replace(/^#+/, '').toLowerCase())
      .filter(Boolean);

  const commitWishlistTagDraft = (rawValue?: string) => {
    const tokens = parseTagString(rawValue ?? wishlistTagDraft);
    if (tokens.length > 0) {
      setWishlistTagList((prev) => Array.from(new Set([...prev, ...tokens])));
    }
    setWishlistTagDraft('');
  };

  const getEffectiveWishlistTags = () =>
    Array.from(new Set([...wishlistTagList, ...parseTagString(wishlistTagDraft)]));

  const pick = (f: File | undefined, customTags = getEffectiveWishlistTags()) => {
    if (!f || busy === 'dry' || busy === 'import') return;
    importAbortRef.current?.abort();
    const ac = new AbortController();
    importAbortRef.current = ac;
    setFile(f);
    setPreview(null);
    setResult(null);
    setCsvProgress(null);
    setBusy('dry');
    api
      .importCsv(f, true, (done, total, phase) => setCsvProgress({ done, total, phase }), customTags, ac.signal)
      .then(setPreview)
      .catch((err) => {
        if ((err as any)?.name === 'AbortError') {
          setFile(null);
          setToast({ type: 'ok', msg: 'Análisis cancelado.' });
        } else {
          setToast({ type: 'err', msg: api.errorMessage(err) });
        }
      })
      .finally(() => {
        if (importAbortRef.current === ac) importAbortRef.current = null;
        setBusy('');
        setCsvProgress(null);
        if (fileRef.current) fileRef.current.value = '';
      });
  };

  const cancelImportAnalysis = () => {
    importAbortRef.current?.abort();
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    if (busy === 'dry' || busy === 'import') return;
    pick(e.dataTransfer.files?.[0]);
  };

  const confirmImport = async () => {
    if (!file) return;
    setBusy('import');
    setCsvProgress(null);
    try {
      const res = await api.importCsv(
        file,
        false,
        (done, total, phase) => setCsvProgress({ done, total, phase }),
        getEffectiveWishlistTags()
      );
      setResult(res);
      setPreview(null);
      setFile(null);
      await refreshUser().catch(() => undefined);
    } catch (err) {
      setToast({ type: 'err', msg: api.errorMessage(err) });
    } finally {
      setBusy('');
      setCsvProgress(null);
    }
  };

  const handleResetCollection = async (e: FormEvent) => {
    e.preventDefault();
    if (resetBusy || resetConfirmText.trim().toUpperCase() !== 'REINICIAR') return;
    setResetBusy(true);
    setResetProgress({ deleted: 0, total: 0 });
    try {
      const res = await api.resetMyCollection({
        includeWatchlist: resetIncludeWatchlist,
        onProgress: (deleted, total) => setResetProgress({ deleted, total }),
      });
      await refreshUser().catch(() => undefined);
      setResetModalOpen(false);
      setResetConfirmText('');
      setResetIncludeWatchlist(false);
      const watchMsg =
        res.deletedWatchlist > 0 ? ` y ${res.deletedWatchlist} álbumes de «Por escuchar»` : '';
      setToast({
        type: 'ok',
        msg:
          res.deletedEntries > 0 || res.deletedWatchlist > 0
            ? `Colección reiniciada: eliminadas ${res.deletedEntries} entradas${watchMsg}.`
            : 'Tu colección ya estaba vacía.',
      });
    } catch (err) {
      setToast({ type: 'err', msg: api.errorMessage(err, 'No se pudo reiniciar la colección.') });
    } finally {
      setResetBusy(false);
      setResetProgress(null);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="container page settings">
      <h1 className="page-title">Ajustes</h1>
      {toast && (
        <div className={`toast toast--${toast.type}`} role="status">
          {toast.msg}
        </div>
      )}

      <section className="card glass">
        <h2>Perfil público</h2>
        <form className="stack" onSubmit={saveProfile}>
          <div className="avatar-upload">
            {avatar ? (
              <img src={avatar} alt="" className="avatar avatar--lg" />
            ) : (
              <span className="avatar avatar--lg avatar--letter">{(username || user?.username || 'U')[0]?.toUpperCase()}</span>
            )}
            <div className="avatar-upload__controls">
              <input ref={avatarFileRef} type="file" accept="image/*" hidden onChange={handleAvatarUpload} />
              <div className="avatar-upload__btns">
                <Button type="button" size="sm" variant="subtle" onClick={() => avatarFileRef.current?.click()}>
                  📷 Subir foto desde galería / PC
                </Button>
                {avatar && (
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAvatar('')}>
                    Quitar foto
                  </Button>
                )}
              </div>
              <span className="muted small">También puedes pegar un enlace directo de imagen abajo.</span>
            </div>
          </div>

          <Input
            id="settings-username"
            label="Nombre de usuario"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            minLength={3}
            maxLength={30}
          />

          <Input
            id="settings-avatar"
            label="URL de la imagen de perfil (opcional)"
            value={avatar.startsWith('data:') ? '' : avatar}
            onChange={(e) => setAvatar(e.target.value)}
            placeholder="https://…"
          />

          <label className="field" htmlFor="settings-bio">
            <span className="field__label">Bio ({bio.length}/300)</span>
            <textarea
              id="settings-bio"
              className="input"
              rows={3}
              maxLength={300}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Cuéntanos qué escuchas…"
            />
          </label>
          <label className="check small">
            <input
              id="settings-show-live-spotify"
              type="checkbox"
              checked={showLiveSpotify}
              onChange={(e) => setShowLiveSpotify(e.target.checked)}
            />
            <span>Mostrar públicamente en mi perfil lo que escucho en directo en Spotify</span>
          </label>
          <div>
            <Button id="settings-save-profile" type="submit" loading={savingProfile}>
              Guardar cambios
            </Button>
          </div>
        </form>
      </section>

      <section className="card settings-card">
        <h2>Apariencia y animaciones</h2>
        <p className="muted small">
          Personaliza efectos visuales en este dispositivo. Los cambios se aplican al instante.
        </p>
        <label className="check small">
          <input
            id="settings-vinyl-hover"
            type="checkbox"
            checked={vinylHover}
            onChange={(e) => {
              const next = e.target.checked;
              setVinylHover(next);
              setVinylHoverEnabled(next);
              setToast({
                type: 'ok',
                msg: next
                  ? 'Animación de vinilo en portadas activada.'
                  : 'Animación de vinilo en portadas desactivada.',
              });
            }}
          />
          <span>Mostrar vinilo saliendo de la funda al pasar sobre los álbumes</span>
        </label>
      </section>

      <section className="card glass">
        <h2>Cuenta y seguridad</h2>
        <p className="muted small mb-md">
          Sesión iniciada como <strong>{user?.email || `@${user?.username}`}</strong>
        </p>
        <form className="stack" onSubmit={savePassword}>
          <Input
            id="settings-new-password"
            label="Nueva contraseña"
            type="password"
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Mínimo 6 caracteres"
            autoComplete="new-password"
          />
          <Input
            id="settings-confirm-password"
            label="Confirmar nueva contraseña"
            type="password"
            minLength={6}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repite la nueva contraseña"
            autoComplete="new-password"
          />
          <div className="profile-actions">
            <Button type="submit" variant="subtle" loading={savingPassword} disabled={!newPassword}>
              Actualizar contraseña
            </Button>
            <Button type="button" variant="danger" onClick={handleLogout}>
              Cerrar sesión
            </Button>
          </div>
        </form>
      </section>

      <section className="card glass">
        <h2>Conexiones</h2>
        <div className="connection">
          <div className="connection__logo" aria-hidden>
            <svg viewBox="0 0 24 24" width="28" height="28">
              <circle cx="12" cy="12" r="12" fill="#1DB954" />
              <path
                d="M6.5 9.5c3.8-1.1 8-.8 11.2 1M7 12.6c3.2-.9 6.6-.6 9.4.9M7.6 15.5c2.6-.7 5.2-.5 7.4.7"
                stroke="#0b0b12"
                strokeWidth="1.6"
                fill="none"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <div className="grow">
            <strong>Spotify</strong>
            <p className="muted small">
              {user?.spotify?.connected
                ? `Conectado${user.spotify.displayName ? ` como ${user.spotify.displayName}` : ''}. Cuando escuches alrededor del 70% (±5%) de un álbum te avisaremos con un pop-up para añadirlo a «Escuchar más tarde».`
                : 'Conecta tu cuenta para ver lo que escuchas ahora, tus tops y recibir un pop-up automático cuando oigas un 70% (±5%) de un álbum.'}
            </p>
          </div>
          {user?.spotify?.connected ? (
            <Button id="settings-spotify-unlink" variant="danger" loading={busy === 'unlink'} onClick={unlink}>
              Desconectar
            </Button>
          ) : (
            <Button
              id="settings-spotify-link"
              disabled={spotifyStatus !== null && !spotifyStatus.configured}
              onClick={() => {
                window.location.href = api.spotifyLoginUrl();
              }}
            >
              Conectar Spotify
            </Button>
          )}
        </div>
        {spotifyStatus && !spotifyStatus.configured && (
          <div className="auth__notice auth__notice--warn mt">
            <p>
              <strong>Falta activar las credenciales de Spotify en Vercel:</strong> añade{' '}
              <code>SPOTIFY_CLIENT_ID</code> y <code>SPOTIFY_CLIENT_SECRET</code> en tu proyecto de Vercel y pon esta
              Redirect URI en tu app de Spotify Developer Dashboard:
            </p>
            <div className="profile-actions">
              <code className="small">{spotifyStatus.redirectUri}</code>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  navigator.clipboard?.writeText(spotifyStatus.redirectUri);
                  setToast({ type: 'ok', msg: 'Redirect URI copiada al portapapeles' });
                }}
              >
                Copiar URI
              </Button>
            </div>
          </div>
        )}
      </section>

      <section className="card glass">
        <h2>🔔 Notificaciones push (móvil y escritorio)</h2>
        <p className="muted small mb-md">
          Recibe avisos nativos cuando te recomienden un álbum, respondan o den me gusta a tu reseña, te sigan o dejen
          de seguirte, o escuches ≥ 65% de un disco en Spotify.
        </p>

        {iosNeedsInstall ? (
          <div className="auth__notice auth__notice--warn">
            <p>
              <strong>En iPhone / iPad (iOS 16.4+):</strong> pulsa el botón <strong>Compartir</strong> en Safari →{' '}
              <strong>«Añadir a pantalla de inicio»</strong> y abre Wavelength desde ese icono para poder activar las
              notificaciones push.
            </p>
          </div>
        ) : !pushSupported ? (
          <p className="muted small">
            Este navegador no admite notificaciones Web Push. Prueba desde Chrome, Edge, Firefox o instalando Wavelength
            como app en tu móvil.
          </p>
        ) : (
          <div className="profile-actions">
            <Button
              id="settings-push-toggle"
              variant={pushSubscribed ? 'subtle' : 'primary'}
              loading={pushBusy === 'toggle'}
              disabled={!pushSubscribed && pushStatus !== null && !pushStatus.configured}
              onClick={togglePush}
            >
              {pushSubscribed
                ? '✓ Activadas en este dispositivo (desactivar)'
                : '🔔 Activar notificaciones en este dispositivo'}
            </Button>
            {pushSubscribed && (
              <Button
                id="settings-push-test"
                variant="ghost"
                size="sm"
                loading={pushBusy === 'test'}
                onClick={handleTestPush}
              >
                Enviar prueba
              </Button>
            )}
          </div>
        )}

        {pushFeedback && (
          <div className={`toast toast--${pushFeedback.type} toast--inline mt-sm`} role="status">
            {pushFeedback.msg}
          </div>
        )}

        {pushStatus && !pushStatus.configured && (
          <div className="auth__notice auth__notice--warn mt">
            <p>
              <strong>Falta configurar las claves VAPID en Vercel:</strong> genera un par con{' '}
              <code>npx web-push generate-vapid-keys</code> y añade <code>VAPID_PUBLIC_KEY</code> y{' '}
              <code>VAPID_PRIVATE_KEY</code> en las variables de entorno de tu proyecto en Vercel.
            </p>
          </div>
        )}
      </section>

      <section className="card glass">
        <h2>Importar / Exportar</h2>
        <p className="muted small">
          Exporta toda tu colección en CSV completo (artista, álbum, fecha de lanzamiento, géneros, nota 0.5–5 y 1–10,
          fecha de escucha en el diario, reseña, etiquetas, listas, Top 5, Por escuchar, notas medias, MBID, Spotify ID y
          portada) o importa desde Wavelength o Rate Your Music (RYM).
        </p>
        <div className="settings__export" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.85rem' }}>
          <Button id="settings-export" variant="subtle" loading={busy === 'export'} onClick={doExport}>
            ⬇ Exportar colección completa (CSV)
          </Button>
          <label className="checkbox" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <input
              type="checkbox"
              checked={exportIncludeWatchlist}
              onChange={(e) => setExportIncludeWatchlist(e.target.checked)}
            />
            <span className="small muted">Incluir también «Por escuchar» (watchlist)</span>
          </label>
        </div>

        <details className="unmatched mt-sm mb-md">
          <summary id="settings-rym-helper-toggle">
            🏷️ ¿Cómo importar desde RYM con tus <strong>Tags (etiquetas)</strong> y <strong>Wishlist</strong> de forma 100% segura?
          </summary>
          <div className="stack mt-xs small muted">
            <p>
              El botón <em>«Export your data»</em> (CSV) de RYM incluye notas y Wishlist, pero{' '}
              <strong>no incluye tus etiquetas (Tags)</strong>. En cambio, el botón oficial{' '}
              <strong>«Print this page»</strong> de RYM muestra toda tu colección en una sola página con{' '}
              <strong>artista, álbum, nota, reseña, ownership y todos tus Tags</strong>, sin scripts ni riesgo para tu
              cuenta:
            </p>
            <ol style={{ paddingLeft: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <li>
                Entra a tu colección en <strong>rateyourmusic.com</strong> (en la pestaña que quieras importar: tu
                colección completa, <strong>Catalog</strong>, <strong>Wishlist</strong>, etc.).
              </li>
              <li>
                Haz clic en el botón oficial <strong>«Print this page»</strong> (abajo del listado).
              </li>
              <li>
                Cuando se abra la vista de impresión, pulsa <code>Ctrl + S</code> (o <code>Cmd + S</code> en Mac) y
                guárdala como archivo <code>.html</code> (<em>Página web, solo HTML</em>).
              </li>
              <li>
                Arrastra ese archivo <code>.html</code> al recuadro de abajo. Wavelength importará tus álbumes, notas,
                reseñas, <strong>Tags</strong> y <strong>Wishlist</strong> sin duplicar los que ya tengas (si ya
                importaste tu CSV antes, simplemente fusionará los Tags faltantes).
              </li>
            </ol>
          </div>
        </details>

        <div className="field mb-md">
          <label className="field__label" htmlFor="settings-wishlist-tags">
            Etiquetas de RYM que quieres enviar a «Por escuchar» (puedes añadir varias)
          </label>
          {wishlistTagList.length > 0 && (
            <div className="tag-active-list">
              {wishlistTagList.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="chip chip--xs chip--on"
                  onClick={() => setWishlistTagList((prev) => prev.filter((x) => x !== t))}
                  title={`Quitar #${t}`}
                >
                  #{t} ×
                </button>
              ))}
            </div>
          )}
          <div className="tag-input-row">
            <input
              id="settings-wishlist-tags"
              className="input"
              placeholder="Escribe un tag y pulsa Enter o + (ej: escuchar luego, cola, 2026…)"
              value={wishlistTagDraft}
              onChange={(e) => {
                const val = e.target.value;
                if (val.includes(',') || val.includes(';')) {
                  commitWishlistTagDraft(val);
                } else {
                  setWishlistTagDraft(val);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (wishlistTagDraft.trim()) {
                    e.preventDefault();
                    commitWishlistTagDraft();
                  }
                } else if (e.key === 'Backspace' && !wishlistTagDraft && wishlistTagList.length > 0) {
                  setWishlistTagList((prev) => prev.slice(0, -1));
                }
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="subtle"
              disabled={!wishlistTagDraft.trim()}
              onClick={() => commitWishlistTagDraft()}
            >
              + Añadir
            </Button>
            {file && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy === 'dry' || busy === 'import'}
                onClick={() => {
                  const merged = getEffectiveWishlistTags();
                  commitWishlistTagDraft();
                  pick(file, merged);
                }}
              >
                Reanalizar
              </Button>
            )}
          </div>
          <span className="muted small">
            Las etiquetas habituales (<code>wishlist</code>, <code>por escuchar</code>, <code>pendientes</code>,{' '}
            <code>to listen</code>, <code>backlog</code>…) y el Wishlist oficial de RYM ya se envían
            automáticamente a <strong>Por escuchar</strong> sin añadirlos como escuchados.
          </span>
        </div>

        <div
          id="settings-dropzone"
          className={`dropzone ${drag ? 'dropzone--over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          onClick={() => {
            if (busy === 'dry' || busy === 'import') return;
            fileRef.current?.click();
          }}
          role="button"
          tabIndex={0}
        >
          <input
            ref={fileRef}
            id="settings-file-input"
            type="file"
            accept=".csv,text/csv,.html,.htm,text/html"
            hidden
            onChange={(e) => pick(e.target.files?.[0])}
          />
          {busy === 'dry' || busy === 'import' ? (
            <div className="csv-progress" onClick={(e) => e.stopPropagation()}>
              <div>
                <span className="spinner" />{' '}
                {csvProgress?.phase || (busy === 'dry' ? `Analizando ${file?.name}` : 'Guardando en lote')}
                {csvProgress && csvProgress.total > 0
                  ? ` (${csvProgress.done}/${csvProgress.total} · ${Math.round((csvProgress.done / csvProgress.total) * 100)}%)`
                  : '…'}
              </div>
              {csvProgress && csvProgress.total > 0 && (
                <div className="csv-progress__bar">
                  <div
                    className="csv-progress__fill"
                    style={{ width: `${Math.min(100, Math.round((csvProgress.done / csvProgress.total) * 100))}%` }}
                  />
                </div>
              )}
              {busy === 'dry' && (
                <div className="mt-xs">
                  <Button type="button" size="sm" variant="ghost" onClick={cancelImportAnalysis}>
                    Cancelar análisis
                  </Button>
                </div>
              )}
            </div>
          ) : file ? (
            <>📄 {file.name}</>
          ) : (
            <>
              Arrastra aquí tu archivo CSV o HTML de RYM, o <u>haz clic para elegirlo</u>
            </>
          )}
        </div>

        {preview && (
          <div className="import-preview">
            <div className="import-preview__summary">
              <span className="chip">
                Formato:{' '}
                {preview.format === 'rym-html'
                  ? 'Rate Your Music (Print HTML)'
                  : preview.format === 'rym'
                    ? 'Rate Your Music (CSV)'
                    : 'Wavelength'}
              </span>
              <span className="chip chip--ok">{preview.imported} al diario</span>
              {(preview.watchlistAdded ?? 0) > 0 && (
                <span className="chip chip--ok">{preview.watchlistAdded} a Por escuchar</span>
              )}
              {(preview.tagsUpdated ?? 0) > 0 && (
                <span className="chip chip--ok">{preview.tagsUpdated} con etiquetas a fusionar</span>
              )}
              <span className="chip">{preview.duplicates} duplicados</span>
              <span className="chip">{preview.skipped} omitidos</span>
              <span className="chip chip--warn">{preview.unmatched.length} sin coincidencia</span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Artista</th>
                    <th>Título</th>
                    <th>Nota</th>
                    <th>Etiquetas</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.preview.map((p, i) => (
                    <tr key={i}>
                      <td>{p.artist}</td>
                      <td>{p.title}</td>
                      <td>{p.rating != null ? p.rating : p.wantOnly ? '–' : 'Sin nota'}</td>
                      <td>{p.tags && p.tags.length > 0 ? p.tags.map((t) => `#${t}`).join(' ') : '–'}</td>
                      <td>
                        {!p.mbid ? (
                          <span className="warn">✗ Sin coincidencia</span>
                        ) : p.wantOnly ? (
                          <span className="ok">✓ Por escuchar</span>
                        ) : p.tagsMergeOnly ? (
                          <span className="ok">✓ Fusionar tags</span>
                        ) : p.rating == null ? (
                          <span className="ok">✓ Escuchado</span>
                        ) : (
                          <span className="ok">✓ Encontrado</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.unmatched.length > 0 && (
              <details className="unmatched">
                <summary id="settings-unmatched-toggle">Ver filas sin coincidencia ({preview.unmatched.length})</summary>
                <ul>
                  {preview.unmatched.map((u) => (
                    <li key={u.row}>
                      Fila {u.row}: {u.artist} — {u.title}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <div className="modal__actions">
              <Button
                id="settings-import-cancel"
                variant="ghost"
                onClick={() => {
                  setPreview(null);
                  setFile(null);
                }}
              >
                Cancelar
              </Button>
              <Button id="settings-import-confirm" loading={busy === 'import'} onClick={confirmImport}>
                Confirmar importación
              </Button>
            </div>
          </div>
        )}

        {result && (
          <div className="toast toast--ok toast--inline">
            Importación completada: <strong>{result.imported}</strong> al diario
            {(result.watchlistAdded ?? 0) > 0 && (
              <>
                , <strong>{result.watchlistAdded}</strong> a Por escuchar
              </>
            )}
            {(result.tagsUpdated ?? 0) > 0 && (
              <>
                , <strong>{result.tagsUpdated}</strong> con etiquetas fusionadas
              </>
            )}
            , {result.duplicates} duplicadas, {result.skipped} omitidas, {result.unmatched.length} sin coincidencia
            {(result.failedCount ?? 0) > 0 && (
              <>
                , <strong>{result.failedCount}</strong> con error al guardar
              </>
            )}
            .
          </div>
        )}
      </section>

      {/* ZONA DE PELIGRO: REINICIAR COLECCIÓN */}
      <section className="card settings-card" style={{ borderColor: 'rgba(239, 68, 68, 0.35)' }}>
        <div className="bug-settings-row">
          <div>
            <h2>⚠️ Reiniciar colección de álbumes</h2>
            <p className="muted small">
              Elimina todos tus álbumes escuchados, valoraciones, reseñas, etiquetas y entradas del diario.
              Tu cuenta, perfil y seguidores se mantienen intactos. Esta acción no se puede deshacer.
            </p>
          </div>
          <Button
            id="settings-reset-collection"
            variant="danger"
            size="sm"
            onClick={() => {
              setResetConfirmText('');
              setResetIncludeWatchlist(false);
              setResetModalOpen(true);
            }}
          >
            🗑️ Reiniciar colección
          </Button>
        </div>
      </section>

      {/* REPORTAR UN BUG */}
      <section className="card settings-card">
        <div className="bug-settings-row">
          <div>
            <h2>🐛 Reportar un problema</h2>
            <p className="muted small">
              ¿Has encontrado algún fallo, algo que no carga o un error visual? Avísanos directamente desde aquí.
            </p>
          </div>
          <Button
            id="settings-report-bug"
            variant="subtle"
            size="sm"
            onClick={() => setBugModalOpen(true)}
          >
            🐛 Reportar un bug
          </Button>
        </div>
      </section>

      {/* BUZÓN DE BUGS (SOLO CREADOR) */}
      {isCreator && (
        <section className="card settings-card bug-inbox">
          <div className="bug-inbox__head">
            <div>
              <h2>
                📥 Buzón de bugs{' '}
                {bugReports && (
                  <span className="bug-inbox__badge">
                    {bugReports.filter((b) => b.status === 'open').length} pendientes
                  </span>
                )}
              </h2>
              <p className="muted small">Solo visible para tu cuenta de creador.</p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              loading={loadingBugs}
              onClick={loadBugReports}
            >
              ↻ Actualizar
            </Button>
          </div>

          <div className="bug-inbox__filters">
            {(
              [
                ['open', 'Pendientes'],
                ['in_progress', 'En revisión'],
                ['resolved', 'Resueltos'],
                ['all', 'Todos'],
              ] as const
            ).map(([val, label]) => {
              const count =
                bugReports == null
                  ? 0
                  : val === 'all'
                    ? bugReports.length
                    : bugReports.filter((b) => b.status === val).length;
              return (
                <button
                  key={val}
                  type="button"
                  className={`chip chip--toggle ${bugFilter === val ? 'chip--on' : ''}`}
                  onClick={() => setBugFilter(val)}
                >
                  {label} ({count})
                </button>
              );
            })}
          </div>

          {bugError && <div className="toast toast--err toast--inline">{bugError}</div>}

          {bugReports === null ? (
            <p className="muted small">Cargando reportes…</p>
          ) : (() => {
            const visible =
              bugFilter === 'all' ? bugReports : bugReports.filter((b) => b.status === bugFilter);
            if (visible.length === 0) {
              return (
                <p className="muted small">
                  {bugFilter === 'open'
                    ? 'No hay bugs pendientes ahora mismo.'
                    : 'No hay reportes en esta vista.'}
                </p>
              );
            }
            return (
              <div className="bug-inbox__list">
                {visible.map((b) => {
                  const catLabel =
                    BUG_CATEGORIES.find((c) => c.value === b.category)?.label || b.category;
                  return (
                    <article key={b.id} className={`bug-card bug-card--${b.status}`}>
                      <div className="bug-card__top">
                        <div className="bug-card__tags">
                          <span className="bug-card__cat">{catLabel}</span>
                          <span className="muted small">
                            @{b.username} · {formatDate(b.createdAt)}
                          </span>
                        </div>
                        <div className="bug-card__controls">
                          <select
                            aria-label={`Estado del bug ${b.title}`}
                            className="input input--compact bug-card__status-select"
                            value={b.status}
                            onChange={async (e) => {
                              const next = e.target.value as BugReportStatus;
                              setBugReports((prev) =>
                                prev ? prev.map((x) => (x.id === b.id ? { ...x, status: next } : x)) : prev
                              );
                              try {
                                await api.updateBugReportStatus(b.id, next);
                              } catch (err) {
                                setToast({ type: 'err', msg: api.errorMessage(err) });
                                loadBugReports();
                              }
                            }}
                          >
                            <option value="open">Pendiente</option>
                            <option value="in_progress">En revisión</option>
                            <option value="resolved">Resuelto</option>
                          </select>
                          <button
                            type="button"
                            className="notif-item__trash"
                            title="Eliminar reporte"
                            aria-label={`Eliminar reporte ${b.title}`}
                            onClick={async () => {
                              setBugReports((prev) => (prev ? prev.filter((x) => x.id !== b.id) : prev));
                              try {
                                await api.deleteBugReport(b.id);
                              } catch (err) {
                                setToast({ type: 'err', msg: api.errorMessage(err) });
                                loadBugReports();
                              }
                            }}
                          >
                            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 6h18" />
                              <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                            </svg>
                          </button>
                        </div>
                      </div>

                      <h3 className="bug-card__title">{b.title}</h3>
                      <p className="bug-card__desc">{b.description}</p>

                      {(b.pageUrl || b.deviceInfo) && (
                        <div className="bug-card__meta muted small">
                          {b.pageUrl && <code>{b.pageUrl}</code>}
                          {b.pageUrl && b.deviceInfo && ' · '}
                          {b.deviceInfo && <span>{b.deviceInfo}</span>}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            );
          })()}
        </section>
      )}

      <BugReportModal
        open={bugModalOpen}
        onClose={() => {
          setBugModalOpen(false);
          if (isCreator) loadBugReports();
        }}
      />

      {resetModalOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !resetBusy) setResetModalOpen(false);
          }}
        >
          <form
            className="modal stack"
            role="dialog"
            aria-modal="true"
            aria-label="Reiniciar colección de álbumes"
            onSubmit={handleResetCollection}
          >
            {!resetBusy && (
              <button
                type="button"
                className="modal__close"
                onClick={() => setResetModalOpen(false)}
                aria-label="Cerrar"
              >
                ×
              </button>
            )}
            <div>
              <span className="eyebrow" style={{ color: '#f87171' }}>
                ACCIÓN IRREVERSIBLE
              </span>
              <h2>¿Reiniciar toda tu colección?</h2>
              <p className="muted small">
                Se borrarán permanentemente todos los álbumes escuchados, notas, reseñas, etiquetas y entradas
                del diario de <strong>@{user?.username}</strong>.
              </p>
            </div>

            <label className="checkbox" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <input
                type="checkbox"
                checked={resetIncludeWatchlist}
                disabled={resetBusy}
                onChange={(e) => setResetIncludeWatchlist(e.target.checked)}
              />
              <span className="small">Vaciar también mi lista «Por escuchar» (watchlist)</span>
            </label>

            <Input
              id="settings-reset-confirm-input"
              label="Escribe REINICIAR para confirmar"
              placeholder="REINICIAR"
              value={resetConfirmText}
              disabled={resetBusy}
              autoFocus
              onChange={(e) => setResetConfirmText(e.target.value)}
            />

            {resetBusy && resetProgress && (
              <div className="csv-progress">
                <div>
                  <span className="spinner" />{' '}
                  {resetProgress.total > 0
                    ? `Eliminando entradas (${resetProgress.deleted}/${resetProgress.total})…`
                    : 'Preparando borrado…'}
                </div>
                {resetProgress.total > 0 && (
                  <div className="csv-progress__bar">
                    <div
                      className="csv-progress__fill"
                      style={{
                        width: `${Math.min(100, Math.round((resetProgress.deleted / resetProgress.total) * 100))}%`,
                      }}
                    />
                  </div>
                )}
              </div>
            )}

            <div className="modal__actions">
              <Button
                type="button"
                variant="ghost"
                disabled={resetBusy}
                onClick={() => setResetModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                id="settings-reset-confirm-btn"
                type="submit"
                variant="danger"
                loading={resetBusy}
                disabled={resetConfirmText.trim().toUpperCase() !== 'REINICIAR'}
              >
                Eliminar toda la colección
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
