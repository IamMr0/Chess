import { Chess } from "chess.js";
import type { PieceSymbol } from "chess.js";

export type StudyStep = {
  task: string;
  hint: string;
  hintMove?: string;
  answers: string[] | "mate";
  reply?: string;
  explanation: string;
};

export type Study = {
  slug: string;
  title: string;
  lesson: string;
  fen?: string;
  opening?: string[];
  steps: StudyStep[];
};

type Chapter = { title: string; piece: PieceSymbol; intro: string; studies: Study[] };

export const chapters: Chapter[] = [
  {
    title: "The basics", piece: "p", intro: "Read the board, move a piece, and keep your king safe.",
    studies: [
      {
        slug: "read-the-board", title: "Find your first square",
        lesson: "White moves first. Each square has a file (letter) and a rank (number). Find the e at the bottom and follow that column to rank 2. The white pawn there moves toward rank 8.",
        steps: [{ task: "Select the pawn on e2, then move it one square to e3.", hint: "The e2 pawn starts directly in front of the white king. The dots show its legal destinations.", answers: ["e3"], explanation: "You played e3. A pawn advances straight ahead into an empty square and captures one square diagonally forward." }],
      },
      {
        slug: "knight-jump", title: "Jump with a knight",
        lesson: "A knight moves two squares along a rank or file, then one square at a right angle, making an L shape. It can jump over other pieces and always lands on a square of the opposite color.",
        steps: [{ task: "Jump the knight on g1 to f3.", hint: "Start beside the rook in the lower-right corner. Count two ranks forward and one file left.", answers: ["Nf3"], explanation: "Nf3 is the notation for a knight moving to f3. From here it attacks the central squares d4 and e5." }],
      },
      {
        slug: "first-capture", title: "Make a capture",
        lesson: "To capture a piece, move one of yours onto its square and remove it. Here Black has just played d5. Your pawn on e4 can take that pawn by moving diagonally forward.",
        opening: ["e4", "d5"],
        steps: [
          { task: "Use your e-pawn to capture the pawn on d5.", hint: "Choose e4, then the marked square d5.", answers: ["exd5"], reply: "Qxd5", explanation: "The x means capture. Black’s queen took your pawn back, so each side has lost one pawn." },
          { task: "Bring the b1 knight out to attack the queen.", hint: "A knight on c3 attacks d5.", answers: ["Nc3"], explanation: "The queen is under attack. You brought a new piece into play while giving Black a threat to answer." },
        ],
      },
      {
        slug: "escape-check", title: "Answer a check",
        lesson: "When an enemy piece attacks your king, your move must end the check. You can move the king to safety, capture the attacker, or place a piece between the king and a distant attacker. Here the black rook on e8 checks your king along the e-file.",
        fen: "4r1k1/8/8/8/8/8/3B4/4K3 w - - 0 1",
        steps: [{ task: "Move your bishop to e3 to block the rook’s check.", hint: "Trace the line from e8 to e1. Your bishop on d2 can reach a square between the rook and your king.", answers: ["Be3"], explanation: "The bishop on e3 blocks the rook’s line. A knight’s check cannot be blocked because the knight jumps." }],
      },
      {
        slug: "en-passant", title: "Capture en passant",
        lesson: "Black has just pushed a pawn from d7 to d5 beside your pawn on e5. On this move only, White may capture it as though it had advanced one square.",
        opening: ["e4", "a6", "e5", "d5"],
        steps: [{ task: "Capture the d5 pawn en passant.", hint: "Select e5 and move diagonally to the empty square d6.", answers: ["exd6"], explanation: "Your pawn lands on d6 and the black pawn disappears from d5. Playing any other move would give up this opportunity." }],
      },
    ],
  },
  {
    title: "Openings", piece: "n", intro: "Fight for the center, develop your pieces, and castle.",
    studies: [
      {
        slug: "italian-game", title: "Build the Italian Game",
        lesson: "The four center squares are d4, e4, d5 and e5. A pawn in the center claims space. Bringing knights and bishops out early lets them contest that space too. Play White’s first three moves of the Italian Game.",
        steps: [
          { task: "Move the king’s pawn two squares to e4.", hint: "Select e2, then e4.", answers: ["e4"], reply: "e5", explanation: "The e-pawn opens a diagonal for your bishop. Black takes central space too." },
          { task: "Develop the g1 knight and attack Black’s e5 pawn.", hint: "From f3 the knight attacks e5.", answers: ["Nf3"], reply: "Nc6", explanation: "Your knight attacks e5. Black develops a knight to defend it." },
          { task: "Develop the f1 bishop to c4, aiming at f7.", hint: "Follow the diagonal f1–e2–d3–c4.", answers: ["Bc4"], explanation: "This is the Italian Game. Your knight and bishop are active, and both have cleared the way for kingside castling." },
        ],
      },
      {
        slug: "queens-gambit", title: "Challenge the center",
        lesson: "A gambit offers material for something else, often time or central space. In the Queen’s Gambit, White uses a wing pawn to challenge Black’s central d-pawn.",
        steps: [
          { task: "Start with the queen’s pawn two squares forward.", hint: "The white queen starts on d1. Move the pawn directly ahead of her to d4.", answers: ["d4"], reply: "d5", explanation: "The pawns face each other on d4 and d5. A neighboring pawn can now challenge Black’s center." },
          { task: "Offer the c-pawn to attack d5.", hint: "From c4 a white pawn attacks d5.", answers: ["c4"], explanation: "White’s idea after 2.c4 is to draw Black’s d-pawn away from the center. Black can accept the offer by capturing on c4." },
        ],
      },
      {
        slug: "sicilian-defense", title: "Try the Sicilian Defense",
        lesson: "You are Black. White has opened with e4. A pawn on c5 would control d4, making it harder for White to build a broad pawn center. This is the idea behind the Sicilian Defense.",
        opening: ["e4"],
        steps: [
          { task: "Move your c-pawn two squares to challenge d4.", hint: "The board faces Black. Find the c7 pawn and push it to c5.", answers: ["c5"], reply: "Nf3", explanation: "White’s knight also controls d4. Black can prepare to bring out the c8 bishop." },
          { task: "Advance the d-pawn one square to open the bishop’s diagonal.", hint: "Select d7, then d6.", answers: ["d6"], explanation: "The bishop now has a path through d7. The d6 pawn also controls e5 and supports the pawn on c5." },
        ],
      },
      {
        slug: "castle", title: "Castle to safety",
        lesson: "In castling, the king moves two squares toward a rook, and the rook lands on the square the king crossed. The king and that rook must both be on their starting squares and have never moved. The squares between them must be empty. The king’s starting square, the square it crosses, and its destination must all be free of enemy attacks.",
        opening: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5"],
        steps: [{ task: "Castle on the kingside.", hint: "Select the king on e1 and choose g1. The rook will move automatically.", answers: ["O-O"], explanation: "The king reaches g1 behind its pawns and the rook moves to f1. Kingside castling is written O-O, queenside castling O-O-O." }],
      },
      {
        slug: "defend-f-seven", title: "Stop an early checkmate",
        lesson: "Before moving, ask what your opponent threatens. White’s queen on h5 and bishop on c4 both attack f7. If the queen captures there now, the bishop will protect it and your king will be checkmated.",
        opening: ["e4", "e5", "Qh5", "Nc6", "Bc4"],
        steps: [
          { task: "Block the queen’s diagonal with a pawn and attack her.", hint: "The queen looks through g6 toward f7. Push the pawn on g7 one square.", answers: ["g6"], reply: "Qf3", explanation: "White has moved the queen to f3. Look up the f-file. The queen threatens f7 again." },
          { task: "Block the queen’s new attack by developing the g8 knight.", hint: "Place the knight on the f-file between f3 and f7.", answers: ["Nf6"], explanation: "The knight blocks the queen’s line. White’s bishop now attacks f7 alone, and your king protects that square." },
        ],
      },
    ],
  },
  {
    title: "Middlegames", piece: "b", intro: "Spot tactical threats and give your pieces useful jobs.",
    studies: [
      {
        slug: "piece-values", title: "Compare captures",
        lesson: "A useful estimate gives a pawn 1 point, a knight or bishop 3, a rook 5, and a queen 9. Before taking something, check who could recapture. Here the bishop can take either a pawn or a rook.",
        fen: "6k1/8/1r3p2/8/3B4/8/6PP/6K1 w - - 0 1",
        steps: [{ task: "Take the more valuable undefended piece with your bishop.", hint: "Compare the targets on b6 and f6. Can Black take your bishop back on either square?", answers: ["Bxb6"], explanation: "The rook was worth about five pawns. You took it without losing the bishop. Piece values help compare trades, but king safety can matter more." }],
      },
      {
        slug: "knight-fork", title: "Fork two targets",
        lesson: "A fork attacks two or more targets with one move. If one target is the king, your opponent’s next move must end the check. Here, that gives you time to capture the rook.",
        fen: "r3k3/8/8/3N4/8/8/6P1/4K3 w - - 0 1",
        steps: [
          { task: "Fork the black king and rook with the knight.", hint: "Look for a square from which the knight attacks both e8 and a8.", answers: ["Nc7+"], reply: "Kd7", explanation: "From c7 the knight checks the king and attacks the rook. Black moves the king out of check." },
          { task: "Collect the rook with your knight.", hint: "The second target is still on a8.", answers: ["Nxa8"], explanation: "Nxa8 means the knight captured on a8. The fork won a rook." },
        ],
      },
      {
        slug: "pin", title: "Pin a defender",
        lesson: "A sliding piece can pin an enemy piece against its king. The pinned piece cannot legally move off that line if doing so would expose its king to check.",
        fen: "4k3/3n4/8/8/8/8/8/5BK1 w - - 0 1",
        steps: [{ task: "Place the bishop on b5 to pin the d7 knight.", hint: "The diagonal b5–c6–d7–e8 ends at the black king.", answers: ["Bb5"], explanation: "The knight shields the king on e8. Moving it would expose the king to the bishop, so the knight has no legal move while the pin holds." }],
      },
      {
        slug: "double-check", title: "Uncover a second attack",
        lesson: "A discovered attack happens when moving one piece uncovers a line for another. Your bishop blocks the e1 rook. Find a move that opens the e-file while giving check with the bishop too.",
        fen: "4k3/6pp/8/1r6/8/8/4B3/4R1K1 w - - 0 1",
        steps: [{ task: "Capture the rook and give double check.", hint: "Look along the diagonal from e2 to b5, then from b5 to e8.", answers: ["Bxb5+"], explanation: "Both the bishop on b5 and the rook on e1 attack the king on e8. Black has to move the king to escape both checks." }],
      },
      {
        slug: "open-file", title: "Give a rook an open file",
        lesson: "A file with no pawns of either color is open. A rook on an open file can reach deep into the other side of the board. Look for a useful entry square before choosing a file.",
        fen: "5rk1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1",
        steps: [{ task: "Put the a1 rook on the open e-file.", hint: "Slide the rook along the first rank to e1.", answers: ["Re1"], explanation: "Your rook now controls the e-file. Black’s rook on f8 guards e8 and could capture your rook if you went there." }],
      },
    ],
  },
  {
    title: "Endgames", piece: "k", intro: "Activate your king, promote a pawn, and finish the game.",
    studies: [
      {
        slug: "opposition", title: "Take the opposition",
        lesson: "In many endgames, the king can help its pawns advance. Two kings on the same rank or file with one empty square between them are in direct opposition. Since kings cannot stand next to each other, the side to move may have to give ground.",
        fen: "4k3/8/3K4/2P5/8/8/8/8 w - - 0 1",
        steps: [{ task: "Place your king opposite Black’s on the e-file.", hint: "Black’s king is on e8. Leave e7 empty between the kings.", answers: ["Ke6"], explanation: "White’s king controls d7, e7, and f7. Black has to step sideways to d8 or f8." }],
      },
      {
        slug: "promotion", title: "Promote a passed pawn",
        lesson: "A passed pawn has no enemy pawn ahead of it on its file or either neighboring file. When a pawn reaches the farthest rank, it must become a queen, rook, bishop, or knight of its own color. You can have more than one queen.",
        fen: "8/P6k/8/8/8/8/7K/8 w - - 0 1",
        steps: [{ task: "Advance the a-pawn and promote it to a queen.", hint: "Move from a7 to a8, then choose Queen.", answers: ["a8=Q"], explanation: "The pawn becomes a queen immediately. Here, White can force checkmate with the king and queen." }],
      },
      {
        slug: "pawn-race", title: "Outrun the king",
        lesson: "Your pawn needs three pushes to promote. Count how many moves the black king needs to reach b8. With no other pieces in the way, this race comes down to whether the king can reach the pawn in time.",
        fen: "8/5k2/8/1P6/8/8/8/7K w - - 0 1",
        steps: [
          { task: "Start the race by pushing your passed pawn.", hint: "Advance from b5 to b6.", answers: ["b6"], reply: "Ke6", explanation: "The pawn is now two moves from b8. The king is still three files away." },
          { task: "Keep moving toward the last rank.", hint: "The b7 square is outside the king’s reach.", answers: ["b7"], reply: "Kd7", explanation: "The king would need two more moves to reach b8. You need one." },
          { task: "Promote to a queen before the king catches up.", hint: "Move from b7 to b8 and choose Queen.", answers: ["b8=Q"], explanation: "The king cannot capture the new queen. Counting moves helped you see the outcome before starting the race." },
        ],
      },
      {
        slug: "rook-mate", title: "Mate with a rook",
        lesson: "Your king on e6 covers d7, e7, and f7. That keeps the black king on the edge of the board. Use the rook to attack along the only rank left to it.",
        fen: "4k3/8/4K3/8/8/8/8/R7 w - - 0 1",
        steps: [{ task: "Deliver checkmate with your rook.", hint: "Slide the a1 rook to the same rank as the black king.", answers: "mate", explanation: "The rook attacks along the eighth rank from a8. Your king takes away all three exits on the seventh rank." }],
      },
      {
        slug: "mate-or-stalemate", title: "Mate or stalemate?",
        lesson: "Checkmate ends the game when the side to move is in check and has no legal move that ends the check. Stalemate is a draw when the side to move has no legal move and its king is safe. Before closing the last escape square, look for check.",
        fen: "k7/2Q5/1K6/8/8/8/8/8 w - - 0 1",
        steps: [{ task: "Deliver checkmate in one move.", hint: "A queen on b7 attacks a8 and is protected by your king on b6.", hintMove: "Qb7#", answers: "mate", explanation: "Black’s king is in check and has no legal move. A move like Qd6 would leave Black without a legal move while keeping the king safe, so it would be stalemate." }],
      },
    ],
  },
];

export const puzzles: Study[] = [
  { slug: "back-rank", title: "The boxed-in king", fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1",
    lesson: "Three black pawns stand in front of their own king. Look along its back rank.",
    steps: [{ task: "White to play and mate in one.", hint: "The rook can reach the eighth rank in one move.", answers: "mate", explanation: "Re8# checks the king along the back rank and cuts off its escape along that rank. Black’s own pawns occupy the squares the king could step to on the seventh rank." }] },
  { slug: "open-diagonal", title: "The open diagonal", opening: ["f3", "e5", "g4"],
    lesson: "White has left a diagonal open near the king. You are playing Black.",
    steps: [{ task: "Find Black’s checkmate in one.", hint: "Trace the diagonal from h4 to the white king on e1. Which black piece can reach h4?", answers: "mate", explanation: "The black queen gives mate from h4. White’s f-pawn exposed the diagonal, and the g-pawn advanced past g3, where it could have blocked the check." }] },
  { slug: "skewer", title: "Look behind the king", fen: "8/4q3/3k4/8/8/8/1B4P1/6K1 w - - 0 1",
    lesson: "The black king and queen lie on the same diagonal. A check can make the king step out of the way.",
    steps: [
      { task: "Check the king along the diagonal that also contains the queen.", hint: "From a3 your bishop attacks the king on d6, with the queen behind it on e7.", answers: ["Ba3+"], reply: "Kc6", explanation: "In this line, the king moves to c6 and leaves the queen exposed on e7." },
      { task: "Finish the skewer.", hint: "Follow the bishop’s diagonal to e7.", answers: ["Bxe7"], explanation: "You captured the queen. In a skewer the more valuable piece stands in front." },
    ] },
  { slug: "underpromotion", title: "Choose your promotion", fen: "8/k1P5/2K5/8/8/8/8/8 w - - 0 1",
    lesson: "White’s pawn is one step from promotion. Check how each new piece affects the black king’s escape squares.",
    steps: [{ task: "Promote to a piece that keeps a forced win.", hint: "A queen would cover a6 and stalemate Black. Which piece can cover the eighth rank and leave a6 open?", answers: ["c8=R"], explanation: "A rook leaves Black one legal move, Ka6. White can then force checkmate with king and rook. Promoting to a bishop or knight would leave too little material to give checkmate." }] },
];

export const lessons = chapters.flatMap((chapter) => chapter.studies);
export type StudySection = "learn" | "practice";
export function studiesIn(section: StudySection) { return section === "learn" ? lessons : puzzles; }
export function startingBoard(study: Study) {
  const board = new Chess(study.fen);
  for (const move of study.opening ?? []) board.move(move);
  return board;
}
export function solvesStep(step: StudyStep, san: string) {
  return step.answers === "mate" ? san.endsWith("#") : step.answers.includes(san);
}

export function highlightedMove(board: Chess, step: StudyStep) {
  return board.moves({ verbose: true }).find((move) =>
    (step.hintMove === undefined || move.san === step.hintMove) && solvesStep(step, move.san));
}
