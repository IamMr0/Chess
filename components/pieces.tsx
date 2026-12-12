import type { Color, PieceSymbol } from "chess.js";

// The outlines and facets share a 16 × 16 pixel grid.
const sprites: Record<PieceSymbol, [string, string]> = {
  p: [
    "M6 3h4v1h1v1h1v4h-1v1h-1v2h2v1h1v2H3v-2h1v-1h2v-2H5V9H4V5h1V4h1z",
    "M6 5h4v1h1v2h-1v1H6V8H5V6h1zm1 5h2v3h2v1H5v-1h2z",
  ],
  r: [
    "M2 3h4v2h1V3h2v2h1V3h4v5h-2v1h-1v3h2v1h1v2H2v-2h1v-1h2V9H4V8H2z",
    "M3 4h2v2h3V4h0v2h3V4h2v3H3zm3 5h4v3H6zm-2 4h8v1H4z",
  ],
  n: [
    "M7 1h2v2h2v1h2v2h1v6h1v3H2v-2h1v-2h2v-1H2V9H1V7h1V6h1V5h1V4h2V2h1z",
    "M7 3h1v1h3v1h1v2h1v5H5v-1h2v-1h2V8H6v1H3V8H2V7h2V6h1V5h2zm-3 10h10v1H3v-1z",
  ],
  b: [
    "M7 1h2v2h1v1h1v1h1v2h1v3h-1v1h-2v1h3v1h1v2H2v-2h1v-1h3v-1H4v-1H3V7h1V6h1V5h1V3h1z",
    "M7 4h2v1h1v1H9v1H8v2h1V8h1V7h1v1h1v1h-1v1H5V9H4V8h1V7h1V6h1zm0 7h2v2h3v1H4v-1h3z",
  ],
  q: [
    "M1 3h3v1h1v2h1V4h1V2h2v2h1v2h1V4h1V3h3v3h-1v2h-1v2h-1v2h1v1h1v2H2v-2h1v-1h1v-2H3V8H2V6H1z",
    "M2 4h1v2h1v1h1v1h2V5h1V3h0v2h1v3h2V7h1V6h1V4h1v1h-1v3h-1v2H4V8H3V5H2zm3 7h6v1H5zm-1 2h8v1H4z",
  ],
  k: [
    "M7 0h2v2h3v3H9v2h2V6h2v1h1v3h-1v1h-1v1h1v1h1v2H2v-2h1v-1h1v-1H3v-1H2V7h1V6h2v1h2V5H4V2h3z",
    "M7 3h1V1h1v2h2v1H9v4h2V7h1v1h1v1h-1v1H4V9H3V8h1V7h1v1h3V4H5V3zm-2 8h6v1H5zm-1 2h8v1H4z",
  ],
};

export const pieceNames: Record<PieceSymbol, string> = {
  p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king",
};

export function PixelPiece({ type, color }: { type: PieceSymbol; color: Color }) {
  const [outline, face] = sprites[type];
  const isWhite = color === "w";
  return (
    <svg className="pixel-piece" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
      <path fill={isWhite ? "#191919" : "#f4f4f4"} d={outline} />
      <path fill={isWhite ? "#fbfbfa" : "#242424"} d={face} />
      {type === "n" && <path fill={isWhite ? "#191919" : "#f4f4f4"} d="M6 6h2v1H6z" />}
    </svg>
  );
}
