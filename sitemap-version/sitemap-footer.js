const { execFileSync } = require("child_process");

function getSourceCommit() {
    const commit = execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: __dirname,
        encoding: "utf8"
    }).trim();
    if (!/^[0-9a-f]{40,64}$/i.test(commit)) {
        throw new Error(`Invalid source commit hash: ${commit}`);
    }
    return commit;
}

function renderGenerationFooter(generatedAt, commit) {
    if (!(generatedAt instanceof Date) || Number.isNaN(generatedAt.getTime())) {
        throw new TypeError("A valid generation date is required");
    }
    if (!/^[0-9a-f]{40,64}$/i.test(commit)) {
        throw new TypeError("A valid source commit hash is required");
    }

    const isoDate = generatedAt.toISOString();
    const readableDate = `${isoDate.slice(0, 19).replace("T", " ")} UTC`;
    return `<footer class="generation-footer">Generated ${readableDate} from source commit <code>${commit}</code>.</footer>`;
}

module.exports = { getSourceCommit, renderGenerationFooter };
