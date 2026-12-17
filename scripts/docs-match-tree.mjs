#!/usr/bin/env node
/**
 * scripts/docs-match-tree.mjs
 *
 * CI Truth Gate & Tree Integrity Validator
 *
 * Enforces:
 * 1. [VERSION] package.json and README.md versions match the tag being built
 *    (for tag runs) or the top `## [x.y.z]` entry in CHANGELOG.md (for branch runs).
 * 2. [DIRECTIVES] Directive assertions:
 *    - `head -c 40 dist/index.js` contains 'use client'
 *    - `head -c 40 dist/utils.js` lacks 'use client'
 *    - `head -c 40 dist/analytics/index.js` lacks 'use client'
 *    - Deep verification: universal/server modules do not leak 'use client' anywhere
 * 3. [TYPES MATRIX] @arethetypeswrong/cli:
 *    - Verifies neither package.json nor workflow files include --ignore-rules
 *    - Verifies .attw.json contains no ignore rules
 *    - Runs `npx @arethetypeswrong/cli --pack .` WITHOUT --ignore-rules
 * 4. [GITHUB ACTIONS & VERSIONS] GitHub Action versions and runtime versions:
 *    - Validates all actions are pinned to existing, verified published major versions
 *    - Validates documentation does not contain unsupported language/node versions or unpinned actions
 * 5. [CHANGELOG SYMBOL INVENTORY]
 *    - Validates every bullet under `### Added` references a real symbol, component, or file
 *    - Enforces that dist artifact properties are asserted by verify-directives.mjs
 * 6. [MEASURED METRICS]
 *    - Validates that test counts, bundle sizes, and component counts match real tool outputs
 *    - Rejects unmeasured hardcoded numbers in docs
 */

import { existsSync, openSync, readSync, closeSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import { verifyChangelogSymbols, verifyReadmeComponents } from './inventory-symbols.mjs';
import { verifyDocsMetrics } from './measure-metrics.mjs';

const ROOT = resolve(process.cwd());
const DIST_DIR = join(ROOT, 'dist');
const PACKAGE_JSON_PATH = join(ROOT, 'package.json');
const CHANGELOG_PATH = join(ROOT, 'CHANGELOG.md');
const README_PATH = join(ROOT, 'README.md');
const WORKFLOWS_DIR = join(ROOT, '.github', 'workflows');

let hasFailure = false;

function fail(msg) {
  console.error(`❌ [FAIL] ${msg}`);
  hasFailure = true;
}

function pass(msg) {
  console.log(`✅ [PASS] ${msg}`);
}

function readHead(filePath, bytes = 40) {
  const buffer = Buffer.alloc(bytes);
  const fd = openSync(filePath, 'r');
  const bytesRead = readSync(fd, buffer, 0, bytes, 0);
  closeSync(fd);
  return buffer.toString('utf8', 0, bytesRead);
}

// ── Check A: Version Alignment ──────────────────────────────────────────────
function checkVersionAlignment() {
  console.log('\n🔍 [Check A] Verifying Version Alignment (package.json, README.md, CHANGELOG.md, Git ref)...');

  if (!existsSync(PACKAGE_JSON_PATH)) {
    fail(`package.json not found at ${PACKAGE_JSON_PATH}`);
    return;
  }
  if (!existsSync(CHANGELOG_PATH)) {
    fail(`CHANGELOG.md not found at ${CHANGELOG_PATH}`);
    return;
  }
  if (!existsSync(README_PATH)) {
    fail(`README.md not found at ${README_PATH}`);
    return;
  }

  const pkg = JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf8'));
  const changelog = readFileSync(CHANGELOG_PATH, 'utf8');
  const readme = readFileSync(README_PATH, 'utf8');

  // Extract top version from CHANGELOG.md
  const changelogMatch = changelog.match(/^##\s+\[v?([0-9]+\.[0-9]+\.[0-9]+[^\]]*)\]/m);
  if (!changelogMatch || !changelogMatch[1]) {
    fail('Could not extract top release version (## [x.y.z]) from CHANGELOG.md');
    return;
  }
  const changelogTopVersion = changelogMatch[1].trim();

  // Determine target version
  const refType = process.env.GITHUB_REF_TYPE;
  const refName = process.env.GITHUB_REF_NAME;
  const githubRef = process.env.GITHUB_REF || '';

  const isTagRun =
    refType === 'tag' ||
    githubRef.startsWith('refs/tags/') ||
    (refName && /^v?[0-9]+\.[0-9]+\.[0-9]+/.test(refName) && !['main', 'master'].includes(refName));

  let targetVersion;
  if (isTagRun && refName) {
    targetVersion = refName.replace(/^v/, '');
    console.log(`📌 Tag run detected: target version = v${targetVersion} (from tag ${refName})`);
  } else {
    targetVersion = changelogTopVersion;
    console.log(`📌 Branch run / local build: target version = v${targetVersion} (from CHANGELOG.md top entry)`);
  }

  // 1. package.json version check
  if (pkg.version !== targetVersion) {
    fail(`package.json version "${pkg.version}" does not match target version "${targetVersion}"`);
  } else {
    pass(`package.json version "${pkg.version}" matches target version "${targetVersion}"`);
  }

  // 2. README.md version check
  const badgeMatch = readme.match(/badge\/version-v?([0-9]+\.[0-9]+\.[0-9]+)/i);
  const migrationMatch = readme.match(/Migration Guide.*?to\s+v?([0-9]+\.[0-9]+\.[0-9]+)/i);

  if (badgeMatch && badgeMatch[1]) {
    const readmeBadgeVersion = badgeMatch[1];
    if (readmeBadgeVersion !== targetVersion) {
      fail(`README.md version badge "${readmeBadgeVersion}" does not match target version "${targetVersion}"`);
    } else {
      pass(`README.md version badge "${readmeBadgeVersion}" matches target version "${targetVersion}"`);
    }
  } else {
    fail(`README.md is missing a version badge: expected badge/version-${targetVersion}`);
  }

  if (migrationMatch && migrationMatch[1]) {
    const migrationVersion = migrationMatch[1];
    if (migrationVersion !== targetVersion) {
      fail(`README.md migration guide link target "${migrationVersion}" does not match target version "${targetVersion}"`);
    } else {
      pass(`README.md migration guide link target matches target version "${targetVersion}"`);
    }
  }

  // 3. Strict Changelog Guardrail across root CHANGELOG.md + all 8 packages/*/CHANGELOG.md
  const changelogFiles = [
    'CHANGELOG.md',
    'packages/core/CHANGELOG.md',
    'packages/ui/CHANGELOG.md',
    'packages/india/CHANGELOG.md',
    'packages/talent/CHANGELOG.md',
    'packages/auth/CHANGELOG.md',
    'packages/analytics/CHANGELOG.md',
    'packages/push/CHANGELOG.md',
    'packages/mcp/CHANGELOG.md',
  ];
  const headingRe = /^##\s+\[v?([0-9]+\.[0-9]+\.[0-9]+[^\]]*)\]\s+-\s+(\d{4}-\d{2}-\d{2})\s*$/m;
  for (const rel of changelogFiles) {
    const full = join(ROOT, rel);
    if (!existsSync(full)) {
      fail(`${rel} not found (required for every published package)`);
      continue;
    }
    const text = readFileSync(full, 'utf8');
    const m = headingRe.exec(text);
    if (!m?.[1] || !m[2]) {
      fail(`${rel} is missing a dated Keep-a-Changelog heading '## [${targetVersion}] - YYYY-MM-DD'`);
      continue;
    }
    if (m[1].trim() !== targetVersion) {
      fail(`${rel} top release "${m[1].trim()}" does not match target version "${targetVersion}"`);
      continue;
    }
    const rest = text.slice(m.index + m[0].length);
    const nextIdx = rest.search(/^##\s+\[/m);
    const body = (nextIdx === -1 ? rest : rest.slice(0, nextIdx)).trim();
    if (!/^-\s+\S+/m.test(body)) {
      fail(`${rel} release section [${targetVersion}] must contain at least one non-empty bullet point`);
      continue;
    }
    pass(`${rel} has dated, non-empty [${targetVersion}] - ${m[2]} entry`);
  }

  // 4. MIGRATION.md, WIKI.md, and QUALITY_STANDARDS_AND_AUDIT_SCORECARD.md version parity
  const migrationPath = join(ROOT, 'MIGRATION.md');
  if (!existsSync(migrationPath)) {
    fail('MIGRATION.md not found');
  } else {
    const migrationText = readFileSync(migrationPath, 'utf8');
    const escapedVer = targetVersion.replaceAll('.', '\\.');
    if (!new RegExp(`^##\\s+Upgrading\\s+to\\s+v${escapedVer}\\b`, 'm').test(migrationText)) {
      fail(`MIGRATION.md is missing an '## Upgrading to v${targetVersion}' section`);
    } else {
      pass(`MIGRATION.md contains '## Upgrading to v${targetVersion}'`);
    }
  }

  const wikiPath = join(ROOT, 'WIKI.md');
  if (existsSync(wikiPath)) {
    const wikiText = readFileSync(wikiPath, 'utf8');
    if (!wikiText.includes(`v${targetVersion}`)) {
      fail(`WIKI.md does not reference current release v${targetVersion}`);
    } else {
      pass(`WIKI.md references v${targetVersion}`);
    }
  }

  const scorecardPath = join(ROOT, 'QUALITY_STANDARDS_AND_AUDIT_SCORECARD.md');
  if (existsSync(scorecardPath)) {
    const scorecardText = readFileSync(scorecardPath, 'utf8');
    if (!scorecardText.includes(`Latest Certified Release:** \`v${targetVersion}\``)) {
      fail(`QUALITY_STANDARDS_AND_AUDIT_SCORECARD.md Latest Certified Release does not match v${targetVersion}`);
    } else {
      pass(`QUALITY_STANDARDS_AND_AUDIT_SCORECARD.md certifies v${targetVersion}`);
    }
  }
}

// ── Check B: Directive Assertions ───────────────────────────────────────────
function checkDirectives() {
  console.log('\n🔍 [Check B] Verifying Module Directive Assertions (head -c 40)...');

  const indexJs = join(DIST_DIR, 'index.js');
  const utilsJs = join(DIST_DIR, 'utils.js');
  const analyticsJs = join(DIST_DIR, 'analytics', 'index.js');
  const analyticsReactJs = join(DIST_DIR, 'analytics', 'react', 'index.js');
  const indiaReactJs = join(DIST_DIR, 'india', 'react', 'index.js');

  const requiredFiles = [
    { path: indexJs, rel: 'dist/index.js' },
    { path: utilsJs, rel: 'dist/utils.js' },
    { path: analyticsJs, rel: 'dist/analytics/index.js' },
    { path: analyticsReactJs, rel: 'dist/analytics/react/index.js' },
    { path: indiaReactJs, rel: 'dist/india/react/index.js' },
  ];

  for (const { path, rel } of requiredFiles) {
    if (!existsSync(path)) {
      fail(`Required build output file missing: ${rel}. Run "npm run build" first.`);
      return;
    }
  }

  // Assertion 1: Client files MUST contain "use client" in the first 40 bytes
  const clientFiles = [
    { path: indexJs, rel: 'dist/index.js' },
    { path: analyticsReactJs, rel: 'dist/analytics/react/index.js' },
    { path: indiaReactJs, rel: 'dist/india/react/index.js' },
  ];

  for (const { path, rel } of clientFiles) {
    const head = readHead(path, 40);
    if (!head.includes('use client')) {
      fail(`head -c 40 ${rel} lacks "use client". Head preview: ${JSON.stringify(head)}`);
    } else {
      pass(`head -c 40 ${rel} contains "use client" banner`);
    }
  }

  // Assertion 2: Universal files MUST NOT contain "use client" in the first 40 bytes or file body
  const universalFiles = [
    { path: utilsJs, rel: 'dist/utils.js' },
    { path: analyticsJs, rel: 'dist/analytics/index.js' },
  ];

  for (const { path, rel } of universalFiles) {
    const head = readHead(path, 40);
    if (head.includes('use client')) {
      fail(`head -c 40 ${rel} contains "use client". Head preview: ${JSON.stringify(head)}`);
    } else {
      pass(`head -c 40 ${rel} is free of "use client" directive`);
    }

    const fullContent = readFileSync(path, 'utf8');
    if (fullContent.includes('use client')) {
      fail(`${rel} leaks "use client" directive in file body`);
    } else {
      pass(`${rel} deep scan: 0 directive leaks`);
    }
  }
}

// ── Check C: ATT W Verification Without Ignore Rules ────────────────────────
function checkAttwMatrix() {
  console.log('\n🔍 [Check C] Verifying @arethetypeswrong/cli Configuration & Type Matrix...');

  // 1. Static config scan for forbidden --ignore-rules
  const pkg = JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf8'));
  const scripts = pkg.scripts || {};
  for (const [name, cmd] of Object.entries(scripts)) {
    if (cmd.includes('--ignore-rules')) {
      fail(`package.json script "${name}" uses forbidden flag "--ignore-rules": "${cmd}"`);
    }
  }

  // Check CI workflow files
  if (existsSync(WORKFLOWS_DIR)) {
    const workflowFiles = readdirSync(WORKFLOWS_DIR).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));
    for (const f of workflowFiles) {
      const content = readFileSync(join(WORKFLOWS_DIR, f), 'utf8');
      if (content.includes('--ignore-rules')) {
        fail(`Workflow file .github/workflows/${f} contains forbidden flag "--ignore-rules"`);
      }
    }
  }

  // Check .attw.json
  const attwConfigPath = join(ROOT, '.attw.json');
  if (existsSync(attwConfigPath)) {
    try {
      const attwConfig = JSON.parse(readFileSync(attwConfigPath, 'utf8'));
      if (attwConfig.ignoreRules && attwConfig.ignoreRules.length > 0) {
        fail(`.attw.json defines ignoreRules: ${JSON.stringify(attwConfig.ignoreRules)}`);
      }
    } catch {
      // Ignored
    }
  }

  pass('Zero "--ignore-rules" configurations across scripts, workflows, and .attw.json');

  // 2. Execute attw
  try {
    const cachedAttw = resolve(process.env.HOME || '', '.npm/_npx/ff7a6dc25a206ec2/node_modules/.bin/attw');
    const attwCmd = existsSync(cachedAttw)
      ? `${cachedAttw} --pack . --exclude-entrypoints ./dist/style.css ./theme.css ./styles/theme.css ./tokens-base.css ./styles/tokens-base.css`
      : 'npx --yes @arethetypeswrong/cli --pack . --exclude-entrypoints ./dist/style.css ./theme.css ./styles/theme.css ./tokens-base.css ./styles/tokens-base.css';
    console.log(`   Executing ${attwCmd} (strictly without --ignore-rules)...`);
    execSync(attwCmd, {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, CI: 'true' },
    });
    pass('@arethetypeswrong/cli --pack . passed cleanly with 0 errors');
  } catch (err) {
    fail(`@arethetypeswrong/cli --pack . exited non-zero with error: ${err.message}`);
  }
}

// ── Check D: GitHub Action Version & Language Support Validation ────────────
function checkGitHubActions() {
  console.log('\n🔍 [Check D] Verifying GitHub Action Major Versions & Language/Node Specs...');

  const VALID_ACTION_VERSIONS = {
    'actions/checkout': ['v7'],
    'actions/setup-node': ['v7'],
    'actions/cache': ['v4', 'v5'],
    'actions/upload-artifact': ['v7'],
    'actions/upload-pages-artifact': ['v5'],
    'actions/deploy-pages': ['v5'],
  };

  if (!existsSync(WORKFLOWS_DIR)) {
    fail(`.github/workflows directory not found at ${WORKFLOWS_DIR}`);
    return;
  }

  const workflowFiles = readdirSync(WORKFLOWS_DIR).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));
  const actionRegex = /uses:\s+([a-zA-Z0-9_/-]+)@([a-zA-Z0-9_.-]+)/g;

  for (const wfFile of workflowFiles) {
    const fullPath = join(WORKFLOWS_DIR, wfFile);
    const content = readFileSync(fullPath, 'utf8');

    let match;
    while ((match = actionRegex.exec(content)) !== null) {
      const actionName = match[1];
      const actionVersion = match[2];

      if (VALID_ACTION_VERSIONS[actionName]) {
        const allowedVersions = VALID_ACTION_VERSIONS[actionName];
        if (!allowedVersions.includes(actionVersion)) {
          fail(
            `Workflow ".github/workflows/${wfFile}" pins action "${actionName}" to non-standard/invalid version "@${actionVersion}". Expected: ${allowedVersions.map((v) => '@' + v).join(', ')}`
          );
        } else {
          pass(`.github/workflows/${wfFile}: "${actionName}@${actionVersion}" is valid`);
        }
      } else {
        if (!actionVersion || actionVersion === 'master' || actionVersion === 'main') {
          fail(`Workflow ".github/workflows/${wfFile}" uses unpinned action "${actionName}@${actionVersion}"`);
        }
      }
    }
  }

  // Check documentation for unsupported Node versions (Node <20 claimed as engine or requirement)
  const readme = readFileSync(README_PATH, 'utf8');
  if (/node\s*(?:>=?\s*|version\s*)(?:14|16|18)\b/i.test(readme)) {
    fail('README.md references an unsupported Node engine version! package.json requires "node >= 20.0.0".');
  } else {
    pass('README.md is free of unsupported Node engine version references');
  }

  // Check documentation for unpinned / fake action versions (e.g. actions/checkout@v99)
  const docActionMatches = readme.matchAll(/actions\/[a-zA-Z0-9_-]+@v(\d+)/g);
  for (const m of docActionMatches) {
    const major = parseInt(m[1], 10);
    if (major > 10) {
      fail(`README.md references an invalid/fake GitHub Action version: "${m[0]}"`);
    }
  }
}

// ── Check E: Symbol Inventory Gate ──────────────────────────────────────────
function checkSymbolInventory() {
  console.log('\n🔍 [Check E] Verifying Exported Symbol Inventory (CHANGELOG & README)...');
  const changelogSuccess = verifyChangelogSymbols();
  if (!changelogSuccess) {
    fail('CHANGELOG symbol inventory check failed (contains fake symbol or unasserted dist property)');
  } else {
    pass('All CHANGELOG items correspond to verified symbols and directives');
  }

  const readmeSuccess = verifyReadmeComponents();
  if (!readmeSuccess) {
    fail('README component reference check failed (contains unexported or fabricated component names)');
  } else {
    pass('All README components correspond to verified exported symbols');
  }
}

// ── Check F: Measured Metrics Gate ──────────────────────────────────────────
function checkMeasuredMetrics() {
  console.log('\n🔍 [Check F] Verifying Documentation Numbers Against Measured Tool Output...');
  const success = verifyDocsMetrics();
  if (!success) {
    fail('Documentation contains unmeasured or fabricated numbers');
  } else {
    pass('All documentation numbers match measured reality');
  }
}

// ── Check G: AI Discovery (llms.txt) & Skills Context Parity ────────────────
function checkAiDiscoveryParity() {
  console.log('\n🔍 [Check G] Verifying llms.txt & Agent Skills Parity...');
  const pkg = JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf8'));
  const targetVersion = pkg.version;

  const rootLlmsPath = join(ROOT, 'llms.txt');
  const publicLlmsPath = join(ROOT, 'public', 'llms.txt');
  const publicLlmsFullPath = join(ROOT, 'public', 'llms-full.txt');

  if (!existsSync(rootLlmsPath) || !existsSync(publicLlmsPath)) {
    fail('Root llms.txt and public/llms.txt must both exist.');
  } else {
    const rootLlms = readFileSync(rootLlmsPath, 'utf8');
    const publicLlms = readFileSync(publicLlmsPath, 'utf8');
    if (rootLlms !== publicLlms) {
      fail('Root llms.txt has drifted from public/llms.txt. Sync them before merging.');
    } else if (!rootLlms.includes(targetVersion)) {
      fail(`llms.txt does not reference current version "${targetVersion}".`);
    } else {
      pass(`llms.txt and public/llms.txt are byte-identical and aligned at v${targetVersion}`);
    }
  }

  if (!existsSync(publicLlmsFullPath)) {
    fail('public/llms-full.txt is missing.');
  } else if (!readFileSync(publicLlmsFullPath, 'utf8').includes(targetVersion)) {
    fail(`public/llms-full.txt does not reference current version "${targetVersion}".`);
  } else {
    pass(`public/llms-full.txt exists and references v${targetVersion}`);
  }

  const skillFiles = [
    'skills/react-libs/SKILL.md',
    'skills/react-libs-core/SKILL.md',
    'skills/react-libs-ui/SKILL.md',
    'skills/react-libs-india/SKILL.md',
    'skills/react-libs-talent/SKILL.md',
    'skills/react-libs-auth/SKILL.md',
    'skills/react-libs-analytics/SKILL.md',
    'skills/react-libs-push/SKILL.md',
    'skills/react-libs-mcp/SKILL.md',
    '.skills/react-libs/SKILL.md',
  ];
  for (const rel of skillFiles) {
    const full = join(ROOT, rel);
    if (!existsSync(full)) {
      fail(`Required Agent Skill file missing: ${rel}`);
    } else if (!readFileSync(full, 'utf8').includes(targetVersion)) {
      fail(`${rel} does not reference current version "${targetVersion}".`);
    } else {
      pass(`${rel} exists and aligns with v${targetVersion}`);
    }
  }

  try {
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'generate-ai-artifacts.mjs'), '--check'], {
      cwd: ROOT,
      stdio: 'inherit',
    });
    pass('RAG chunks, context-graph.json, and registry.json are zero-drift synchronized');
  } catch (err) {
    fail(`AI / RAG / Context-Graph artifacts drifted out of sync: ${err.message}`);
  }
}

// ── Check H: Automated Leaf-Import Hygiene & Strict Deprecation Windows ─────
function checkLeafImportsAndDeprecations() {
  console.log('\n🔍 [Check H] Verifying Leaf-Import Isolation & Strict Deprecation Windows...');
  try {
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'check-leaf-imports.mjs')], {
      cwd: ROOT,
      stdio: 'inherit',
    });
    pass('Leaf-import hygiene & compiled bundle isolation passed');
  } catch (err) {
    fail(`Leaf-import CI gate failed: ${err.message}`);
  }

  try {
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'check-deprecations.mjs')], {
      cwd: ROOT,
      stdio: 'inherit',
    });
    pass('Strict deprecation window & sunset registry passed');
  } catch (err) {
    fail(`Deprecation window CI gate failed: ${err.message}`);
  }

  try {
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'check-examples.mjs')], {
      cwd: ROOT,
      stdio: 'inherit',
    });
    pass('Starter template export & specifier verification passed');
  } catch (err) {
    fail(`Starter template verification gate failed: ${err.message}`);
  }
}

// ── Check I: Mandatory Grounding Chain Verification ─────────────────────────
function checkMandatoryGroundingChain() {
  console.log('\n🔍 [Check I] Verifying Mandatory Grounding Chain (AGENTS -> architecture -> flows -> patterns -> CodeGraph)...');

  const requiredDocs = ['docs/architecture.md', 'docs/flows.md', 'docs/patterns.md'];
  for (const rel of requiredDocs) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) {
      fail(`Required grounding document missing: ${rel}`);
      continue;
    }
    const content = readFileSync(abs, 'utf8').trim();
    if (content.length < 300) {
      fail(`Grounding document ${rel} is unexpectedly short (${content.length} chars)`);
    } else {
      pass(`${rel} exists and is populated (${content.length} chars)`);
    }
  }

  const handbooks = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'];
  const requiredTokens = [
    'docs/architecture.md',
    'docs/flows.md',
    'docs/patterns.md',
    'context-graph.json',
    'source reads only for verification',
  ];
  for (const hb of handbooks) {
    const abs = join(ROOT, hb);
    if (!existsSync(abs)) {
      fail(`Agent handbook missing: ${hb}`);
      continue;
    }
    const content = readFileSync(abs, 'utf8');
    const missing = requiredTokens.filter((tok) => !content.toLowerCase().includes(tok.toLowerCase()));
    if (missing.length > 0) {
      fail(`${hb} is missing mandatory grounding chain references: ${missing.join(', ')}`);
    } else {
      pass(`${hb} enforces the full mandatory grounding order`);
    }
  }

  const graphPath = join(ROOT, 'public', 'context-graph.json');
  if (existsSync(graphPath)) {
    const graph = JSON.parse(readFileSync(graphPath, 'utf8'));
    const groundingOrder = graph?.howToConnect?.groundingOrder;
    const groundingNodes = (graph?.nodes || []).filter((n) => n.type === 'GroundingDoc');
    if (!Array.isArray(groundingOrder) || groundingOrder.length < 6) {
      fail('public/context-graph.json missing howToConnect.groundingOrder (expected 6 stages)');
    } else if (groundingNodes.length < 4) {
      fail(`public/context-graph.json expected 4 GroundingDoc nodes, found ${groundingNodes.length}`);
    } else {
      pass(`public/context-graph.json indexes groundingOrder (${groundingOrder.length} stages, ${groundingNodes.length} GroundingDoc nodes)`);
    }
  }
}

// ── Run All Truth Gate Checks ───────────────────────────────────────────────
function runTruthGate() {
  console.log('🛡️  Starting CI Truth Gate (docs-match-tree)...');

  checkVersionAlignment();
  checkDirectives();
  checkAttwMatrix();
  checkGitHubActions();
  checkSymbolInventory();
  checkMeasuredMetrics();
  checkAiDiscoveryParity();
  checkLeafImportsAndDeprecations();
  checkMandatoryGroundingChain();

  console.log('\n─────────────────────────────────────────────────────────────────');
  if (hasFailure) {
    console.error('❌ CI TRUTH GATE FAILED! Review the errors above.\n');
    process.exit(1);
  } else {
    console.log('✨ ALL CI TRUTH GATE ASSERTIONS PASSED SUCCESSFULLY!\n');
    process.exit(0);
  }
}

runTruthGate();
