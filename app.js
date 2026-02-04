class KeyboardInputManager {
    constructor() {
        this.events = {};
        this.listen();
    }

    on(event, callback) {
        if (!this.events[event]) {
            this.events[event] = [];
        }
        this.events[event].push(callback);
    }

    emit(event, data) {
        let callbacks = this.events[event];
        if (callbacks) {
            callbacks.forEach((callback) => {
                callback(data);
            });
        }
    }

    listen() {
        let self = this;

        let map = {
            38: 0, // Up
            39: 1, // Right
            40: 2, // Down
            37: 3, // Left
            75: 0, // Vim up
            76: 1, // Vim right
            74: 2, // Vim down
            72: 3, // Vim left
            87: 0, // W
            68: 1, // D
            83: 2, // S
            65: 3  // A
        };

        // Respond to direction keys
        document.addEventListener("keydown", (event) => {
            let modifiers = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
            let mapped = map[event.which];

            if (!modifiers) {
                if (mapped !== undefined) {
                    event.preventDefault();
                    self.emit("move", mapped);
                }
            }

            // R key restarts the game
            if (!modifiers && event.which === 82) {
                self.restart.call(self, event);
            }
        });

        // Respond to button presses
        this.bindButtonPress(".retry-button", this.restart);
        this.bindButtonPress(".restart-button", this.restart);
        this.bindButtonPress(".keep-playing-button", this.keepPlaying);
    }

    bindButtonPress(selector, fn) {
        let button = document.querySelector(selector);
        button.addEventListener("click", fn.bind(this));
        button.addEventListener("touchend", fn.bind(this));
    }

    restart(event) {
        event.preventDefault();
        this.emit("restart");
    }

    keepPlaying(event) {
        event.preventDefault();
        this.emit("keepPlaying");
    }
}

class HTMLActuator {
    constructor() {
        this.tileContainer = document.querySelector(".tile-container");
        this.scoreContainer = document.querySelector(".score-container");
        this.bestContainer = document.querySelector(".best-container");
        this.messageContainer = document.querySelector(".game-message");

        this.score = 0;
        this.tileMap = {}; // Map tile ID to DOM element
    }

    actuate(grid, metadata) {
        let self = this;

        window.requestAnimationFrame(() => {
            // Track which tiles we've processed this frame
            let activeIds = new Set();

            grid.cells.forEach((column) => {
                column.forEach((cell) => {
                    if (cell) {
                        self.addOrUpdateTile(cell);
                        activeIds.add(cell.id);

                        // Also handle merged tiles (they need to appear then vanish)
                        if (cell.mergedFrom) {
                            cell.mergedFrom.forEach(merged => {
                                self.addOrUpdateTile(merged);
                                activeIds.add(merged.id);
                                // Mark merged tiles for removal after animation? 
                                // Actually, standard 2048 keeps them for one frame then removes.
                                // But if we don't track them in 'activeIds', they are removed below.
                                // We need to keep them in DOM but maybe differentiate?
                                // Let's keep them in the map, but we know they won't be in the grid next time.
                                // So they will be removed naturally in the NEXT actuate.
                                // BUT strictly, 'mergedFrom' tiles are NOT in the grid.cells. 
                                // So this loop only hits the NEW merged tile.
                                // The OLD tiles (mergedFrom) are floating.
                            });
                        }
                    }
                });
            });

            // Remove tiles that aren't in the grid (and aren't parts of a merge animation)
            // Wait, if a tile was merged, it is no longer in grid.cells.
            // But we rendered it above inside 'cell.mergedFrom'.
            // So we need to ensure we don't delete them immediately.

            // Cleanup: Remove DOM elements for IDs not in activeIds
            for (let id in self.tileMap) {
                if (!activeIds.has(parseInt(id))) {
                    let wrapper = self.tileMap[id];
                    // Clean remove
                    if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
                    delete self.tileMap[id];
                }
            }

            self.updateScore(metadata.score);
            self.updateBestScore(metadata.bestScore);

            if (metadata.terminated) {
                if (metadata.over) {
                    self.message(false);
                } else if (metadata.won) {
                    self.message(true);
                }
            }
        });
    }

    continueGame() {
        this.clearMessage();
    }

    // clearContainer not needed anymore except for reset?
    clearContainer(container) {
        // ...
    }

    addOrUpdateTile(tile) {
        let wrapper = this.tileMap[tile.id];

        if (wrapper) {
            // Update existing
            // Position
            // If it's a mergedFrom tile, it stays at its old position? 
            // Or does it move to the merge point?
            // In 2048, merged tiles slide to the merge position, THEN disappear.
            // So we update its position class.

            // If it is the Result of a merge (the new larger tile), it appears at the destination.

            window.requestAnimationFrame(() => {
                this.applyClasses(wrapper, tile);
            });

            // Update value? (Only if changed, but tile objects are immutable usually or replaced)
            // If value changed, update text
            let inner = wrapper.querySelector(".tile-inner");
            if (inner.textContent != tile.value) {
                inner.textContent = tile.value;
            }

        } else {
            // Create new
            wrapper = document.createElement("div");
            let inner = document.createElement("div");

            // If this is a 'mergedFrom' tile, it existed before? 
            // No, the Tile object is the SAME object ref from previous state?
            // If Grid reuses objects, yes. 
            // My Grid implementation: 
            // 'insertTile' puts the object in.
            // 'moveTile' moves the object.
            // So IDs persist.

            // Initial position class
            // For a NEW tile (spawn), it appears at tile.x, tile.y.
            // For a merged result, it appears at tile.x, tile.y.

            this.applyClasses(wrapper, tile);

            inner.classList.add("tile-inner");
            inner.textContent = tile.value;

            // New tile animation
            if (tile.previousPosition) {
                // It moved? Should have been caught by 'wrapper' existing.
                // Unless serialization lost state?
                // We interact with live objects.
            } else if (tile.mergedFrom) {
                wrapper.classList.add("tile-merged");
                // The merged tile (result) pops
            } else {
                wrapper.classList.add("tile-new");
            }

            wrapper.appendChild(inner);
            this.tileContainer.appendChild(wrapper);
            this.tileMap[tile.id] = wrapper;
        }
    }

    applyClasses(element, tile) {
        // Base classes
        let position = { x: tile.x, y: tile.y };
        let positionClass = this.positionClass(position);

        let classes = ["tile", "tile-" + tile.value, positionClass];

        if (tile.value > 2048) classes.push("tile-super");

        // mergedFrom logic handled in addOrUpdate usually for animation
        // but simple state update:
        if (tile.mergedFrom) classes.push("tile-merged");

        element.setAttribute("class", classes.join(" "));
    }

    normalizePosition(position) {
        return { x: position.x + 1, y: position.y + 1 };
    }

    positionClass(position) {
        // position = this.normalizePosition(position);
        // return "tile-position-" + position.x + "-" + position.y;
        return "position-" + position.y + "-" + position.x;
        // css uses x as horizontal (column), y as vertical (row)
        // grid.js uses columns (x) then rows (y)
        // but visualize: x is column index, y is row index.
        // .position-x-y logic:
        // .position-0-0 -> left 0 top 0
        // .position-0-1 -> left 121 top 0 ? NO
        // In CSS:
        // .position-0-0 { transform: translate(0px, 0px); }
        // .position-1-0 { transform: translate(0px, 121px); }
        // So usually position-{row}-{col} or {y}-{x} depending on implementation.
        // My css:
        // .position-0-0 -> 0,0
        // .position-0-1 -> 121,0 (Starts with 0, so Row 0?) -> NO.
        // Let's check css again.
        // .position-0-0 { transform: translate(0px, 0px); }
        // .position-0-1 { transform: translate(121px, 0px); }
        // The first number is '0' for top row. So class is position-row-col.
        // position-y-x
    }

    updateScore(score) {
        this.clearContainer(this.scoreContainer);

        let difference = score - this.score;
        this.score = score;

        this.scoreContainer.textContent = this.score;

        if (difference > 0) {
            let addition = document.createElement("div");
            addition.classList.add("score-addition");
            addition.textContent = "+" + difference;

            this.scoreContainer.appendChild(addition);
        }
    }

    updateBestScore(bestScore) {
        this.bestContainer.textContent = bestScore;
    }

    message(won) {
        let type = won ? "game-won" : "game-over";
        let message = won ? "You win!" : "Game over!";

        this.messageContainer.classList.add(type);
        this.messageContainer.getElementsByTagName("p")[0].textContent = message;
    }

    clearMessage() {
        this.messageContainer.classList.remove("game-won");
        this.messageContainer.classList.remove("game-over");
    }
}

class LocalStorageManager {
    constructor() {
        this.bestScoreKey = "bestScore";
        this.storage = window.localStorage;
    }

    get() {
        return this.storage.getItem(this.bestScoreKey) || 0;
    }

    set(score) {
        this.storage.setItem(this.bestScoreKey, score);
    }
}

// Main initialization
window.requestAnimationFrame(() => {
    let game = new GameManager(4, KeyboardInputManager, HTMLActuator, LocalStorageManager);

    // AI Integration
    let aiButton = document.getElementById('ai-toggle');
    let aiRunning = false;
    let aiInterval = null;

    // Create AI instance
    let ai = new AI(game.grid);

    aiButton.addEventListener('click', () => {
        if (aiRunning) {
            stopAI();
        } else {
            startAI();
        }
    });

    function startAI() {
        if (aiRunning) return;
        aiRunning = true;
        aiButton.classList.add('active');
        aiButton.textContent = "Stop AI";
        document.body.classList.add('ai-running'); // Enable fast animations

        // AI Loop
        function runLoop() {
            if (!aiRunning) return;

            if (game.isGameTerminated()) {
                stopAI();
                return;
            }

            // Update AI grid reference
            ai.grid = game.grid;

            // Use setTimeout to yield to main thread for rendering
            setTimeout(() => {
                let bestMove = ai.getBestMove();

                if (bestMove !== null && bestMove !== -1 && bestMove !== undefined) {
                    game.move(bestMove);

                    // Loop immediately if running
                    // 20ms delay allows the 30ms transition to start visibly
                    if (aiRunning) setTimeout(runLoop, 20);
                } else {
                    stopAI();
                    console.log("AI stopped: No valid moves or game over");
                }
            }, 0);
        }

        runLoop();
    }

    function stopAI() {
        aiRunning = false;
        aiButton.classList.remove('active');
        aiButton.textContent = "Run AI";
        document.body.classList.remove('ai-running'); // Disable fast animations
    }
});
