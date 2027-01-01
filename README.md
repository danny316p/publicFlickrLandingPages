# publicFlickrLandingPages
For handling public landing and navigation pages for my Flickr albums

Requires Node.js 18 or newer for the built-in `fetch` API.

## Generate Flickr sitemaps

Run the consolidated generator to create sitemap HTML for every configured preset in public mode:

```sh
node sitemap-version/sitemap-consolidated.js
```

Add `--private` to generate private-mode sitemaps, `--refresh` to refresh cached Flickr data, or `--show-unprocessed-videos` to include unprocessed video counts after normal video counts in album and collection metadata. Unprocessed video labels are hidden by default. The display flag applies to every preset generated in that run.

Each generated sitemap includes its UTC generation time and the full Git commit hash of the source checkout.
Generated HTML files are saved in `sitemap-version/outputs/`.

To inspect the private collections tree returned by Flickr without generating sitemap files:

```sh
node sitemap-version/debug-private-collections.js
```

When using the deployment script, pass `--show-unprocessed-videos` after the optional deploy-directory argument to enable the labels in all generated modes and presets:

```sh
node sitemap-version/deploy-sitemaps.js <deploy-directory> --show-unprocessed-videos
```

## Convert a sitemap to Discord Markdown

Convert a generated sitemap HTML file from `sitemap-version/sitemap-consolidated.js` into nested Discord-friendly Markdown:

```sh
node convert-sitemap-to-discord.js sitemap.html
node convert-sitemap-to-discord.js sitemap.html --collection "vacation" --max-albums 10 --output discord.md
```

The positional HTML file is required. `--collection` selects collections whose titles contain the supplied substring (including their parent hierarchy), `--max-albums` limits the number of albums listed directly under each collection, and `--output` writes the result to a file instead of stdout.

## Optional sitemap header information

Copy `secrets/config.example.js` to `secrets/config.js` and replace the
placeholder Flickr credentials with your own. The optional `sitemapHeader`
object configures the generated page header; leave its fields empty or remove
the object to retain the default header.

All fields are optional. `about` is rendered as text, while links require an
`http` or `https` URL; invalid entries are ignored. Social entries can use
`iconUrl` for a logo image or `icon` for a text/emoji icon. Logo URLs must use
`http` or `https`; labels, icons, and the about text are HTML-escaped.

## Audit Flickr album privacy

Install the auditor's OAuth dependency, then run its collection audit:

```sh
npm install --prefix auditor
node auditor/audit_privacy.js
```

The auditor uses the Flickr credentials in `secrets/config.js`. Specify a scope
to run an audit: use `--collection "Collection name"` to audit a collection, or
`--album "Album name"` to audit one exact album title. When both flags are
provided, the album is matched only within that collection. With `--album`
alone, the auditor searches all your albums; if multiple albums share that
title, specify `--collection` to disambiguate. Running without either scope
prints usage and does not start an audit. In unscoped album reports, the
collection column is blank. Report filenames include the supplied scope, for
example `auditor/privacy_report_collection-My-Collection-<id>_album-My-Album-<id>.csv`
and the matching `album_summary_...csv`; the suffix keeps similarly named
scopes distinct. The detail report contains per-photo visibility, and the
summary report contains per-album counts.
Nested collections are included, with their full collection path in the reports.
Cached album/photo data is reused for up to 24 hours to resume large audits; pass
`--refresh` to refetch it. Each run rebuilds both reports from every photo, so
restarting an audit does not produce incomplete counts or empty CSVs. The
auditor requests each album once per Flickr privacy filter, avoiding a separate
API request for every photo.

Run the focused report tests with:

```sh
npm test --prefix auditor
```
## Convert Discord Markdown to HTML

Convert Discord Markdown from `convert-sitemap-to-discord.js` to restricted
HTML using only links, bold text, and line breaks:

```sh
node convert-discord-to-html.js discord.md
node convert-discord-to-html.js discord.md --output discord.html
```

The converter supports headings, bold text, links, and list items; unsafe link
schemes are rendered as plain text.
