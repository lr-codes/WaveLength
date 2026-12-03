import { useRef } from 'react';
import { Link } from 'react-router-dom';
import StarRating from '../common/StarRating';
import { useAlbumTransition } from '../../context/AlbumTransitionContext';
import { FALLBACK_COVER, yearOf } from '../../utils/helpers';

interface AlbumCardProps {
  mbid?: string | null;
  title: string;
  artist: string;
  coverImage?: string;
  releaseDate?: string;
  rating?: number | null;
  badge?: string;
  onClick?: () => void;
  id?: string;
}

export default function AlbumCard({
  mbid,
  title,
  artist,
  coverImage,
  releaseDate,
  rating,
  badge,
  onClick,
  id,
}: AlbumCardProps) {
  const { openAlbum } = useAlbumTransition();
  const coverRef = useRef<HTMLDivElement>(null);

  const body = (
    <>
      <div className="album-card__cover" ref={coverRef}>
        <img
          src={coverImage || FALLBACK_COVER}
          alt={`Portada de ${title}`}
          loading="lazy"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = FALLBACK_COVER;
          }}
        />
        {badge && <span className="album-card__badge">{badge}</span>}
      </div>
      <div className="album-card__meta">
        <h3 className="album-card__title" title={title}>
          {title}
        </h3>
        <p className="album-card__artist">
          {artist}
          {releaseDate && <span className="muted"> · {yearOf(releaseDate)}</span>}
        </p>
        {rating != null && <StarRating value={rating} size={14} />}
      </div>
    </>
  );

  if (mbid && !onClick) {
    return (
      <Link
        id={id}
        to={`/album/${mbid}`}
        className="album-card"
        onClick={(e) =>
          openAlbum(
            { mbid, title, artist, coverImage, releaseDate },
            coverRef.current || e.currentTarget,
            e
          )
        }
      >
        {body}
      </Link>
    );
  }
  return (
    <button id={id} type="button" className="album-card album-card--btn" onClick={onClick}>
      {body}
    </button>
  );
}
