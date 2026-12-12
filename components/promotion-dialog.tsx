"use client";

import { useEffect, useRef } from "react";
import type { Color } from "chess.js";
import { PixelPiece, pieceNames } from "./pieces";

const promotions = ["q", "r", "b", "n"] as const;
export type Promotion = typeof promotions[number];

export function PromotionDialog({ color, onPick, onCancel }: {
  color: Color;
  onPick: (type: Promotion) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  function cancel() {
    ref.current?.close();
    onCancel();
  }
  return (
    <dialog ref={ref} className="promotion-dialog" aria-labelledby="promotion-title" onCancel={(event) => {
      event.preventDefault();
      cancel();
    }}>
      <h2 id="promotion-title">Promote your pawn</h2>
      <div className="promotion-choices">
        {promotions.map((type: Promotion) => (
          <button type="button" key={type} autoFocus={type === "q"} onClick={() => {
            ref.current?.close();
            onPick(type);
          }}>
            <PixelPiece type={type} color={color} />{pieceNames[type]}
          </button>
        ))}
      </div>
      <button className="text-button" type="button" onClick={cancel}>Cancel</button>
    </dialog>
  );
}
