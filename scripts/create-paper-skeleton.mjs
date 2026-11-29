// Explicit, end-to-end authoring exercise against the real stdio MCP server.
// Creates a new draft; does not edit or delete any existing user document.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = resolve(process.env.MARGIN_DATA_DIR || join(root, '.margin'));
const client = new Client({ name: 'margin-authoring-smoke-test', version: '0.1.0' });
const p = text => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const h = text => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] });
const eq = latex => ({ type: 'equation', attrs: { latex } });
const sections = [
  h('Abstract'),
  p('[TODO: Summarize the research question, method, principal measured result, uncertainty, and contribution in 150–250 words. Complete this after analysis.]'),
  p('Keywords: granular media; directional drag; locomotion; discrete element method; uncertainty'),
  h('1. Introduction'),
  p('[TODO: Introduce the problem of motion through granular material. State the knowledge gap and explain why direction-dependent resistance matters. Support background statements with verified references.]'),
  p('Research question: How do movement direction, burial depth, and speed affect drag on a test body in a granular bed?'),
  p('[TODO: State testable hypotheses and identify the independent, dependent, and controlled variables. Avoid claiming an effect before analyzing the data.]'),
  h('2. Related work'),
  p('[TODO: Compare relevant experimental and simulation studies. Distinguish what each source establishes from your interpretation; add verified citations and identify the remaining gap.]'),
  h('3. Methodology'),
  p('[TODO: Describe test-body geometry and dimensions, grain properties, bed preparation, domain size, boundary conditions, and hardware or simulation software/version. Document calibration and validation.]'),
  p('[TODO: Define movement orientations, burial depths, speeds, trial counts, randomization, steady-state measurement windows, and exclusion criteria. Record units and link each run to local evidence.]'),
  p('Define the directional drag ratio at matched conditions. Report how each force component is measured; the denominator must be nonzero.'),
  eq(String.raw`R(z,v) = \frac{F_{\perp}(z,v)}{F_{\parallel}(z,v)}`),
  p('For n repeated measurements at the same condition, define the sample mean and sample standard deviation (n > 1 for the standard deviation).'),
  eq(String.raw`\bar{F} = \frac{1}{n}\sum_{i=1}^{n} F_i, \qquad s_F = \sqrt{\frac{1}{n-1}\sum_{i=1}^{n}(F_i-\bar{F})^2}`),
  p('If repeated measurements are independent and identically distributed, the estimated standard error of the mean is:'),
  eq(String.raw`\operatorname{SE}(\bar{F}) = \frac{s_F}{\sqrt{n}}`),
  p('[TODO: Specify how uncertainty, temporal correlation, and paired measurements are handled. The standard error formula above is not sufficient for correlated samples.]'),
  h('4. Results'),
  p('Results are placeholders until actual measurements and analysis are linked.'),
  p('[TODO: Table 1 — conditions, units, number of independent trials, mean drag, dispersion, and uncertainty. Do not substitute the bundled illustrative data for experimental results.]'),
  p('[TODO: Figure 1 — apparatus or simulation geometry; upload a local image and write a descriptive caption.]'),
  p('[TODO: Figure 2 — drag versus depth/speed by orientation; insert a CSV plot of measured results and describe uncertainty separately.]'),
  p('[TODO: Figure 3 — anisotropy ratio at matched conditions; specify the uncertainty calculation and any statistical analysis.]'),
  h('5. Discussion'),
  p('[TODO: Interpret only supported trends, compare with verified prior work, consider alternative explanations, and separate observations from mechanism hypotheses.]'),
  h('6. Limitations and reproducibility'),
  p('[TODO: Discuss finite-domain effects, boundary interactions, model assumptions, measurement precision, sample size, and generalizability. Provide steps and parameters needed to reproduce each result.]'),
  h('7. Conclusion'),
  p('[TODO: Answer the research question with the evidence collected. State the main limitation and a concrete next experiment without introducing new results.]'),
  h('Data and code availability'),
  p('[TODO: Add locations for raw data, analysis scripts, simulation configurations, and exact version/commit identifiers. Keep sensitive or unpublished files local until you choose to share them.]'),
  h('Acknowledgments'),
  p('[TODO: Add contributors, facilities, and funding if applicable.]'),
  h('References'),
  p('[TODO: Add verified references with title, authors, year, venue, and DOI or stable source identifier. No references have been invented for this skeleton.]'),
  h('Appendix A. Supplementary methods'),
  p('[TODO: Add detailed parameter tables, validation checks, derivations, and supplementary figures.]'),
];
const title = 'Directional drag in granular media — paper skeleton';
async function call(name, args) {
  const result = await client.callTool({ name, arguments: args });
  const value = JSON.parse(result.content[0].text);
  if (result.isError) throw new Error(`${name}: ${value.error}`);
  return value;
}
try {
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [join(root, 'server/mcp.mjs')],
    env: { ...process.env, MARGIN_DATA_DIR: dataDir },
    stderr: 'pipe',
  }));
  const tools = (await client.listTools()).tools.map(t => t.name);
  const before = await call('list_documents', {});
  const created = await call('create_document', {
    title, kind: 'paper', content: { type: 'doc', content: [p('PAPER SKELETON · NO RESULTS CLAIMED'), h('Abstract'), p('[TODO: Draft the abstract.]')] },
  });
  const read = await call('read_document', { id: created.id });
  assert.equal(read.revision, 1);
  const edited = await call('update_document', {
    id: read.id, revision: read.revision, title: read.title, kind: read.kind,
    content: { type: 'doc', content: [p('PAPER SKELETON · NO RESULTS CLAIMED'), ...sections] },
  });
  assert.equal(edited.revision, 2);
  const stale = await client.callTool({ name: 'update_document', arguments: {
    id: created.id, revision: 1, title, kind: 'paper', content: created.content,
  } });
  assert.equal(stale.isError, true, 'Stale edits must be rejected');
  const evidence = await call('search_evidence', { query: 'drag repeated trials measurement', limit: 4 });
  const comment = await call('add_comment', {
    documentId: edited.id, revision: edited.revision,
    quote: 'Results are placeholders until actual measurements and analysis are linked.',
    body: 'MCP review: this is a writing scaffold, not a result. Import actual run logs, measurements, and analysis before completing this section. Bundled demo evidence must not be treated as research findings.',
    author: 'MCP authoring test', verdict: 'needs-evidence', citations: [],
  });
  const final = await call('read_document', { id: edited.id });
  assert.deepEqual(final.content, edited.content, 'Comment must not change the manuscript');
  const comments = await call('list_comments', { documentId: final.id });
  assert.ok(comments.some(c => c.id === comment.id));
  const after = await call('list_documents', {});
  assert.equal(after.length, before.length + 1);
  for (const original of before) assert.equal(after.find(d => d.id === original.id)?.revision, original.revision);

  // A portable LaTeX source matching the newly created draft, kept with local data.
  const escape = text => text.replace(/[\\&%$#_{}~^]/g, c => ({'\\':'\\textbackslash{}','~':'\\textasciitilde{}','^':'\\textasciicircum{}'}[c] || `\\${c}`)).replaceAll('—','---').replaceAll('–','--');
  const tex = String.raw`\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage{amsmath,amssymb,graphicx,booktabs}
\usepackage[hidelinks]{hyperref}
\title{Directional Drag in Granular Media}
\author{[Author name] \\ [Affiliation]}
\date{\today}
\begin{document}
\maketitle
` + sections.map(block => {
    if (block.type === 'heading') return `\n\\section*{${escape(block.content[0].text)}}\n`;
    if (block.type === 'equation') return `\n\\begin{equation}\n${block.attrs.latex}\n\\end{equation}\n`;
    return escape(block.content[0].text) + '\n\n';
  }).join('') + '\n\\end{document}\n';
  const out = join(dataDir, 'exports'); await mkdir(out, { recursive: true });
  const texPath = join(out, `${final.id}.tex`); await writeFile(texPath, tex);
  const report = { documentId: final.id, title, revision: final.revision, tools, checks: ['MCP handshake', 'create draft', 'read draft', 'edit draft', 'reject stale edit', 'search local evidence', 'add anchored comment', 'verify comments do not modify text', 'preserve existing documents'], equations: final.content.content.filter(n => n.type === 'equation').length, evidenceCandidates: evidence.length, commentId: comment.id, texPath };
  await writeFile(join(dataDir,'mcp-authoring-report.json'), JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
} finally { await client.close(); }
