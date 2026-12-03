export default function Footer() {
  return (
    <footer className="footer">
      <div className="container footer__inner">
        <span>© {new Date().getFullYear()} Wavelength · Tu diario musical</span>
        <span className="muted">Datos de MusicBrainz y Cover Art Archive · Integración con Spotify</span>
      </div>
    </footer>
  );
}
