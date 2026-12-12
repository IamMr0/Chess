import type { PieceSymbol } from "chess.js";
import { PixelPiece, pieceNames } from "./pieces";

const pieces: [PieceSymbol, string][] = [
  ["p", "Moves one square straight forward into an empty square, toward the opponent’s end of the board. From its starting square it can advance two if both squares are empty. A pawn moves one square diagonally forward when capturing."],
  ["n", "Moves two squares along a rank or file, then one square at a right angle. It can jump over other pieces."],
  ["b", "Slides diagonally through empty squares. A bishop stays on the same square color for the whole game."],
  ["r", "Slides horizontally along ranks or vertically along files. It also takes part in castling."],
  ["q", "Slides any distance along a rank, file, or diagonal. Other pieces can block its path."],
  ["k", "Moves one square in any direction onto a safe square. The king can also castle when the conditions are met."],
];

export function PieceGuide() {
  return <section className="study-reference" id="piece-guide" aria-labelledby="reference-title">
    <h2 id="reference-title">Quick reference</h2>
    <div className="piece-list">{pieces.map(([piece, text]) => <div key={piece}>
      <span className="piece-tile"><PixelPiece color="w" type={piece} /></span>
      <div><h3>{pieceNames[piece]}</h3><p>{text}</p></div>
    </div>)}</div>
    <details><summary>Board setup and notation</summary><p>Place the board with a light square in the nearest right-hand corner. Each side starts with eight pawns on the row in front of their pieces. Set up the back rank from the corners inward with rooks, knights, then bishops. Put each queen on the square that matches her color and each king on the remaining square.</p><p>From White’s side, files are columns labeled a through h from left to right, and ranks are rows numbered 1 through 8 from near to far. K, Q, R, B, and N stand for king, queen, rook, bishop, and knight. A pawn advance like e4 shows its destination. A pawn capture starts with the file it left, like exd5. The x means capture, + means check, and # means checkmate. In Nxe5+, a knight captures on e5 and gives check.</p></details>
    <details><summary>Check, checkmate, and draws</summary><p>When your king is attacked, you are in check and your next move must end it. Move the king to safety, capture the attacker with any piece that can do so legally, or put a piece between the king and a distant attacker. If no legal move ends the check, it is checkmate. If you have no legal moves and your king is safe, it is stalemate, a draw.</p><p>King against king is a draw because neither side can give checkmate. Pixel Gambit also records a draw after the same position occurs three times with the same player to move and the same castling and en passant rights, or after 50 moves by each side without a capture or pawn move.</p></details>
  </section>;
}
