import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as api from '../services/api';
import { useAuth } from '../context/AuthContext';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import type { CsvImportResult } from '../types';

export default function Settings() {
  const { user, setUser, refreshUser } = useAuth();
  const [params, setParams] = useSearchParams();
  const [bio, setBio] = useState(user?.bio || '');
  const [avatar, setAvatar] = useState(user?.profilePicture || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<CsvImportResult | null>(null);
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [busy, setBusy] = useState<'' | 'dry' | 'import' | 'export' | 'unlink'>('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { document.title = 'Ajustes · Wavelength'; }, []);
  useEffect(() => { setBio(user?.bio || ''); setAvatar(user?.profilePicture || ''); }, [user]);

  useEffect(() => {
    const s = params.get('spotify');
    if (!s) return;
    if (s === 'connected') { setToast({ type: 'ok', msg: '¡Spotify conectado correctamente!' }); refreshUser(); }
    else setToast({ type: 'err', msg: 'No se pudo conectar con Spotify.' });
    params.delete('spotify');
    setParams(params, { replace: true });
  }, [params, setParams, refreshUser]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      setUser(await api.updateMe({ bio, profilePicture: avatar }));
      setToast({ type: 'ok', msg: 'Perfil actualizado' });
    } catch (err) { setToast({ type: 'err', msg: api.errorMessage(err) }); }
    finally { setSavingProfile(false); }
  };

  const unlink = async () => {
    setBusy('unlink');
    try { await api.disconnectSpotify(); await refreshUser(); setToast({ type: 'ok', msg: 'Spotify desconectado' }); }
    catch (err) { setToast({ type: 'err', msg: api.errorMessage(err) }); }
    finally { setBusy(''); }
  };

  const doExport = async () => {
    setBusy('export');
    try {
      const blob = await api.exportCsv();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wavelength-${user?.username}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) { setToast({ type: 'err', msg: api.errorMessage(err) }); }
    finally { setBusy(''); }
  };

  const pick = (f: File | undefined) => {
    if (!f) return;
    setFile(f); setPreview(null); setResult(null); setBusy('dry');
    api.importCsv(f, true).then(setPreview).catch((err) => setToast({ type: 'err', msg: api.errorMessage(err) })).finally(() => setBusy(''));
  };

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); };

  const confirmImport = async () => {
    if (!file) return;
    setBusy('import');
    try { setResult(await api.importCsv(file, false)); setPreview(null); setFile(null); }
    catch (err) { setToast({ type: 'err', msg: api.errorMessage(err) }); }
    finally { setBusy(''); }
  };

  return (
    <div className="container page settings">
      <h1 className="page-title">Ajustes</h1>
      {toast && <div className={`toast toast--${toast.type}`} role="status">{toast.msg}</div>}

      <section className="card glass">
        <h2>Perfil</h2>
        <form className="stack" onSubmit={saveProfile}>
          <div className="settings__avatar-row">
            {avatar ? <img src={avatar} alt="" className="avatar avatar--lg" /> : <span className="avatar avatar--lg avatar--letter">{user?.username[0]?.toUpperCase()}</span>}
            <Input id="settings-avatar" label="URL de la imagen de perfil" className="grow" value={avatar} onChange={(e) => setAvatar(e.target.value)} placeholder="https://…" />
          </div>
          <label className="field" htmlFor="settings-bio">
            <span className="field__label">Bio</span>
            <textarea id="settings-bio" className="input" rows={3} maxLength={300} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Cuéntanos qué escuchas…" />
          </label>
          <div><Button id="settings-save-profile" type="submit" loading={savingProfile}>Guardar cambios</Button></div>
        </form>
      </section>

      <section className="card glass">
        <h2>Conexiones</h2>
        <div className="connection">
          <div className="connection__logo" aria-hidden>
            <svg viewBox="0 0 24 24" width="28" height="28"><circle cx="12" cy="12" r="12" fill="#1DB954" /><path d="M6.5 9.5c3.8-1.1 8-.8 11.2 1M7 12.6c3.2-.9 6.6-.6 9.4.9M7.6 15.5c2.6-.7 5.2-.5 7.4.7" stroke="#0b0b12" strokeWidth="1.6" fill="none" strokeLinecap="round" /></svg>
          </div>
          <div className="grow">
            <strong>Spotify</strong>
            <p className="muted small">
              {user?.spotify?.connected
                ? `Conectado${user.spotify.displayName ? ` como ${user.spotify.displayName}` : ''}. Verás lo que suena ahora, tus tops y sugerencias automáticas.`
                : 'Conecta tu cuenta para ver lo que escuchas en tiempo real y recibir sugerencias para tu diario.'}
            </p>
          </div>
          {user?.spotify?.connected ? (
            <Button id="settings-spotify-unlink" variant="danger" loading={busy === 'unlink'} onClick={unlink}>Desconectar</Button>
          ) : (
            <Button id="settings-spotify-link" onClick={() => { window.location.href = api.spotifyLoginUrl(); }}>Conectar Spotify</Button>
          )}
        </div>
      </section>

      <section className="card glass">
        <h2>Importar / Exportar</h2>
        <p className="muted small">Exporta tu diario en CSV o importa desde Wavelength o Rate Your Music (RYM).</p>
        <div className="settings__export">
          <Button id="settings-export" variant="ghost" loading={busy === 'export'} onClick={doExport}>⬇ Exportar CSV</Button>
        </div>

        <div
          id="settings-dropzone"
          className={`dropzone ${drag ? 'dropzone--over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          onClick={() => fileRef.current?.click()}
          role="button"
          tabIndex={0}
        >
          <input ref={fileRef} id="settings-file-input" type="file" accept=".csv,text/csv" hidden onChange={(e) => pick(e.target.files?.[0])} />
          {busy === 'dry' ? <><span className="spinner" /> Analizando {file?.name}…</> : file ? <>📄 {file.name}</> : <>Arrastra aquí tu archivo CSV o <u>haz clic para elegirlo</u></>}
        </div>

        {preview && (
          <div className="import-preview">
            <div className="import-preview__summary">
              <span className="chip">Formato: {preview.format === 'rym' ? 'Rate Your Music' : 'Wavelength'}</span>
              <span className="chip chip--ok">{preview.imported} a importar</span>
              <span className="chip">{preview.duplicates} duplicados</span>
              <span className="chip">{preview.skipped} omitidos</span>
              <span className="chip chip--warn">{preview.unmatched.length} sin coincidencia</span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Artista</th><th>Título</th><th>Nota</th><th>Estado</th></tr></thead>
                <tbody>
                  {preview.preview.map((p, i) => (
                    <tr key={i}>
                      <td>{p.artist}</td><td>{p.title}</td><td>{p.rating ?? '–'}</td>
                      <td>{p.mbid ? <span className="ok">✓ Encontrado</span> : <span className="warn">✗ Sin coincidencia</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.unmatched.length > 0 && (
              <details className="unmatched">
                <summary id="settings-unmatched-toggle">Ver filas sin coincidencia ({preview.unmatched.length})</summary>
                <ul>{preview.unmatched.map((u) => <li key={u.row}>Fila {u.row}: {u.artist} — {u.title}</li>)}</ul>
              </details>
            )}
            <div className="modal__actions">
              <Button id="settings-import-cancel" variant="ghost" onClick={() => { setPreview(null); setFile(null); }}>Cancelar</Button>
              <Button id="settings-import-confirm" loading={busy === 'import'} onClick={confirmImport}>Confirmar importación</Button>
            </div>
          </div>
        )}

        {result && (
          <div className="toast toast--ok toast--inline">
            Importación completada: <strong>{result.imported}</strong> importadas, {result.duplicates} duplicadas, {result.skipped} omitidas, {result.unmatched.length} sin coincidencia.
          </div>
        )}
      </section>
    </div>
  );
}
