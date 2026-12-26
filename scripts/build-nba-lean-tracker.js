#!/usr/bin/env node
/**
 * /nba/leans/ was Leo's public lean tracker. It came down at the 2026-12-26 cutover (scripts/lib/lean-cutover.js):
 * leans are no longer public calls, and a discontinued product's record leaves the site. The graded history
 * stays untouched in data/nba/prop-picks/. Old links land on the player projections page.
 *   node scripts/build-nba-lean-tracker.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
fs.writeFileSync(path.join(__dirname, "../nba/leans/index.html"), `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>NBA player projections have moved | Leo</title>
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=/nba/tools/player-props/">
<link rel="canonical" href="https://ndhorizon.com/nba/tools/player-props/">
<link rel="stylesheet" href="/css/style.css">
</head>
<body>
<main style="max-width:640px;margin:0 auto;padding:40px 16px">
<h1>This page has moved</h1>
<p>Leo no longer publishes player leans. See <a href="/nba/tools/player-props/">Leo&rsquo;s NBA player projections</a>, or the <a href="/nba/results/">graded NBA results</a>.</p>
</main>
</body>
</html>
`);
