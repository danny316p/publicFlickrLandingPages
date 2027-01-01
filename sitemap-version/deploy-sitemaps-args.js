const USAGE = [
    "Usage: node sitemap-version/deploy-sitemaps.js [deploy-directory] [options]",
    "",
    "Options:",
    "  --show-unprocessed-videos   Show unprocessed video counts (default: hidden)",
    "  --help                      Show this help",
    "",
    "The deploy directory defaults to DEPLOY_DIR, then secrets/sitemap-deploy.js."
].join("\n");

function parseArgs(args) {
    const parsed = {
        help: false,
        deployDir: undefined,
        showUnprocessedVideos: false
    };
    let optionsStarted = false;

    for (const arg of args) {
        if (arg === "--help") {
            parsed.help = true;
            optionsStarted = true;
        } else if (arg === "--show-unprocessed-videos") {
            parsed.showUnprocessedVideos = true;
            optionsStarted = true;
        } else if (arg.startsWith("-")) {
            throw new Error(`Unknown option: ${arg}`);
        } else if (optionsStarted) {
            throw new Error(`Unexpected positional argument after options: ${arg}`);
        } else if (parsed.deployDir !== undefined) {
            throw new Error(`Unexpected extra positional argument: ${arg}`);
        } else if (arg.length === 0) {
            throw new Error("Deploy directory must not be empty");
        } else {
            parsed.deployDir = arg;
        }
    }

    return parsed;
}

module.exports = { USAGE, parseArgs };
