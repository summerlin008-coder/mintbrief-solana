import { useState } from 'react';

interface TokenAvatarProps {
  symbol: string;
  imageUrl: string | null;
  size?: number;
}

export function TokenAvatar({ symbol, imageUrl, size = 24 }: TokenAvatarProps) {
  const [failed, setFailed] = useState(false);

  if (imageUrl && !failed) {
    return (
      <img
        src={imageUrl}
        alt={symbol}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          objectFit: 'cover',
          backgroundColor: '#1e2732',
          border: '1px solid var(--border-strong)',
          flexShrink: 0,
        }}
      />
    );
  }

  return (
    <div
      className="token-fallback-avatar"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(9, Math.round(size * 0.38)),
        fontWeight: 600,
      }}
      aria-hidden="true"
    >
      {symbol.slice(0, 2).toUpperCase()}
    </div>
  );
}
