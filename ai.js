/*
 * Optimized 2048 AI: "Unbeatable" Version
 * Features: Bitboards, Expectimax, Transposition Table, and Multidimensional Heuristics
 */

class AI {
    constructor(grid) {
        this.grid = grid;
        this.initTables();
        this.initHeuristics(); // NEW: Generate all 8 symmetry maps
        this.transpositionTable = new Map();
    }

    // --- Initialization & Precomputation ---

    initTables() {
        // 65536 possible rows (4 tiles * 4 bits = 16 bits)
        this.rowTable = new Float64Array(65536);
        this.rowLeft = new Uint16Array(65536);
        this.rowRight = new Uint16Array(65536);
        this.scoreTable = new Float64Array(65536);

        for (let row = 0; row < 65536; row++) {
            let line = [
                (row >> 0) & 0xF,
                (row >> 4) & 0xF,
                (row >> 8) & 0xF,
                (row >> 12) & 0xF
            ];

            // 1. Simple heuristic for row (leaf nodes)
            let score = 0;
            for (let i = 0; i < 4; i++) {
                let rank = line[i];
                if (rank >= 2) score += Math.pow(rank - 1, 2);
            }
            this.rowTable[row] = score;

            // 2. Precompute Moves (Left)
            let resLeft = this.makeMove(line.slice());
            this.rowLeft[row] = this.packLine(resLeft.line);
            this.scoreTable[row] = resLeft.score;

            // 3. Precompute Moves (Right)
            let resRight = this.makeMove(line.slice().reverse());
            this.rowRight[row] = this.packLine(resRight.line.reverse());
        }
    }

    // NEW: Generate 8 variations of the Snake Map (4 corners * 2 directions)
    initHeuristics() {
        this.heuristicMaps = [];

        // Base Map: Zig-Zag ending at Bottom-Right
        // 0  1  2  3
        // 7  6  5  4
        // 8  9 10 11
        // 15 14 13 12
        const baseMap = [
            0, 1, 2, 3,
            7, 6, 5, 4,
            8, 9, 10, 11,
            15, 14, 13, 12
        ];

        // Helper to transform the map
        const transform = (map, operation) => {
            let newMap = new Array(16);
            for (let r = 0; r < 4; r++) {
                for (let c = 0; c < 4; c++) {
                    let oldIdx = r * 4 + c;
                    let newIdx;
                    
                    if (operation === 'mirrorX') newIdx = r * 4 + (3 - c);      // Flip Horizontal
                    else if (operation === 'mirrorY') newIdx = (3 - r) * 4 + c; // Flip Vertical
                    else if (operation === 'transpose') newIdx = c * 4 + r;     // Swap Row/Col
                    
                    newMap[newIdx] = map[oldIdx];
                }
            }
            return newMap;
        };

        // Generate all 8 symmetries
        let maps = [];
        let m0 = baseMap;
        let m1 = transform(m0, 'mirrorX');
        let m2 = transform(m0, 'mirrorY');
        let m3 = transform(m2, 'mirrorX'); // XY

        // Add the 4 base rotations
        maps.push(m0, m1, m2, m3);

        // Add the 4 transposed rotations (Vertical snakes)
        maps.push(transform(m0, 'transpose'));
        maps.push(transform(m1, 'transpose'));
        maps.push(transform(m2, 'transpose'));
        maps.push(transform(m3, 'transpose'));

        this.heuristicMaps = maps;
    }

    makeMove(line) {
        let size = 4;
        let score = 0;
        let newLine = [];
        for (let i = 0; i < size; i++) if (line[i] !== 0) newLine.push(line[i]);

        for (let i = 0; i < newLine.length - 1; i++) {
            if (newLine[i] === newLine[i + 1] && newLine[i] !== 0) {
                newLine[i]++;
                newLine[i + 1] = 0;
                score += Math.pow(2, newLine[i]);
                i++;
            }
        }

        let finalLine = [];
        for (let i = 0; i < newLine.length; i++) if (newLine[i] !== 0) finalLine.push(newLine[i]);
        while (finalLine.length < 4) finalLine.push(0);

        return { line: finalLine, score: score };
    }

    packLine(line) {
        return (line[0] | (line[1] << 4) | (line[2] << 8) | (line[3] << 12));
    }

    // --- Main Entry ---

    getBestMove() {
        this.start = Date.now();
        let emptyCount = this.countEmpty(this.grid);
        
        // Smart Timing: Fast when safe, Slow when in danger
        this.minSearchTime = emptyCount <= 4 ? 400 : 75;

        let board = this.gridToBitboard(this.grid);

        if (this.transpositionTable.size > 50000) this.transpositionTable.clear();

        let bestMove = -1;

        for (let depth = 1; depth <= 12; depth++) {
            let move = this.searchRoot(board, depth);
            if (move !== -1) bestMove = move;
            if (Date.now() - this.start > this.minSearchTime) break;
        }

        return bestMove;
    }

    countEmpty(grid) {
        let count = 0;
        if (grid && grid.cells) {
            for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) if (!grid.cells[x][y]) count++;
        }
        return count;
    }

    searchRoot(board, depth) {
        let bestScore = -Infinity;
        let bestMove = -1;

        for (let dir = 0; dir < 4; dir++) {
            let newBoard = this.executeMove(board, dir);
            if (newBoard !== board) {
                let score = this.expectimax(newBoard, depth - 1, 1);
                if (score > bestScore) {
                    bestScore = score;
                    bestMove = dir;
                }
            }
        }
        return bestMove;
    }

    expectimax(board, depth, type) {
        if (depth === 0) return this.evaluate(board);

        let tt = this.transpositionTable.get(board);
        if (tt && tt.depth >= depth && tt.type === type) return tt.score;

        let initialBoard = board;
        let score = 0;

        if (type === 0) { // Max Node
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
            score = moved ? bestScore : -1000000;

        } else { // Chance Node
            let emptyCount = 0;
            let totalScore = 0;

            for (let i = 0; i < 16; i++) {
                let shift = BigInt(i * 4);
                let tile = (board >> shift) & 0xFn;

                if (tile === 0n) {
                    emptyCount++;
                    let b2 = board | (1n << shift);
                    let b4 = board | (2n << shift);
                    
                    // Fixed: Weighted average of 2 (90%) and 4 (10%)
                    let s2 = this.expectimax(b2, depth - 1, 0);
                    let s4 = this.expectimax(b4, depth - 1, 0);
                    totalScore += 0.9 * s2 + 0.1 * s4;
                }
            }
            score = emptyCount === 0 ? -1000000 : totalScore / emptyCount;
        }

        this.transpositionTable.set(initialBoard, { depth: depth, score: score, type: type });
        return score;
    }

    // --- Bitboard Ops ---

    gridToBitboard(grid) {
        let board = 0n;
        for (let x = 0; x < 4; x++) {
            for (let y = 0; y < 4; y++) {
                let tile = grid.cells[x][y];
                if (tile) {
                    let val = tile.value;
                    let rank = 0n;
                    if (val >= 2) rank = BigInt(Math.log2(val));
                    let shift = BigInt((y * 4 + x) * 4);
                    board |= (rank << shift);
                }
            }
        }
        return board;
    }

    executeMove(board, dir) {
        let result = board;
        if (dir === 0) { // Up
            let t = this.transpose(board);
            t = this.moveLeft(t);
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
        let res = 0n;
        for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 4; j++) {
                let val = (board >> BigInt((i * 4 + j) * 4)) & 0xFn;
                res |= (val << BigInt((j * 4 + i) * 4));
            }
        }
        return res;
    }

    moveLeft(board) {
        let newBoard = 0n;
        for (let i = 0; i < 4; i++) {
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

    // --- Updated Heuristics ---

    evaluate(board) {
        // [IMPROVEMENT 2] Multidimensional Heuristic
        // Calculate the score for all 8 symmetries and pick the best one.
        // This allows the AI to play in ANY corner, not just bottom-right.
        
        let maxScore = 0;

        for (let mapIdx = 0; mapIdx < 8; mapIdx++) {
            let currentMap = this.heuristicMaps[mapIdx];
            let currentScore = 0;

            for (let i = 0; i < 16; i++) {
                let rank = Number((board >> BigInt(i * 4)) & 0xFn);
                if (rank > 0) {
                    // Weight: Value * 4^Position
                    currentScore += (Math.pow(2, rank) * Math.pow(4, currentMap[i]));
                }
            }

            if (currentScore > maxScore) {
                maxScore = currentScore;
            }
        }

        return maxScore;
    }
}