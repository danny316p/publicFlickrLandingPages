const USAGE = [
    "Usage: node sitemap-version/sitemap-consolidated.js [options]",
    "",
    "Options:",
    "  --private                   Generate private-mode sitemaps (default: public)",
    "  --refresh                   Ignore cached Flickr data (default: reuse cache)",
    "  --fast                      Use Flickr's reported media totals without deduplication",
    "  --show-unprocessed-videos   Show unprocessed video counts (default: hidden)",
    "  --help                      Show this help"
].join("\n");

function parseArgs(args) {
    const parsed = {
        help: false,
        privateMode: false,
        refresh: false,
        fast: false,
        showUnprocessedVideos: false
    };
    const options = {
        "--help": "help",
        "--private": "privateMode",
        "--refresh": "refresh",
        "--fast": "fast",
        "--show-unprocessed-videos": "showUnprocessedVideos"
    };

    for (const arg of args) {
        const key = options[arg];
        if (!key) {
            if (arg.startsWith("-")) {
                throw new Error(`Unknown option: ${arg}`);
            }
            throw new Error(`Unexpected positional argument: ${arg}`);
        }
        parsed[key] = true;
    }

    return parsed;
}

module.exports = { USAGE, parseArgs };
