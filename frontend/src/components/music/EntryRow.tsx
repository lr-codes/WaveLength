import { Link } from 'react-router-dom';
import StarRating from '../common/StarRating';
import { entryUsername, FALLBACK_COVER, formatDate } from '../../utils/helpers';
import type { LogEntry } from '../../types';

interface Props {
  entry: LogEntry;
  showUser?: boolean;
  showAlbum?: boolean;
  onDelete?: (id: string) => void;
}

/** One diary/activity row. */
export default function EntryRow({ entry, showUser, showAlbum = true, onDelete }: Props) {
  const username = entryUsername(entry);
  const a = entry.album;
  return (
    <article className="entry">
      {showAlbum && a && (
        <Link to={`/album/${a.mbid}`} className="entry__cover">
          <img src={a.coverImage || FALLBACK_COVER} alt={`Portada de ${a.title}`} loading="lazy" onError={(e) => { e.currentTarget.src = FALLBACK_COVER; }} />
        </Link>
      )}
      <div className="entry__body">
        <div className="entry__top">
          {showAlbum && a && (
            <Link to={`/album/${a.mbid}`} className="entry__title">{a.title} <span className="muted">· {a.artist}</span></Link>
          )}
          {showUser && username && <Link to={`/u/${username}`} className="entry__user">@{username}</Link>}
        </div>
        <div className="entry__meta">
          {entry.rating != null && <StarRating value={entry.rating} size={14} />}
          {entry.liked && <span className="like" title="Me gusta">♥</span>}
          {entry.relisten && <span className="chip chip--xs">↻ re-escucha</span>}
          <time className="muted" dateTime={entry.listenedAt}>{formatDate(entry.listenedAt)}</time>
        </div>
        {entry.review && <p className="entry__review">{entry.review}</p>}
        {entry.tags?.length > 0 && (
          <div className="tags">{entry.tags.map((t) => <span key={t} className="chip chip--xs">#{t}</span>)}</div>
        )}
      </div>
      {onDelete && (
        <button type="button" id={`entry-delete-${entry._id}`} className="icon-btn" aria-label="Eliminar entrada" onClick={() => onDelete(entry._id)}>🗑</button>
      )}
    </article>
  );
}
