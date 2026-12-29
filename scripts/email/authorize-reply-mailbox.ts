/**
 * One-time sign-in for the mailbox that replies to Ferni's emails land in.
 *
 *   npx tsx scripts/email/authorize-reply-mailbox.ts \
 *     --client ~/Downloads/client_secret_XXXX.json --mailbox replies@ferni.ai
 *
 * Prints a Google address to open. After the mailbox signs in and allows
 * read-only access, the grant goes straight to Secret Manager as
 * EMAIL_REPLY_MAILBOX_CREDENTIALS; it is never printed or written to disk. A
 * sign-in as any other account is refused, so nobody's own mail is ever stored.
 *
 * The client must be a "Desktop app" OAuth client in a ferni.ai project whose
 * consent screen is Internal: docs/runbooks/email-via-workspace.md.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';

const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const PROFILE = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';
const SECRET = 'EMAIL_REPLY_MAILBOX_CREDENTIALS';
const WAIT_MS = 10 * 60_000;

export interface OAuthClientFile {
  clientId: string;
  clientSecret: string;
}

/** The id and secret in the JSON Google downloads for a Desktop app client. */
export function readClientFile(json: string): OAuthClientFile {
  const { installed } = JSON.parse(json) as { installed?: Record<string, unknown> };
  const { client_id: clientId, client_secret: clientSecret } = installed ?? {};
  if (typeof clientId !== 'string' || typeof clientSecret !== 'string') {
    throw new Error('That file is not a "Desktop app" OAuth client');
  }
  return { clientId, clientSecret };
}

/** The code in Google's redirect, or undefined for any other request to the page. */
export function codeFrom(url: string, state: string): string | undefined {
  const { pathname, searchParams } = new URL(url, 'http://127.0.0.1');
  if (pathname !== '/' || searchParams.get('state') !== state) return undefined;
  const refused = searchParams.get('error');
  if (refused) throw new Error(`Google said no: ${refused}`);
  return searchParams.get('code') ?? undefined;
}

/** The secret's text, only for a lasting grant from the reply mailbox itself. */
export function credentialsFor(
  client: OAuthClientFile,
  refreshToken: string | null | undefined,
  signedInAs: string,
  mailbox: string
): string {
  if (signedInAs.toLowerCase() !== mailbox.toLowerCase()) {
    throw new Error(`Signed in as another account, not ${mailbox}. Nothing was saved.`);
  }
  if (!refreshToken) throw new Error('Google sent no lasting sign-in. Nothing was saved.');
  return JSON.stringify({
    client_id: client.clientId,
    client_secret: client.clientSecret,
    refresh_token: refreshToken,
  });
}

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

async function signIn(file: OAuthClientFile, mailbox: string): Promise<string> {
  const state = randomBytes(24).toString('hex');
  const server = createServer();
  await new Promise<void>((ready) => {
    server.listen(0, '127.0.0.1', ready);
  });
  const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const client = new OAuth2Client({ ...file, redirectUri });
  const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
  say(`Open this address and sign in as ${mailbox}:\n`);
  say(
    client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: SCOPE,
      state,
      login_hint: mailbox,
      code_challenge_method: CodeChallengeMethod.S256,
      code_challenge: codeChallenge,
    })
  );
  try {
    const code = await new Promise<string>((resolve, reject) => {
      const late = setTimeout(() => {
        reject(new Error('No sign-in within ten minutes'));
      }, WAIT_MS);
      server.on('request', (req, res) => {
        try {
          const found = codeFrom(req.url ?? '/', state);
          res.end(found ? 'Done. You can close this tab.' : 'Waiting for the sign-in.');
          if (!found) return;
          clearTimeout(late);
          resolve(found);
        } catch (error) {
          res.end('The sign-in was refused. See the terminal.');
          clearTimeout(late);
          reject(error instanceof Error ? error : new Error('sign-in refused'));
        }
      });
    });
    const { tokens } = await client.getToken({ code, codeVerifier });
    client.setCredentials(tokens);
    const { data } = await client.request<{ emailAddress: string }>({ url: PROFILE });
    return credentialsFor(file, tokens.refresh_token, data.emailAddress, mailbox);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

/** Adds a version, creating the secret the first time. The value goes in on stdin. */
function save(value: string, project: string): void {
  const at = `--project=${project}`;
  const known = spawnSync('gcloud', ['secrets', 'describe', SECRET, at], { stdio: 'ignore' });
  if (known.status !== 0) {
    execFileSync('gcloud', ['secrets', 'create', SECRET, at, '--replication-policy=automatic']);
  }
  execFileSync('gcloud', ['secrets', 'versions', 'add', SECRET, at, '--data-file=-'], {
    input: value,
    stdio: ['pipe', 'ignore', 'inherit'],
  });
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      client: { type: 'string' },
      mailbox: { type: 'string' },
      project: { type: 'string', default: 'johnb-2025' },
    },
  });
  if (!values.client || !values.mailbox) {
    throw new Error('Usage: --client <client json> --mailbox <address>');
  }
  const file = readClientFile(readFileSync(values.client, 'utf8'));
  save(await signIn(file, values.mailbox), values.project);
  say(`\nSaved to Secret Manager as ${SECRET}. Delete ${values.client} now.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'sign-in failed'}\n`);
    process.exitCode = 1;
  });
}
