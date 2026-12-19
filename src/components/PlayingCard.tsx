import { SUIT_SYMBOLS, type Card } from '../lib/cards';

interface PlayingCardProps {
  card?: Card;
  faceDown?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export function PlayingCard({ card, faceDown = false, size = 'md' }: PlayingCardProps) {
  if (faceDown) {
    return (
      <div className={`playing-card playing-card-${size} playing-card-back`} aria-label="暗牌">
        <span className="card-back-mark">♠</span>
      </div>
    );
  }

  if (!card) {
    return <div className={`playing-card playing-card-${size} playing-card-empty`} aria-label="空牌位" />;
  }

  const symbol = SUIT_SYMBOLS[card.suit];
  const isRed = card.suit === 'h' || card.suit === 'd';

  return (
    <div className={`playing-card playing-card-${size}${isRed ? ' is-red' : ''}`} aria-label={`${card.rank}${symbol}`}>
      <span className="card-corner">
        <span className="card-rank">{card.rank}</span>
        <span className="card-suit-small">{symbol}</span>
      </span>
      <span className="card-suit-large">{symbol}</span>
    </div>
  );
}
