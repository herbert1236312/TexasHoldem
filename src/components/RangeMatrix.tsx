import { DESCENDING_RANKS } from '../lib/cards';

interface RangeMatrixProps {
  frequencies: ReadonlyMap<string, number>;
  highlight?: string;
}

function classForCell(rowIndex: number, columnIndex: number): string {
  const rowRank = DESCENDING_RANKS[rowIndex];
  const columnRank = DESCENDING_RANKS[columnIndex];
  if (rowIndex === columnIndex) return `${rowRank}${rowRank}`;
  if (columnIndex > rowIndex) return `${rowRank}${columnRank}s`;
  return `${columnRank}${rowRank}o`;
}

/** A 13 x 13 preflop range matrix; lighter cells mean a more frequent action. */
export function RangeMatrix({ frequencies, highlight }: RangeMatrixProps) {
  return (
    <div className="range-matrix" role="img" aria-label="当前动作的 13 x 13 起手牌范围矩阵">
      {DESCENDING_RANKS.map((rowRank, rowIndex) =>
        DESCENDING_RANKS.map((columnRank, columnIndex) => {
          const hand = classForCell(rowIndex, columnIndex);
          const frequency = Math.min(1, Math.max(0, frequencies.get(hand) ?? 0));
          const style =
            frequency > 0
              ? {
                  backgroundColor: `rgba(232, 184, 109, ${0.16 + 0.74 * frequency})`,
                  color: frequency > 0.58 ? '#17231d' : '#f4ead8',
                }
              : undefined;

          return (
            <div
              key={`${rowRank}${columnRank}`}
              className={`range-cell${frequency === 0 ? ' is-empty' : ''}${highlight === hand ? ' is-highlight' : ''}`}
              style={style}
              title={`${hand} · ${Math.round(frequency * 100)}%`}
            >
              {hand}
            </div>
          );
        }),
      )}
    </div>
  );
}
