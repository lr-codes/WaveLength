import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import StarRating from '../common/StarRating';
import * as api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useAlbumTransition } from '../../context/AlbumTransitionContext';
import { useLongPressOverlays } from '../../context/LongPressContext';
import { useLongPress } from '../../hooks/useLongPress';
import { entryUsername, FALLBACK_COVER, formatDate, normalizeTag } from '../../utils/helpers';
import type { LogEntry, ReviewReply } from '../../types';

interface Props {
  entry: LogEntry;
  showUser?: boolean;
  showAlbum?: boolean;
  showReviewActions?: boolean;
  onEdit?: (entry: LogEntry) => void;
  onDelete?: (id: string) => void;
  onLikeChange?: (id: string, liked: boolean, count: number) => void;
}

const LONG_REVIEW_LIMIT = 280;

/** Una fila de diario o reseña comunitaria con soporte para edición, likes, spoilers y expansión. */
export default function EntryRow({
  entry,
  showUser,
  showAlbum = true,
  showReviewActions = false,
  onEdit,
  onDelete,
  onLikeChange,
}: Props) {
  const { user } = useAuth();
  const { openAlbum } = useAlbumTransition();
  const { openUserPeek, openEntryActions } = useLongPressOverlays();
  const navigate = useNavigate();
  const coverRef = useRef<HTMLAnchorElement>(null);

  const username = entryUsername(entry);
  const avatar = typeof entry.user === 'string' ? undefined : entry.user?.profilePicture;
  const a = entry.album;

  const entryOwnerId = typeof entry.user === 'string' ? entry.user : entry.user?._id;
  const isOwn = Boolean(
    user && (entryOwnerId === user._id || (username && username.toLowerCase() === user.username.toLowerCase()))
  );

  const entryLongPress = useLongPress(() => {
    openEntryActions({ entry, isOwn, onEdit, onDelete });
  });

  const userPeekPress = useLongPress(
    () => {
      if (!username) return;
      openUserPeek({ username, profilePicture: avatar });
    },
    { disabled: !username }
  );

  const isSpoiler = Boolean(entry.tags?.some((t) => normalizeTag(t) === 'spoiler'));
  const visibleTags = Array.from(
    new Set(
      (entry.tags || [])
        .map(normalizeTag)
        .filter((t) => t && t !== 'spoiler' && t !== '__no_diary')
    )
  );
  const tagOwner = username || (typeof entry.user === 'string' && user && entry.user === user._id ? user.username : user?.username || '');

  const [revealed, setRevealed] = useState(!isSpoiler);
  const [expanded, setExpanded] = useState(false);
  const [likedByMe, setLikedByMe] = useState(Boolean(entry.likedByMe));
  const [likesCount, setLikesCount] = useState(entry.likesCount || 0);
  const [likeBusy, setLikeBusy] = useState(false);
  const [likePop, setLikePop] = useState(false);

  const [repliesOpen, setRepliesOpen] = useState(false);
  const [replies, setReplies] = useState<ReviewReply[] | null>(null);
  const [repliesLoading, setRepliesLoading] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyError, setReplyError] = useState('');

  const handleToggleReplies = async () => {
    const next = !repliesOpen;
    setRepliesOpen(next);
    if (next && replies === null) {
      setRepliesLoading(true);
      try {
        const list = await api.getReviewReplies(entry._id);
        setReplies(list);
      } catch {
        setReplies([]);
      } finally {
        setRepliesLoading(false);
      }
    }
  };

  const handleSubmitReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('/login');
      return;
    }
    const text = replyDraft.trim();
    if (!text || replyBusy) return;
    setReplyBusy(true);
    setReplyError('');
    try {
      const created = await api.createReviewReply(entry._id, text);
      setReplies((prev) => [...(prev || []), created]);
      setReplyDraft('');
    } catch (err) {
      setReplyError(api.errorMessage(err, 'No se pudo enviar la respuesta.'));
    } finally {
      setReplyBusy(false);
    }
  };

  const handleDeleteReply = async (replyId: string) => {
    try {
      await api.deleteReviewReply(replyId);
      setReplies((prev) => (prev ? prev.filter((r) => r.id !== replyId) : prev));
    } catch {
      // ignore
    }
  };

  const reviewText = entry.review || '';
  const isLong = reviewText.length > LONG_REVIEW_LIMIT;
  const shownReview = expanded || !isLong ? reviewText : `${reviewText.slice(0, LONG_REVIEW_LIMIT).trimEnd()}…`;

  const handleToggleLike = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    if (likeBusy) return;

    const prevLiked = likedByMe;
    const prevCount = likesCount;
    const nextLiked = !prevLiked;
    const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

    setLikedByMe(nextLiked);
    setLikesCount(nextCount);
    if (nextLiked) {
      setLikePop(true);
      window.setTimeout(() => setLikePop(false), 320);
    }

    setLikeBusy(true);
    try {
      const res = await api.toggleReviewLike(entry._id);
      setLikedByMe(res.liked);
      setLikesCount(res.count);
      onLikeChange?.(entry._id, res.liked, res.count);
    } catch {
      setLikedByMe(prevLiked);
      setLikesCount(prevCount);
    } finally {
      setLikeBusy(false);
    }
  };

  return (
    <article
      className={`entry ${entryLongPress.pressing ? 'is-pressing' : ''}`}
      {...entryLongPress.handlers}
      onClick={(e) => {
        entryLongPress.consumeClick(e);
      }}
    >
      {showAlbum && a && (
        <Link
          ref={coverRef}
          to={`/album/${a.mbid}`}
          className="entry__cover"
          onClick={(e) =>
            openAlbum(
              {
                mbid: a.mbid,
                title: a.title,
                artist: a.artist,
                coverImage: a.coverImage,
                releaseDate: a.releaseDate,
              },
              coverRef.current,
              e
            )
          }
        >
          <img
            src={a.coverImage || FALLBACK_COVER}
            alt={`Portada de ${a.title}`}
            loading="lazy"
            onError={(e) => {
              e.currentTarget.src = FALLBACK_COVER;
            }}
          />
        </Link>
      )}
      <div className="entry__body">
        <div className="entry__top">
          {showAlbum && a && (
            <Link
              to={`/album/${a.mbid}`}
              className="entry__title"
              onClick={(e) =>
                openAlbum(
                  {
                    mbid: a.mbid,
                    title: a.title,
                    artist: a.artist,
                    coverImage: a.coverImage,
                    releaseDate: a.releaseDate,
                  },
                  coverRef.current || e.currentTarget,
                  e
                )
              }
            >
              {a.title} <span className="muted">· {a.artist}</span>
            </Link>
          )}
          {showUser && username && (
            <Link
              to={`/u/${username}`}
              className="entry__user entry__user--with-avatar"
              onPointerDown={(e) => {
                e.stopPropagation();
                userPeekPress.handlers.onPointerDown(e);
              }}
              onPointerMove={userPeekPress.handlers.onPointerMove}
              onPointerUp={userPeekPress.handlers.onPointerUp}
              onPointerCancel={userPeekPress.handlers.onPointerCancel}
              onPointerLeave={userPeekPress.handlers.onPointerLeave}
              onContextMenu={(e) => {
                e.stopPropagation();
                userPeekPress.handlers.onContextMenu(e);
              }}
              onClick={(e) => {
                if (userPeekPress.consumeClick(e)) return;
              }}
            >
              {avatar ? (
                <img src={avatar} alt="" className="entry__avatar" />
              ) : (
                <span className="entry__avatar entry__avatar--letter">{username[0]?.toUpperCase()}</span>
              )}
              <span>@{username}</span>
            </Link>
          )}
        </div>

        <div className="entry__meta">
          {entry.rating != null && <StarRating value={entry.rating} size={14} />}
          {entry.liked && (
            <span className="like" title="Álbum favorito">
              ♥
            </span>
          )}
          {entry.relisten && <span className="chip chip--xs">↻ reescucha</span>}
          <time className="muted" dateTime={entry.listenedAt}>
            {formatDate(entry.listenedAt)}
          </time>
        </div>

        {reviewText && (
          <div className="entry__review-wrap">
            {!revealed ? (
              <button
                type="button"
                className="spoiler-gate"
                onClick={() => setRevealed(true)}
              >
                ⚠ Esta reseña contiene spoilers o notas detalladas — <u>pulsar para leer</u>
              </button>
            ) : (
              <>
                <p className="entry__review">{shownReview}</p>
                {isLong && (
                  <button
                    type="button"
                    className="entry__expand"
                    onClick={() => setExpanded((x) => !x)}
                  >
                    {expanded ? 'Mostrar menos' : 'Leer reseña completa'}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {visibleTags.length > 0 && (
          <div className="tags">
            {visibleTags.map((t) =>
              tagOwner ? (
                <Link
                  key={t}
                  to={`/u/${tagOwner}?tab=tags&tag=${encodeURIComponent(t)}`}
                  className="chip chip--xs chip--tag-link"
                >
                  #{t}
                </Link>
              ) : (
                <span key={t} className="chip chip--xs">
                  #{t}
                </span>
              )
            )}
          </div>
        )}

        {(showReviewActions || Boolean(reviewText)) && (
          <div className="entry__footer">
            <button
              type="button"
              className={`review-like-btn ${likedByMe ? 'review-like-btn--on' : ''} ${likePop ? 'review-like-btn--pop' : ''}`}
              onClick={handleToggleLike}
              disabled={likeBusy}
              aria-pressed={likedByMe}
              title={likedByMe ? 'Quitar me gusta' : 'Me gusta esta reseña'}
            >
              <span>{likedByMe ? '♥' : '♡'}</span>
              <span>{likesCount > 0 ? likesCount : 'Útil'}</span>
            </button>
            <button
              type="button"
              className={`review-like-btn ${repliesOpen ? 'review-like-btn--on' : ''}`}
              onClick={handleToggleReplies}
              aria-expanded={repliesOpen}
              title="Ver o escribir respuestas a esta reseña"
            >
              <span>💬</span>
              <span>{replies && replies.length > 0 ? replies.length : 'Responder'}</span>
            </button>
          </div>
        )}

        {repliesOpen && (
          <div className="entry__replies" onClick={(e) => e.stopPropagation()}>
            {repliesLoading ? (
              <p className="muted small">Cargando respuestas…</p>
            ) : replies && replies.length > 0 ? (
              <div className="entry__replies-list">
                {replies.map((r) => {
                  const isMine = Boolean(user && r.user._id === user._id);
                  return (
                    <div key={r.id} className="entry__reply-item">
                      <div className="entry__reply-head">
                        <Link to={`/u/${r.user.username}`} className="entry__reply-user">
                          @{r.user.username}
                        </Link>
                        <time className="muted small">{formatDate(r.createdAt)}</time>
                        {isMine && (
                          <button
                            type="button"
                            className="entry__reply-del"
                            onClick={() => handleDeleteReply(r.id)}
                            title="Eliminar respuesta"
                            aria-label="Eliminar respuesta"
                          >
                            ×
                          </button>
                        )}
                      </div>
                      <p className="entry__reply-body">{r.body}</p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="muted small">Aún no hay respuestas. ¡Sé el primero en comentar!</p>
            )}

            <form className="entry__reply-form" onSubmit={handleSubmitReply}>
              <input
                type="text"
                className="input input--compact"
                placeholder={user ? 'Escribe una respuesta…' : 'Inicia sesión para responder…'}
                maxLength={1000}
                value={replyDraft}
                onChange={(e) => setReplyDraft(e.target.value)}
                onFocus={() => {
                  if (!user) navigate('/login');
                }}
              />
              <button
                type="submit"
                className="btn btn--primary btn--sm"
                disabled={replyBusy || !replyDraft.trim()}
              >
                {replyBusy ? '…' : 'Enviar'}
              </button>
            </form>
            {replyError && <p className="error small">{replyError}</p>}
          </div>
        )}
      </div>

      {(onEdit || onDelete) && (
        <div className="entry__actions">
          {onEdit && (
            <button
              type="button"
              id={`entry-edit-${entry._id}`}
              className="icon-btn"
              aria-label="Editar entrada"
              title="Editar"
              onClick={() => onEdit(entry)}
            >
              ✎
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              id={`entry-delete-${entry._id}`}
              className="icon-btn"
              aria-label="Eliminar entrada"
              title="Eliminar"
              onClick={() => onDelete(entry._id)}
            >
              🗑
            </button>
          )}
        </div>
      )}
    </article>
  );
}
