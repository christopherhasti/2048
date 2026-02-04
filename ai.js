/*
 * Optimized 2048 AI using Bitboards, Lookup Tables, and Expectimax
 */

class AI {
    constructor(grid) {
        this.grid = grid;
        this.initTables();
        // Simple Transposition Table: Map of BigInt -> {depth, score}
        this.transpositionTable = new Map();
    }

    // --- Initialization & Precomputation ---

    initTables() {
        // 65536 possible rows (4 tiles * 4 bits = 16 bits)
        this.rowTable = new Float64Array(65536);  // Heuristic score for a row

        // Move Tables: Map a row (16 bits) to a new row (16 bits) 
        // after a Left or Right move.
        this.rowLeft = new Uint16Array(65536);
        this.rowRight = new Uint16Array(65536);

        // Score Table: The score gained (merges) by moving a row
        this.scoreTable = new Float64Array(65536);

        for (let row = 0; row < 65536; row++) {
            // Unpack row to [t0, t1, t2, t3]
            let line = [
                (row >> 0) & 0xF,
                (row >> 4) & 0xF,
                (row >> 8) & 0xF,
                (row >> 12) & 0xF
            ];

            // 1. Calculate Heuristic Score for this single row
            // Used for evaluation leaf nodes or partial scoring
            let score = 0;
            for (let i = 0; i < 4; i++) {
                let rank = line[i];
                if (rank >= 2) {
                    score += Math.pow(rank - 1, 2);
                }
            }
            this.rowTable[row] = score;

            // 2. Precompute Moves (Left)
            let resLeft = this.makeMove(line.slice());
            this.rowLeft[row] = this.packLine(resLeft.line);
            this.scoreTable[row] = resLeft.score;

            // 3. Precompute Moves (Right)
            let resRight = this.makeMove(line.slice().reverse());
            this.rowRight[row] = this.packLine(resRight.line.reverse());
            // Score is same for left/right merge usually, but let's trust calc
        }
    }

    makeMove(line) {
        let size = 4;
        let score = 0;

        // 1. Shift non-zeros to left
        let newLine = [];
        for (let i = 0; i < size; i++) {
            if (line[i] !== 0) newLine.push(line[i]);
        }

        // 2. Merge
        for (let i = 0; i < newLine.length - 1; i++) {
            if (newLine[i] === newLine[i + 1] && newLine[i] !== 0) {
                newLine[i]++; // Upgrade tile rank
                newLine[i + 1] = 0;
                score += Math.pow(2, newLine[i]); // Actual 2048 score
                i++;
            }
        }

        // 3. Shift again and pad
        let finalLine = [];
        for (let i = 0; i < newLine.length; i++) {
            if (newLine[i] !== 0) finalLine.push(newLine[i]);
        }
        while (finalLine.length < 4) finalLine.push(0);

        return { line: finalLine, score: score };
    }

    packLine(line) {
        return (line[0] | (line[1] << 4) | (line[2] << 8) | (line[3] << 12));
    }

    // --- Main Entry ---

    getBestMove() {
        this.start = Date.now();

        // Dynamic Time Limit:
        // Fewer empty cells = more danger = think longer (400ms)
        // Lots of space = safe = play fast (75ms)
        let emptyCount = this.countEmpty(this.grid);
        this.minSearchTime = emptyCount <= 4 ? 400 : 75;

        // Convert Grid to Bitboard
        let board = this.gridToBitboard(this.grid);

        // Clear TT if growing too large
        if (this.transpositionTable.size > 50000) {
            this.transpositionTable.clear();
        }

        let bestMove = -1;

        // Iterative Deepening
        // We can go deeper since we handle time dynamically
        for (let depth = 1; depth <= 12; depth++) {
            let move = this.searchRoot(board, depth);
            if (move !== -1) {
                bestMove = move;
            }

            if (Date.now() - this.start > this.minSearchTime) {
                break;
            }
        }

        return bestMove;
    }

    countEmpty(grid) {
        let count = 0;
        // The grid object passed to AI is the one from game.js
        if (grid && grid.cells) {
            for (let x = 0; x < 4; x++) {
                for (let y = 0; y < 4; y++) {
                    if (!grid.cells[x][y]) count++;
                }
            }
        }
        return count;
    }

    searchRoot(board, depth) {
        let bestScore = -Infinity;
        let bestMove = -1;

        for (let dir = 0; dir < 4; dir++) {
            let newBoard = this.executeMove(board, dir);
            if (newBoard !== board) {
                // We moved. Now check Chance node.
                let score = this.expectimax(newBoard, depth - 1, 1);
                if (score > bestScore) {
                    bestScore = score;
                    bestMove = dir;
                }
            }
        }
        return bestMove;
    }

    // Type: 0=Max, 1=Chance
    expectimax(board, depth, type) {
        // Cutoff
        if (depth === 0) {
            return this.evaluate(board);
        }

        // TT Check
        // Keys: BigInt preserves value type in Map
        /* 
        let tt = this.transpositionTable.get(board);
        if (tt && tt.depth >= depth && tt.type === type) {
            return tt.score;
        }
        */

        let initialBoard = board;
        let score = 0;

        if (type === 0) { // Max (Player)
            let bestScore = -Infinity;
            let moved = false;

            for (let dir = 0; dir < 4; dir++) {
                let nextBoard = this.executeMove(board, dir);
                if (nextBoard !== board) {
                    moved = true;
                    let val = this.expectimax(nextBoard, depth - 1, 1);
                    if (val > bestScore) bestScore = val;
                }
            }

            if (!moved) bestScore = -1000000; // Game Over
            score = bestScore;

        } else { // Chance (Random Tile)
            // Iterate empty cells
            let emptyCount = 0;
            let totalScore = 0;

            // Check all 16 pos
            let possibleMoves = 0;

            for (let i = 0; i < 16; i++) {
                let shift = BigInt(i * 4);
                let tile = (board >> shift) & 0xFn;

                if (tile === 0n) {
                    emptyCount++;

                    // 2 (rank 1) - 90%
                    let b2 = board | (1n << shift);
                    // 4 (rank 2) - 10%
                    let b4 = board | (2n << shift);

                    // Optimization: For low depths, just check '2'. 
                    // 4 is rare.
                    let s2 = this.expectimax(b2, depth - 1, 0);
                    let s4 = s2; // Approximation

                    // Strict Expectimax:
                    // s4 = this.expectimax(b4, depth - 1, 0);

                    totalScore += 0.9 * s2 + 0.1 * s4;
                }
            }

            if (emptyCount === 0) {
                score = -1000000; // Should be handled by max, but safety.
            } else {
                score = totalScore / emptyCount;
            }
        }

        // Store TT
        // this.transpositionTable.set(initialBoard, { depth: depth, score: score, type: type });

        return score;
    }

    // --- Bitboard Ops ---

    gridToBitboard(grid) {
        let board = 0n;
        // Grid is x=col, y=row.
        // We pack: Row 0 (lowest), Row 1...
        // Index = y*4 + x
        for (let x = 0; x < 4; x++) {
            for (let y = 0; y < 4; y++) {
                let tile = grid.cells[x][y];
                if (tile) {
                    let val = tile.value;
                    let rank = 0n;
                    // Fast Log2 for 2048 values
                    if (val >= 2) rank = BigInt(Math.log2(val));

                    let shift = BigInt((y * 4 + x) * 4);
                    board |= (rank << shift);
                }
            }
        }
        return board;
    }

    executeMove(board, dir) {
        // 0:Up, 1:Right, 2:Down, 3:Left

        let result = board;

        if (dir === 0) { // Up
            let t = this.transpose(board);
            t = this.moveLeft(t); // Up is Left on Transpose?
            // Row 0 is Top.
            // Transpose: Col 0 becomes Row 0. 
            // Moving Col 0 Up == Moving Row 0 Left. Correct.
            result = this.transpose(t);
        } else if (dir === 2) { // Down
            let t = this.transpose(board);
            t = this.moveRight(t);
            result = this.transpose(t);
        } else if (dir === 3) { // Left
            result = this.moveLeft(board);
        } else { // Right
            result = this.moveRight(board);
        }

        return result;
    }

    transpose(board) {
        // 0 1 2 3
        // 4 5 6 7
        // ...
        // to
        // 0 4 8 12
        // ...
        let res = 0n;
        for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 4; j++) {
                // src: i*4 + j (Row i, Col j)
                // dst: j*4 + i (Row j, Col i)
                let val = (board >> BigInt((i * 4 + j) * 4)) & 0xFn;
                res |= (val << BigInt((j * 4 + i) * 4));
            }
        }
        return res;
    }

    moveLeft(board) {
        let newBoard = 0n;
        for (let i = 0; i < 4; i++) { // 4 rows
            let shift = BigInt(i * 16);
            let row = Number((board >> shift) & 0xFFFFn);
            let nextRow = BigInt(this.rowLeft[row]);
            newBoard |= (nextRow << shift);
        }
        return newBoard;
    }

    moveRight(board) {
        let newBoard = 0n;
        for (let i = 0; i < 4; i++) {
            let shift = BigInt(i * 16);
            let row = Number((board >> shift) & 0xFFFFn);
            let nextRow = BigInt(this.rowRight[row]);
            newBoard |= (nextRow << shift);
        }
        return newBoard;
    }

    // --- Heuristics ---

    evaluate(board) {
        let score = 0;

        // Weights for Snake Pattern (Bottom-Right Max)
        // R0:  0  1  2  3
        // R1:  7  6  5  4
        // R2:  8  9 10 11
        // R3: 15 14 13 12
        // Max at 3,3 (Index 15).

        // Powers 4^k logic
        // Indices: 0..15.
        // Map index to 'Snake Position' k.

        const snakeMap = [
            0, 1, 2, 3, // Row 0
            7, 6, 5, 4, // Row 1
            8, 9, 10, 11, // Row 2
            15, 14, 13, 12  // Row 3
        ];
        // 3,3 (index 15) -> k=12. 
        // 0,3 (index 12) -> k=15.
        // This makes 0,3 the MAX (Bottom-Left).
        // User wants Bottom-Right.

        // Correct for Bottom-Right:
        // R3: 12, 13, 14, 15 (Index 12 is 12, Index 15 is 15 - MAX)
        // R2: 11, 10,  9,  8 (Index 8 is 11, Index 11 is 8)

        const snakeMapRight = [
            0, 1, 2, 3,  // R0 (Top)
            7, 6, 5, 4,  // R1
            11, 10, 9, 8,  // R2
            12, 13, 14, 15   // R3 (Bottom)
        ];
        // Check:
        // Index 15 (3,3): Map=15. Max.
        // Index 14 (2,3): Map=14.
        // ...
        // Index 12 (0,3): Map=12.
        // Index 8 (0,2): Map=11. 
        // 12 connects to 11 (Vertical 0,3 to 0,2). Yes.

        // Heuristic Score Sum
        for (let i = 0; i < 16; i++) {
            let rank = Number((board >> BigInt(i * 4)) & 0xFn);
            if (rank > 0) {
                // Determine 2048 value
                // let val = Math.pow(2, rank);
                // Weight: val * 4^k
                // Math.pow(4, snakeMapRight[i]) is HUGE.
                // 4^15 = 1 Billion.
                // Works for JS Numbers (Double is 53 bit ~ 9e15). 
                // 1e9 * 2048 ~ 2e12. Safe.

                score += (Math.pow(2, rank) * Math.pow(4, snakeMapRight[i]));
            }
        }

        // Penalty for clutter? Or simple empty bonus.
        // Bit counting
        // let empty = 0;
        // ...

        // Smoothness / Monotonicity?
        // Implicitly handled by Snake gradient.

        return score;
    }
}
