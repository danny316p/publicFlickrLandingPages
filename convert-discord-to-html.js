#!/usr/bin/env node

const fs = require("fs");

function usage() {
    return [
        "Usage: node convert-discord-to-html.js <discord.md> [--output <file>]",
        "",
        "Converts Discord-style Markdown to HTML using only <a>, <b>, and <br /> tags."
    ].join("\n");
}

function parseArgs(args) {
    const options = { input: null, output: null };
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === "--help" || arg === "-h") {
            console.log(usage());
            process.exit(0);
        }
        if (arg === "--output") {
            if (i + 1 >= args.length) throw new Error("--output requires a value");
            options.output = args[++i];
            continue;
        }
        if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
        if (options.input) throw new Error("Only one input Markdown file may be supplied");
        options.input = arg;
    }
    if (!options.input) throw new Error("An input Markdown file is required");
    return options;
}

function escapeHtml(value) {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function unescapeMarkdown(value) {
    return value.replace(/\\([\\`*_{}\[\]()#+.!|>~-])/g, "$1");
}

function safeHref(value) {
    const href = unescapeMarkdown(value);
    return /^(https?:\/\/|\/|#)/i.test(href) ? href : null;
}

function renderInline(markdown) {
    const tokenPattern = /\[((?:\\.|[^\]\\])+)\]\(((?:\\.|[^)])+)\)|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__/g;
    let output = "";
    let position = 0;
    let match;
    while ((match = tokenPattern.exec(markdown))) {
        output += escapeHtml(unescapeMarkdown(markdown.slice(position, match.index)));
        if (match[1] !== undefined) {
            const href = safeHref(match[2]);
            const label = escapeHtml(unescapeMarkdown(match[1]));
            output += href === null
                ? label
                : `<a href="${escapeHtml(href)}">${label}</a>`;
        } else {
            const boldText = match[3] === undefined ? match[4] : match[3];
            output += `<b>${renderInline(boldText)}</b>`;
        }
        position = tokenPattern.lastIndex;
    }
    output += escapeHtml(unescapeMarkdown(markdown.slice(position)));
    return output;
}

function convert(markdown) {
    return markdown.split(/\r?\n/).map(line => {
        const heading = line.match(/^\s{0,3}#{1,6}\s+(.*)$/);
        if (heading) return `<b>${renderInline(heading[1])}</b><br />`;
        const listItem = line.match(/^\s*[-*+]\s+(.*)$/);
        if (listItem) return `• ${renderInline(listItem[1])}<br />`;
        return line ? `${renderInline(line)}<br />` : "<br />";
    }).join("\n");
}

function main() {
    try {
        const options = parseArgs(process.argv.slice(2));
        const html = convert(fs.readFileSync(options.input, "utf8"));
        if (options.output) fs.writeFileSync(options.output, html);
        else process.stdout.write(html);
    } catch (error) {
        console.error(`Error: ${error.message}`);
        console.error(usage());
        process.exitCode = 1;
    }
}

if (require.main === module) main();

module.exports = { convert, renderInline };
