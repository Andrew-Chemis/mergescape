#!/usr/bin/env node
/**
 * Registers the GitHub App with GitHub's manifest flow and stores its secrets in SSM Parameter Store.
 *
 *   node tools/github-app/create.mjs            # opens a page on http://localhost:8787, press the button there
 *
 * Nobody copies a secret by hand: GitHub returns the private key, the client secret and the webhook secret to
 * this process once, and they go straight to SSM as SecureStrings. None of them is printed or passed as a
 * command argument. The AWS CLI cannot read JSON from a pipe, so each one is handed over in a file only this
 * user can read, in memory (/dev/shm) where the system has it, and removed right after the call. The app's permissions and events come from docs/github-app-manifest.json.
 *
 * Needs: Node 22, the AWS CLI signed in with access to the stack's account, and `gh` for the APP_SLUG variable.
 * Environment (all optional): AWS_PROFILE, AWS_REGION (us-east-1), SSM_PREFIX (/mergescape),
 * STACK_NAME (mergescape), GITHUB_ORG (Andrew-Chemis), GITHUB_REPOSITORY (Andrew-Chemis/mergescape),
 * SITE_URL (https://mergescape.dev), APP_NAME (the manifest's name), PORT (8787),
 * GITHUB_API (https://api.github.com, tests only).
 */
import { spawnSync } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const env = process.env;
const REGION = env.AWS_REGION ?? 'us-east-1';
const PREFIX = env.SSM_PREFIX ?? '/mergescape';
const STACK = env.STACK_NAME ?? 'mergescape';
const ORG = env.GITHUB_ORG ?? 'Andrew-Chemis';
const REPO = env.GITHUB_REPOSITORY ?? 'Andrew-Chemis/mergescape';
const SITE = env.SITE_URL ?? 'https://mergescape.dev';
const PORT = Number(env.PORT ?? 8787);
const API = env.GITHUB_API ?? 'https://api.github.com';
const SELF = `http://localhost:${PORT}`;

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    // stderr of `aws` and `gh` names the problem, not the values.
    throw new Error(
      `${command} ${args.slice(0, 2).join(' ')} failed: ${result.stderr ?? result.error}`,
    );
  }
  return result.stdout.trim();
}

const aws = (args) => run('aws', [...args, '--region', REGION, '--output', 'json']);

function putSecret(name, value, overwrite) {
  const directory = mkdtempSync(
    join(existsSync('/dev/shm') ? '/dev/shm' : tmpdir(), 'mergescape-'),
  );
  const file = join(directory, 'parameter.json');
  const input = {
    Name: `${PREFIX}/${name}`,
    Type: 'SecureString',
    Value: value,
    Overwrite: overwrite,
  };
  try {
    writeFileSync(file, JSON.stringify(input), { mode: 0o600 });
    aws(['ssm', 'put-parameter', '--cli-input-json', `file://${file}`]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function existingSecrets() {
  const filter = `Key=Name,Option=BeginsWith,Values=${PREFIX}/`;
  const found = JSON.parse(aws(['ssm', 'describe-parameters', '--parameter-filters', filter]));
  return new Set(found.Parameters.map((parameter) => parameter.Name.slice(PREFIX.length + 1)));
}

const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

function page(title, body) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title>
<style>body{font:17px/1.5 system-ui;max-width:38rem;margin:12vh auto;padding:0 1rem;background:#17120f;color:#efe6d3}
button{font:inherit;font-weight:600;padding:.7rem 1.2rem;border:0;border-radius:6px;background:#e0a83a;color:#17120f;cursor:pointer}
a{color:#e0a83a}</style><h1>${title}</h1>${body}</html>`;
}

// With a handler, Ctrl+C during an AWS call lets putSecret remove its file before the process ends.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(130));

const secrets = existingSecrets();
const replacing = secrets.has('github-oauth-client-id');
if (replacing && !process.argv.includes('--replace')) {
  console.error(
    `${PREFIX}/github-oauth-client-id already exists, so an App is already connected.\n` +
      'Run again with --replace to register a new App and overwrite its secrets.',
  );
  process.exit(1);
}

// The App's secrets can be fetched once, so prove that SSM accepts a write before GitHub creates anything.
putSecret('setup-check', 'ok', true);
aws(['ssm', 'delete-parameter', '--name', `${PREFIX}/setup-check`]);

const outputs = JSON.parse(aws(['cloudformation', 'describe-stacks', '--stack-name', STACK]))
  .Stacks[0].Outputs;
const output = (key) => {
  const value = outputs.find((entry) => entry.OutputKey === key)?.OutputValue;
  if (!value) throw new Error(`Stack ${STACK} has no output ${key}`);
  return value;
};

const base = JSON.parse(
  readFileSync(new URL('../../docs/github-app-manifest.json', import.meta.url), 'utf8'),
);
const manifest = {
  ...base,
  name: env.APP_NAME ?? base.name,
  url: SITE,
  hook_attributes: { url: output('IngestUrl'), active: true },
  callback_urls: [`${output('ApiUrl')}auth/callback`],
  redirect_url: `${SELF}/created`,
  // GitHub returns the player here after they install the App.
  setup_url: SITE,
};
const state = randomBytes(24).toString('hex');
const matchesState = (value) =>
  typeof value === 'string' &&
  value.length === state.length &&
  timingSafeEqual(Buffer.from(value), Buffer.from(state));

/** The App GitHub returned. Its code works once, so this is kept until every secret is stored. */
let created = null;
let busy = false;

async function finish(code) {
  if (!created) {
    const response = await fetch(`${API}/app-manifests/${encodeURIComponent(code)}/conversions`, {
      method: 'POST',
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'mergescape-setup' },
    });
    if (!response.ok) throw new Error(`GitHub refused the code (HTTP ${response.status})`);
    created = await response.json();
  }
  putSecret('github-app-private-key', created.pem, true);
  putSecret('github-webhook-secret', created.webhook_secret, true);
  putSecret('github-oauth-client-secret', created.client_secret, true);
  if (!secrets.has('jwt-key')) {
    putSecret('jwt-key', randomBytes(48).toString('base64'), false);
    secrets.add('jwt-key');
  }
  // Last, because its presence is what marks the setup as complete.
  putSecret('github-oauth-client-id', created.client_id, true);
  return created;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', SELF);
  const send = (status, html) => {
    response.writeHead(status, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    });
    response.end(html);
  };
  if (url.pathname === '/') {
    const action = `https://github.com/organizations/${encodeURIComponent(ORG)}/settings/apps/new?state=${state}`;
    return send(
      200,
      page(
        'Create the Mergescape GitHub App',
        `<p>GitHub will show the App's name and ask you to confirm. It is read-only: pull requests and metadata.</p>
<form method="post" action="${escapeHtml(action)}"><input type="hidden" name="manifest" value="${escapeHtml(JSON.stringify(manifest))}">
<button>Continue to GitHub</button></form>`,
      ),
    );
  }
  if (url.pathname !== '/created') return send(404, page('Not found', ''));
  if (!matchesState(url.searchParams.get('state')) || !url.searchParams.get('code')) {
    return send(
      400,
      page('That link is not from this setup', '<p>Start again from the first page.</p>'),
    );
  }
  if (busy) return send(409, page('Still saving', '<p>Reload in a moment.</p>'));
  busy = true;
  try {
    const app = await finish(url.searchParams.get('code'));
    console.log(`Created ${app.html_url} and stored its five secrets under ${PREFIX}.`);
    try {
      run('gh', ['variable', 'set', 'APP_SLUG', '-R', REPO, '--body', app.slug]);
    } catch (error) {
      console.error(
        `Set the repository variable APP_SLUG to "${app.slug}" by hand. ${error.message}`,
      );
    }
    const wait = replacing
      ? 'The live functions keep the old secrets for up to 15 minutes. Wait that long before you go on.'
      : '';
    if (wait) console.log(wait);
    const install = `https://github.com/apps/${encodeURIComponent(app.slug)}/installations/new`;
    console.log(`Now choose the repositories that count: ${install}`);
    send(
      200,
      page(
        'The App is connected',
        `<p>${wait}</p><p><a href="${install}">Choose the repositories that count</a>, then sign in at <a href="${SITE}">${SITE}</a>.</p>`,
      ),
    );
    server.close();
    server.closeAllConnections?.();
    setTimeout(() => process.exit(0), 500);
  } catch (error) {
    console.error(error.message);
    if (created) {
      console.error(
        `${created.html_url} exists, but its secrets are not all stored. Keep this running, fix the problem and ` +
          'reload the page to try again. If you stop now, delete that App on GitHub before you start over.',
      );
    }
    send(
      500,
      page(
        'The setup did not finish',
        '<p>The terminal shows why. Leave it running, then reload this page to try again.</p>',
      ),
    );
  } finally {
    busy = false;
  }
});
server.listen(PORT, '127.0.0.1', () =>
  console.log(`Open ${SELF} in your browser. Ctrl+C cancels.`),
);
