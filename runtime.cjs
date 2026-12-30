const { join } = require("node:path");

const home = process.env.SWAY_HOME || join(__dirname, "..");
module.exports = {
  cache: join(home, ".cache", "sway-v1"),
  python: join(home, ".venv", "bin", "python"),
};
