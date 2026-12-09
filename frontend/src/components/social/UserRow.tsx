import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useLongPressOverlays } from '../../context/LongPressContext';
import { useLongPress } from '../../hooks/useLongPress';
import { isCreatorAccount } from '../../utils/helpers';
import type { UserSummary } from '../../types';

interface Props {
  person: UserSummary;
  onFollowChange?: (userId: string, following: boolean) => void;
  onNavigate?: () => void;
}

/** Tarjeta/fila compacta de usuario con avatar, estado "Escuchando ahora" y botón Seguir/Siguiendo. */
export default function UserRow({ person, onFollowChange, onNavigate }: Props) {
  const { user: me } = useAuth();
  const { openUserPeek } = useLongPressOverlays();
  const navigate = useNavigate();
  const [following, setFollowing] = useState(Boolean(person.isFollowing));
  const [busy, setBusy] = useState(false);

  const peekPress = useLongPress(() => {
    openUserPeek({
      username: person.username,
      profilePicture: person.profilePicture,
      bio: person.bio,
    });
  });

  const isMe = Boolean(me && me._id === person._id);

  const handleToggle = async () => {
    if (!me) {
      onNavigate?.();
      navigate('/login');
      return;
    }
    if (busy || isMe) return;

    const prev = following;
    const next = !prev;
    setFollowing(next);
    setBusy(true);
    try {
      if (next) {
        await api.followUser(person._id);
      } else {
        await api.unfollowUser(person._id);
      }
      onFollowChange?.(person._id, next);
    } catch (err) {
      setFollowing(prev);
      alert(api.errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`user-row ${peekPress.pressing ? 'is-pressing' : ''}`}>
      <Link
        to={`/u/${person.username}`}
        className="user-row__link"
        {...peekPress.handlers}
        onClick={(e) => {
          if (peekPress.consumeClick(e)) return;
          onNavigate?.();
        }}
      >
        {person.profilePicture ? (
          <img src={person.profilePicture} alt={`@${person.username}`} className="avatar user-row__avatar" />
        ) : (
          <span className="avatar avatar--letter user-row__avatar">
            {person.username[0]?.toUpperCase()}
          </span>
        )}
        <div className="user-row__info">
          <div className="user-row__name-row">
            <strong className="user-row__name">@{person.username}</strong>
            {isCreatorAccount(person.username) && (
              <span className="creator-badge creator-badge--sm">Creador y Desarrollador</span>
            )}
          </div>
          {person.currentlyListening ? (
            <span className="user-row__listening">
              🎧 {person.currentlyListening.title} · {person.currentlyListening.artist}
            </span>
          ) : person.bio ? (
            <span className="user-row__bio">{person.bio}</span>
          ) : (
            <span className="user-row__bio muted">Perfil de Wavelength</span>
          )}
        </div>
      </Link>

      {!isMe && (
        <button
          type="button"
          className={`btn btn--sm ${following ? 'btn--subtle' : 'btn--primary'}`}
          disabled={busy}
          onClick={handleToggle}
        >
          {following ? 'Siguiendo' : 'Seguir'}
        </button>
      )}
    </div>
  );
}
