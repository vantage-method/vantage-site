/**
 * Build Script — Assembles index.html from template + section includes,
 * concatenates/minifies CSS, and strips HTML comments.
 *
 * Usage:  node build.js
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TEMPLATE = 'index.template.html';
const OUTPUT = 'index.html';
const DIST_DIR = 'dist';
const INCLUDE_RE = /^(\s*)<!--\s*@include\s+([\w./-]+)\s*-->\s*$/;

// Service landing page templates (same @include system)
const LANDING_PAGES = [
    'google-ads',
    'facebook-ads',
    'google-meta-ads',
    'custom-website',
    'starter-pack',
    'evaluation'
];

// CSS files in load order (matches the original stylesheet order)
const CSS_FILES = [
    'shared/base.css',
    'sections/hero/hero.css',
    'sections/mountains/mountains.css',
    'sections/principles/principles.css',
    'sections/how-we-work/how-we-work.css',
    'sections/what-we-do/what-we-do.css',
    'sections/team/team.css',
    'sections/portfolio/portfolio.css',
    'sections/social-proof/social-proof.css',
    'sections/pricing/pricing.css',
    'sections/cta/cta.css',
    'shared/footer.css'
];

const COMPILED_CSS = 'assets/compiled.css';

/* ── CSS build ───────────────────────────────────────────── */

function minifyCSS(css) {
    return css
        .replace(/\/\*[\s\S]*?\*\//g, '')        // strip comments
        .replace(/\s+/g, ' ')                     // collapse whitespace
        .replace(/\s*([{}:;,>~])\s*/g, '$1')       // trim around special chars (not + which calc() needs)
        .replace(/;}/g, '}')                      // drop trailing semicolons
        .trim();
}

function buildCSS() {
    console.log('CSS:');
    let combined = '';

    for (const file of CSS_FILES) {
        const full = path.join(__dirname, file);
        if (!fs.existsSync(full)) {
            console.error(`  ERROR: CSS file not found: ${file}`);
            process.exit(1);
        }
        combined += fs.readFileSync(full, 'utf8') + '\n';
    }

    const minified = minifyCSS(combined);
    fs.writeFileSync(path.join(__dirname, COMPILED_CSS), minified, 'utf8');

    const origKB = (combined.length / 1024).toFixed(1);
    const minKB = (minified.length / 1024).toFixed(1);
    const pct = (((combined.length - minified.length) / combined.length) * 100).toFixed(0);
    console.log(`  ${CSS_FILES.length} files → ${COMPILED_CSS}  (${origKB} KB → ${minKB} KB, −${pct}%)`);
}

/* ── HTML build ──────────────────────────────────────────── */

/**
 * Strip HTML comments from output.
 * Preserves content inside <script> and <style> blocks.
 */
function stripHTMLComments(html) {
    var result = '';
    var i = 0;
    while (i < html.length) {
        // Check for <script or <style blocks — pass through unchanged
        if (html[i] === '<') {
            var lower = html.slice(i, i + 8).toLowerCase();
            if (lower.startsWith('<script') || lower.startsWith('<style')) {
                var tagName = lower.startsWith('<script') ? 'script' : 'style';
                var endTag = '</' + tagName;
                var endIdx = html.toLowerCase().indexOf(endTag, i + 1);
                if (endIdx === -1) {
                    result += html.slice(i);
                    break;
                }
                // Include through the closing tag
                var closeTagEnd = html.indexOf('>', endIdx) + 1;
                result += html.slice(i, closeTagEnd);
                i = closeTagEnd;
                continue;
            }
        }

        // Check for HTML comment
        if (html.slice(i, i + 4) === '<!--') {
            var commentEnd = html.indexOf('-->', i + 4);
            if (commentEnd !== -1) {
                // Skip the comment and any trailing whitespace/newline
                i = commentEnd + 3;
                // Consume the newline after the comment if it's on its own line
                if (html[i] === '\n') i++;
                continue;
            }
        }

        result += html[i];
        i++;
    }
    return result;
}

function buildHTML() {
    console.log('HTML:');
    const template = fs.readFileSync(path.join(__dirname, TEMPLATE), 'utf8');

    // Replace @include directives with file contents
    const assembled = template.split('\n').map(line => {
        const match = line.match(INCLUDE_RE);
        if (!match) return line;

        const indent = match[1];
        const filePath = match[2];
        const fullPath = path.join(__dirname, filePath);

        if (!fs.existsSync(fullPath)) {
            console.error(`  ERROR: Include file not found: ${filePath}`);
            process.exit(1);
        }

        const content = fs.readFileSync(fullPath, 'utf8').trimEnd();
        return content.split('\n').map(l => l.length ? indent + l : '').join('\n');
    }).join('\n');

    // Strip HTML comments
    const stripped = stripHTMLComments(assembled);

    fs.writeFileSync(path.join(__dirname, OUTPUT), stripped, 'utf8');

    const includeCount = template.split('\n').filter(l => INCLUDE_RE.test(l)).length;
    const assembledKB = (assembled.length / 1024).toFixed(1);
    const strippedKB = (stripped.length / 1024).toFixed(1);
    console.log(`  ${includeCount} sections included`);
    console.log(`  Comments stripped: ${assembledKB} KB → ${strippedKB} KB`);
}

/* ── Cache-busting ───────────────────────────────────────── */

/**
 * Compute a short content hash from compiled CSS + all local JS files.
 * Appended as ?v=HASH to local asset URLs so browsers fetch fresh copies
 * whenever any source file changes.
 */
function computeBuildHash() {
    const hash = crypto.createHash('md5');
    hash.update(fs.readFileSync(path.join(__dirname, COMPILED_CSS), 'utf8'));
    const jsPattern = /src="\/?((?:shared|sections)\/[^"]+\.js)"/g;
    const template = fs.readFileSync(path.join(__dirname, TEMPLATE), 'utf8');
    let m;
    while ((m = jsPattern.exec(template)) !== null) {
        const jsPath = path.join(__dirname, m[1]);
        if (fs.existsSync(jsPath)) {
            hash.update(fs.readFileSync(jsPath, 'utf8'));
        }
    }
    return hash.digest('hex').slice(0, 8);
}

function cacheBust(html, hash) {
    // Bust compiled CSS (relative or root-absolute path)
    html = html.replace(
        /href="(\/?assets\/compiled\.css)"/,
        'href="$1?v=' + hash + '"'
    );
    // Bust local JS files (shared/ and sections/, relative or root-absolute)
    html = html.replace(
        /src="(\/?(?:shared|sections)\/[^"]+\.js)"/g,
        'src="$1?v=' + hash + '"'
    );
    return html;
}

/* ── Landing page build ──────────────────────────────────── */

/**
 * Process @include directives in a template string.
 * Returns the assembled HTML.
 */
function processIncludes(templateStr) {
    return templateStr.split('\n').map(line => {
        const match = line.match(INCLUDE_RE);
        if (!match) return line;

        const indent = match[1];
        const filePath = match[2];
        const fullPath = path.join(__dirname, filePath);

        if (!fs.existsSync(fullPath)) {
            console.error(`  ERROR: Include file not found: ${filePath}`);
            process.exit(1);
        }

        const content = fs.readFileSync(fullPath, 'utf8').trimEnd();
        return content.split('\n').map(l => l.length ? indent + l : '').join('\n');
    }).join('\n');
}

function buildLandingPages() {
    console.log('Landing pages:');
    let count = 0;

    for (const page of LANDING_PAGES) {
        const templatePath = path.join(__dirname, page, 'index.template.html');
        const outputPath = path.join(__dirname, page, 'index.html');

        if (!fs.existsSync(templatePath)) {
            console.log(`  SKIP: ${page}/index.template.html not found`);
            continue;
        }

        const template = fs.readFileSync(templatePath, 'utf8');
        const assembled = processIncludes(template);
        const stripped = stripHTMLComments(assembled);
        fs.writeFileSync(outputPath, stripped, 'utf8');
        count++;
    }

    console.log(`  ${count} landing pages built`);
}

/* ── Publish directory ───────────────────────────────────── */

const PUBLISH_PATHS = [
    '404.html',
    'agent',
    'app',
    'assessment',
    'assets',
    'bethany',
    'blaise',
    'booking',
    'custom-website',
    'engine',
    'evaluation',
    'facebook-ads',
    'google-ads',
    'google-meta-ads',
    'index.html',
    'intake',
    'kenny',
    'legacy',
    'llms.txt',
    'partnerships',
    'payment-setup-cancelled',
    'payment-setup-complete',
    'privacy',
    'randy',
    'robots.txt',
    'sections',
    'shared',
    'sitemap.xml',
    'starter-pack',
    'terms',
    'zach'
];

const PRIVATE_PATTERNS = [
    /\.template\.html$/i,
    /\.psd$/i,
    /(^|\/)\.DS_Store$/i,
    /(^|\/)README\.md$/i,
    /(^|\/)CLAUDE\.md$/i,
    /(^|\/)build\.js$/i,
    /(^|\/)netlify\.toml$/i,
    /(^|\/)package(-lock)?\.json$/i,
    /(^|\/)\.git(\/|$)/i,
    /(^|\/)node_modules(\/|$)/i,
    /^scripts(\/|$)/i,
    /^design(\/|$)/i,
    /^reference(\/|$)/i,
    // HTML fragments in sections/ and shared/ are build-time inputs (inlined
    // or @included into pages), not pages. Their CSS, JS and images still ship.
    /^(sections|shared)\/.*\.html$/i
];

function isPrivatePath(relativePath) {
    return PRIVATE_PATTERNS.some(pattern => pattern.test(relativePath));
}

function copyPublishPath(sourceRoot, distRoot, relativePath) {
    if (isPrivatePath(relativePath)) return;

    const sourcePath = path.join(sourceRoot, relativePath);
    if (!fs.existsSync(sourcePath)) return;

    const stat = fs.statSync(sourcePath);
    if (stat.isDirectory()) {
        for (const entry of fs.readdirSync(sourcePath)) {
            copyPublishPath(sourceRoot, distRoot, path.join(relativePath, entry));
        }
        return;
    }

    const destPath = path.join(distRoot, relativePath);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(sourcePath, destPath);
}

function buildPublishDirectory() {
    const distRoot = path.join(__dirname, DIST_DIR);
    fs.rmSync(distRoot, { recursive: true, force: true });
    fs.mkdirSync(distRoot, { recursive: true });

    for (const relativePath of PUBLISH_PATHS) {
        copyPublishPath(__dirname, distRoot, relativePath);
    }

    console.log(`Publish: copied public site files to ${DIST_DIR}/`);
}

/* ── Run ─────────────────────────────────────────────────── */

buildCSS();
buildHTML();
buildLandingPages();

const hash = computeBuildHash();
const outputPath = path.join(__dirname, OUTPUT);
const html = fs.readFileSync(outputPath, 'utf8');
const busted = cacheBust(html, hash);
fs.writeFileSync(outputPath, busted, 'utf8');
console.log(`Cache-bust: ?v=${hash} appended to local CSS/JS references.`);

buildPublishDirectory();

console.log('Done.');
