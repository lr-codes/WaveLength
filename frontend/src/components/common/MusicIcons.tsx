interface IconProps {
  size?: number;
  filled?: boolean;
  className?: string;
}

/**
 * Icono de vinilo limpio para indicar álbum escuchado / en colección.
 */
export function VinylIcon({ size = 16, filled = true, className = '' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {filled ? (
        <>
          <circle cx="12" cy="12" r="10.2" fill="#0f172a" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="12" cy="12" r="7.2" stroke="rgba(255,255,255,0.22)" strokeWidth="0.9" />
          <circle cx="12" cy="12" r="4.8" stroke="rgba(255,255,255,0.18)" strokeWidth="0.8" />
          <circle cx="12" cy="12" r="3.4" fill="currentColor" />
          <circle cx="12" cy="12" r="1.2" fill="#0b1120" />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r="9.6" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="12" cy="12" r="6.2" stroke="currentColor" strokeWidth="0.9" strokeOpacity="0.45" />
          <circle cx="12" cy="12" r="2.8" stroke="currentColor" strokeWidth="1.6" />
        </>
      )}
    </svg>
  );
}

/**
 * Icono de corazón limpio (relleno o contorno) para Like / Me gusta.
 */
export function HeartIcon({ size = 18, filled = true, className = '' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={filled ? '1.2' : '2'}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 20.6s-7.5-4.65-9.45-9.2C1.2 8.2 3.2 4.8 6.7 4.5c1.95-.16 3.7.82 4.8 2.35L12 7.5l.5-.65c1.1-1.53 2.85-2.51 4.8-2.35 3.5.3 5.5 3.7 4.15 6.9C19.5 15.95 12 20.6 12 20.6z" />
    </svg>
  );
}
