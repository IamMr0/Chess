"use client";

import { useRef, useState } from "react";
import type { Color, Square, Chess } from "chess.js";
import { PixelPiece, pieceNames } from "./pieces";

const files = "abcdefgh";
const ranks = "87654321";

export function ChessBoard({ chess, orientation, selected, targets, lastMove, suggestedTarget, canPlay, canMove, onSquare }: {
  chess: Chess;
  orientation: Color;
  selected: Square | null;
  targets: ReadonlySet<Square>;
  lastMove?: { from: string; to: string };
  suggestedTarget?: Square;
  canPlay: boolean;
  canMove: boolean;
  onSquare: (square: Square) => void;
}) {
  const board = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<Square | null>(null);
  const fileOrder = orientation === "w" ? [...files] : [...files].reverse();
  const rankOrder = orientation === "w" ? [...ranks] : [...ranks].reverse();
  const check = chess.isCheck();

  return (
    <div className="board-mat">
      <div className="rank-labels" aria-hidden="true">{rankOrder.map((rank) => <span key={rank}>{rank}</span>)}</div>
      <div className="chessboard" ref={board} role="group" aria-label="Chessboard">
        {rankOrder.flatMap((rank, row) => fileOrder.map((file, column) => {
          const square = `${file}${rank}` as Square;
          const piece = chess.get(square);
          const target = targets.has(square);
          const isChecked = check && piece?.type === "k" && piece.color === chess.turn();
          const className = [
            "square", (row + column) % 2 === 0 ? "square-light" : "square-dark",
            lastMove?.from === square || lastMove?.to === square ? "square-last" : "",
            selected === square ? "square-selected" : "",
            isChecked ? "square-check" : "",
            target && piece ? "square-capture" : "",
            suggestedTarget === square ? "square-suggestion" : "",
          ].filter(Boolean).join(" ");
          const contents = <>
            {piece && <PixelPiece type={piece.type} color={piece.color} />}
            {target && !piece && <span className="move-dot" />}
          </>;
          const label = [
            square,
            piece && `${piece.color === "w" ? "White" : "Black"} ${pieceNames[piece.type]}`,
            isChecked && "in check",
            lastMove?.from === square && "last move origin",
            lastMove?.to === square && "last move destination",
            target && "legal move",
            suggestedTarget === square && "suggested destination",
          ].filter(Boolean).join(", ");
          if (!canPlay) return <div className={className} key={square} role="img" aria-label={label}>{contents}</div>;

          return (
            <button
              type="button"
              key={square}
              className={className}
              data-square={square}
              aria-label={label}
              aria-pressed={selected === square}
              aria-disabled={!canMove}
              tabIndex={(focus ?? (orientation === "w" ? "e2" : "e7")) === square ? 0 : -1}
              onFocus={() => setFocus(square)}
              onClick={() => onSquare(square)}
              onKeyDown={(event) => {
                const offsets: Record<string, [number, number]> = {
                  ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
                };
                const offset = offsets[event.key];
                if (!offset) return;
                event.preventDefault();
                const destinationRank = rankOrder[row + offset[0]];
                const destinationFile = fileOrder[column + offset[1]];
                if (destinationRank && destinationFile) {
                  const destination = `${destinationFile}${destinationRank}`;
                  board.current?.querySelector<HTMLButtonElement>(`[data-square="${destination}"]`)?.focus();
                }
              }}
            >{contents}</button>
          );
        }))}
      </div>
      <div className="file-labels" aria-hidden="true">{fileOrder.map((file) => <span key={file}>{file}</span>)}</div>
    </div>
  );
}
