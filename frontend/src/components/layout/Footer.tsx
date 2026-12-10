import { useState } from 'react';
import BugReportModal from '../common/BugReportModal';

export default function Footer() {
  const [bugOpen, setBugOpen] = useState(false);

  return (
    <footer className="footer">
      <div className="container footer__inner">
        <span>© {new Date().getFullYear()} Wavelength · Tu diario musical</span>
        <div className="footer__right">
          <span className="muted">Datos de MusicBrainz y Cover Art Archive · Integración con Spotify</span>
          <button
            type="button"
            id="footer-report-bug"
            className="footer__bug-btn"
            onClick={() => setBugOpen(true)}
          >
            🐛 Reportar un bug
          </button>
        </div>
      </div>
      <BugReportModal open={bugOpen} onClose={() => setBugOpen(false)} />
    </footer>
  );
}
