"""Build the outside-puzzle set from the Lichess puzzle database (CC0, https://database.lichess.org/#puzzles).
Runs on GitHub Actions (see .github/workflows/build-puzzles.yml), which can reach database.lichess.org.
Keeps well-liked, well-tested puzzles and spreads them across ratings: up to PER_BUCKET in each 100-point band.
Output: puzzles/r<band>.json, each a list of [id, fen, moves, rating, ratingDeviation, themes], plus puzzles/index.json."""
import csv, io, json, os, random, sys, urllib.request
import zstandard

URL = 'https://database.lichess.org/lichess_db_puzzle.csv.zst'
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'puzzles')
PER_BUCKET, LOW, HIGH = 1000, 600, 2800
MIN_POP, MIN_PLAYS, MAX_RD = 80, 300, 90

def main():
    random.seed(20261218)
    buckets = {b: [] for b in range(LOW, HIGH + 1, 100)}
    seen = {b: 0 for b in buckets}
    req = urllib.request.Request(URL, headers={'User-Agent': 'chess-coach puzzle build (github.com/HotdogTrilogy/chess-coach)'})
    with urllib.request.urlopen(req) as resp:
        text = io.TextIOWrapper(zstandard.ZstdDecompressor().stream_reader(resp), encoding='utf-8')
        rows = csv.reader(text)
        header = next(rows)
        col = {k: i for i, k in enumerate(header)}
        n = 0
        for row in rows:
            n += 1
            try:
                rating, rd, pop, plays = int(row[col['Rating']]), int(row[col['RatingDeviation']]), int(row[col['Popularity']]), int(row[col['NbPlays']])
            except (ValueError, IndexError):
                continue
            if pop < MIN_POP or plays < MIN_PLAYS or rd > MAX_RD:
                continue
            b = max(LOW, min(HIGH, rating // 100 * 100))
            item = [row[col['PuzzleId']], row[col['FEN']], row[col['Moves']], rating, rd, row[col['Themes']]]
            # reservoir sample: every qualifying puzzle in the band has the same chance
            seen[b] += 1
            if len(buckets[b]) < PER_BUCKET: buckets[b].append(item)
            else:
                j = random.randrange(seen[b])
                if j < PER_BUCKET: buckets[b][j] = item
    os.makedirs(OUT, exist_ok=True)
    index = {'source': 'Lichess puzzle database (CC0), https://database.lichess.org/#puzzles', 'rows': n, 'bands': {}}
    for b, items in buckets.items():
        items.sort(key=lambda x: x[3])
        with open(os.path.join(OUT, f'r{b}.json'), 'w') as f:
            json.dump(items, f, separators=(',', ':'))
        index['bands'][b] = len(items)
    with open(os.path.join(OUT, 'index.json'), 'w') as f:
        json.dump(index, f, indent=1)
    print(f'read {n} puzzles, kept', sum(index['bands'].values()), index['bands'])

if __name__ == '__main__':
    sys.exit(main())
