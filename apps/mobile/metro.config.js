const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

// Monorepo: watch the workspace root and resolve hoisted dependencies.
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];

// Watching the workspace is required for `packages/*`, but build output and
// caches are large, change constantly, and are never imported by the app.
// Excluding them keeps Metro's startup fast on Windows.
// Expo's default is already an array of RegExps; Metro refuses arrays whose
// patterns do not share the same flags, so flatten instead of nesting.
config.resolver.blockList = [
  ...(Array.isArray(config.resolver.blockList)
    ? config.resolver.blockList
    : config.resolver.blockList
      ? [config.resolver.blockList]
      : []),
  /[\\/]apps[\\/]web[\\/]\.next[\\/].*/,
  /[\\/]apps[\\/]api[\\/]dist[\\/].*/,
  /[\\/]\.turbo[\\/].*/,
  /[\\/]\.git[\\/].*/,
];

module.exports = config;
