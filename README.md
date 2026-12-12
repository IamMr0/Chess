# Pixel Gambit

Play chess with a friend on one computer or over your local network, or challenge a local model. The Docker stack runs the Next.js web app, PostgreSQL for saved games, and Ollama for solo play. The web container includes Stockfish.

## Run with Docker

Install Docker Desktop or Docker Engine with the Compose plugin. On Windows, use Linux containers. Run these commands from the repository root.

```sh
docker compose up --build -d
docker compose ps
```

Open <http://localhost:3000> when the web service is healthy. The initial build downloads the container images and dependencies. Play with a friend can start as soon as web and PostgreSQL are ready. Download a model separately from the app to enable solo play.

If port 3000 is in use, create a `.env` file in the repository with `CHESS_PORT=8080`, then rerun `docker compose up -d`. Open <http://localhost:8080> and use that port in invitations. PostgreSQL and Ollama are reachable from the web container by their service names and have no published host ports.

## Guest play and optional accounts

You can play every mode, use the coach, and study as a guest. A guest seat stays in the browser on the host you played on for up to 30 days. Keep the room link and browser cookies to return. Lesson and puzzle progress always stays in this browser.

Choose **Log in → Register** to create an account on this Docker server. Pick a username with 3–20 letters, digits or underscores and a password with 8–128 characters. Username matching ignores case. Registration signs you in immediately. No email or external account is required. There is no password recovery flow.

Games you start or join while signed in belong to your account. To continue elsewhere, open the same server in another browser, log in and choose **your username → Recent games**. The play desk also offers **Resume last game** for your most recently updated unfinished account game. Guest games stay separate on shared computers. You can keep playing an open guest game after signing in, or log out to see your browser’s guest history again.

PostgreSQL stores salted scrypt password hashes and hashed session tokens. Sessions expire after 14 days. **Log out** revokes the session for this browser. The default Docker setup uses HTTP. Use a unique password, keep the server on a trusted network and configure HTTPS before using accounts over an untrusted connection.

## Your profile and match history

Open **Menu → My profile** or visit [your profile](http://localhost:3000/profile). Signed-in players see their account games across browsers. Guest profiles use the seats still saved in this browser. Logging in keeps the two histories separate.

**Total games** counts every game with at least one move. **Win rate** divides your wins by all finished games against friends and bots, including draws. Pass-and-play games count toward total games only because you control both sides. Until you finish a game against an opponent, your win rate shows a dash.

Match history lists games by last activity, ten per page. Filter by mode and result without changing your overall statistics. Choose **Resume** to continue a game or **Review** to open a finished game with the AI coach. Opening a profile for the first time calculates missing results for older games from their saved moves.

## Elo and the leaderboard

Open **Menu → Leaderboard** or [the server leaderboard](http://localhost:3000/leaderboard). Anyone on the server can see ranked usernames, Elo, rated games and the win/draw/loss records for those games. Sign in to see your standing above the table. **Find me** jumps to your row when it’s on a different page. Equal Elo shares a rank, with tied names sorted alphabetically.

To play for Elo, log in, leave **Rated invite** checked under **A friend**, then create an invite room. Your opponent must sign in before joining. A guest joining makes the match casual. Uncheck **Rated invite** for a practice game between accounts. Computers, pass-and-play, guest games and rooms created before this feature stay unrated.

Each account starts at 1,200 Elo and receives its first rank after one rated result. The server uses a 400-point Elo scale and K of 32. Wins, draws and losses score 1, ½ and 0. The change is 32 times the difference between the actual and expected score, rounded to an integer. The opponent gets the opposite change. Checkmate, resignation and draws all count. The game room and profile history show each change. Profile win rate continues to include unrated friend and bot games.

## Learn and practice

The header’s **Menu** opens the play desk, **Learn chess**, **Tactics practice**, and a quick reference for pieces, notation, and draws. Select a piece and then a marked square, or use the arrow keys and Enter. If you get stuck, choose **Show hint** and then **Highlight move** to see a suggested move on the board. Solving the final move marks a lesson or puzzle complete in this browser.

## Play together on one computer

Choose **A friend → Play on this computer**. White moves first. After each move, the board rotates so the next player’s pieces are at the bottom. Use **Flip board** to reverse the view for the current turn. To continue later, open **Resume last game** in the same browser.

## Review a game with the AI coach

Choose **Menu → AI coach** for the 30 most recently updated games in your account or, as a guest, this browser’s games with moves. You can also select **Review with AI coach** in a game room. Solo games can be reviewed at any time after your first move. Two-player reviews unlock after the game ends, including by confirmed resignation. On one computer, select White or Black to switch perspectives.

The coach starts with your largest drop. Pick any of your moves, compare **Before**, **Played** and **Best**, and select individual replies to follow the suggested lines. **Retry move** lets you practice the position without changing the game. A hint shows the suggested piece and destination. The practice plan links to a relevant lesson or puzzle.

Stockfish searches the saved positions using one CPU thread, up to depth 12 or about 150 ms per position. PostgreSQL caches the evaluations for the latest reviewed game version. Move grades are estimates based on evaluation changes from the mover’s perspective, with less weight on swings in games that are already one-sided. The coach checks potential defenses on the board. Suggested continuations can differ from the moves actually played.

Ollama uses the opponent model for solo games when available, otherwise the first installed model in the catalog. It chooses a practice habit from the themes found in your moves. If there is no local model or inference fails, the coach uses the highest-priority theme directly. No cloud service or extra download is needed for a review.

## Invite a friend on your LAN

1. Find the Docker host's LAN IPv4 address. On Windows, run `ipconfig` and look under the active Wi-Fi or Ethernet adapter.
2. Open the app through the LAN address, for example `http://192.168.1.25:3000`. Create a room and share the invite link or give your friend the room code.
3. Have your friend open the invite on the same local network. If they have the code, they can open the host's LAN address and join from the home screen.

If you open the app on `localhost`, replace `localhost` in the copied link with the host's LAN IP before sharing. Allow inbound TCP traffic to the chosen port on the host's private-network firewall if needed. Run the app on a trusted LAN.

## Play solo

Choose **Computer**, pick a difficulty and select a local model. If necessary, select **Download model**. When the download finishes, select **Play the computer**. An internet connection is needed for the first download. To preload a model from the terminal instead, run `docker compose exec ollama ollama pull qwen2.5:1.5b`.

The difficulty stays with the game. All six levels work with any installed model in the catalog. Intermediate is the default for new and older games. The level names describe playing styles without a calibrated Elo rating.

| Level | How it plays | Maximum search depth | Stockfish time budget |
| --- | --- | ---: | ---: |
| Beginner | Often overlooks tactics and leaves pieces exposed | 4 | 75 ms |
| Casual | Makes occasional mistakes | 8 | 220 ms |
| Intermediate | Chooses between solid alternatives | 12 | 450 ms |
| Advanced | Considers fewer, stronger alternatives | 15 | 750 ms |
| Expert | Allows only very close alternatives | 18 | 1,100 ms |
| Grandmaster | Plays the engine’s top move | 22 | 1,600 ms |

Compose runs Ollama on the CPU by default. A modern four-core computer with 8 GiB of host RAM is a starting point for the smaller models. Plan for roughly 16 GB of free Docker disk space for the images, build cache, and one model. On Docker Desktop, allow enough memory for the stack while leaving room for your operating system. Cold starts and move times vary with the CPU and model size.

| Model | Download | Estimated RAM for the stack |
| --- | ---: | ---: |
| `qwen2.5:0.5b` | 398 MB | 2 GiB |
| `gemma3:1b` | 806 MB | 3 GiB |
| `qwen2.5:1.5b` | 986 MB | 3 GiB |
| `qwen2.5:3b` | 1.9 GB | 4 GiB |
| `llama3.2:3b` | 2.0 GB | 4 GiB |
| `qwen2.5:7b` | 4.7 GB | 8 GiB |
| `qwen3:8b` | 5.2 GB | 10 GiB |

Download sizes come from the Ollama registry. The RAM column estimates memory for the Docker stack using a short context. [Qwen2.5](https://ollama.com/library/qwen2.5/tags) · [Gemma 3](https://ollama.com/library/gemma3:1b) · [Llama 3.2](https://ollama.com/library/llama3.2:3b) · [Qwen3](https://ollama.com/library/qwen3:8b)

### How the chess agent plays

The game server claims a bot turn and gives the agent a board reconstructed from the saved moves. The agent uses chess.js to identify legal moves, immediate checkmates and forced replies. Stockfish searches one to six lines according to the difficulty, with the full game history including repeated positions. On Beginner and Casual, the bot sometimes tries a legal move outside its shortlist (35% and 12% chance respectively) and can miss a mate.

On regular turns the agent limits alternatives to within 200, 100, 50, 25 or 10 centipawns of Stockfish’s first choice as difficulty increases. When its first choice has a mate score, alternatives must have the same signed mate distance. A single qualifying move can be played immediately. With multiple choices, Ollama receives the board, recent moves, and a JSON schema listing the permitted moves. An unusable proposal falls back to the first candidate. Grandmaster always takes the best move directly. All levels require an installed model, which also powers the practice plan during review. Service errors leave the turn available for retry.

Before saving, the server checks the turn claim and game version and applies the move against the current position. If the engine changes its preferred move during an incomplete search, the bot uses the final choice directly.

## Run the checks

With Node.js 24 and dependencies installed, run `npm run typecheck` and `npm test`. The unit tests include the bot, game reviews, the model library, room links and interactive exercises.

For a live check, start the Docker stack and run `npm run test:integration`. Set the shell's `CHESS_PORT` if the app uses a port other than 3000. The checks create fresh test accounts and games in the local database, exercise session and seat access, and use Stockfish for concurrent reviews. If a catalog model is installed, the suite plays one turn at every difficulty. It leaves existing games and models untouched.

The separate `npm run test:elo` suite creates ranked accounts. Set `CHESS_PORT` explicitly to a second server with a fresh disposable database for this check. The regular integration suite uses casual invites to keep test accounts out of the standings.

## Persistence and troubleshooting

- `docker compose down` stops the stack and keeps both named volumes. `postgres_data` holds saved games and `ollama_data` holds installed models. Adding `--volumes` to that command deletes both.
- `docker compose logs --tail=100 web db ollama` shows startup errors. If the web service is waiting for PostgreSQL, check `docker compose ps` and the database logs. A changed `POSTGRES_PASSWORD` applies at database initialization. For an existing volume, keep the current password or update the database role before reconfiguring the app. Use a URL-safe password because Compose inserts it into the connection URL.
- If the model picker reports Ollama offline, check `docker compose ps ollama` and `docker compose exec ollama ollama list`. If inference times out or your machine runs out of memory, start with `qwen2.5:0.5b` or `qwen2.5:1.5b` and check Docker's memory allocation.
- If the host can open the app but your friend cannot, check the host IP and port, the firewall, and whether the Wi-Fi network isolates clients.
- To check types outside Docker, use Node.js 24 and run `npm ci` followed by `npm run typecheck`.
