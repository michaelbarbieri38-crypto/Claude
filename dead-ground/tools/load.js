// Loads the game logic into Node without a browser.
const path = require('path');
const SIM_FILES = ['rng', 'data', 'map', 'path', 'sim', 'combat', 'ai'];
for (const f of SIM_FILES) require(path.join(__dirname, '..', 'src', 'sim', f + '.js'));
module.exports = globalThis.DG;
module.exports.SIM_FILES = SIM_FILES;
