#!/usr/bin/env node
/**
 * Twin voice clone, end to end against a deployed web host (default: the dev host).
 *
 * Makes a throwaway signed-in account, a Legacy agent, starts a spoken consent,
 * reads it aloud with macOS `say`, verifies it, uploads a voice sample, clones,
 * checks the voice status and preview, then deletes the agent (which erases the
 * Cartesia clone and the stored audio) and the account.
 *
 * It is a pipeline check, not a liveness check: a synthetic voice passing the
 * consent is itself a finding (the consent has no liveness or speaker match yet).
 *
 * Needs: macOS (`say`, `afconvert`), Application Default Credentials for the
 * Firebase project, and the project's public web API key in FIREBASE_WEB_API_KEY.
 *
 *   FIREBASE_WEB_API_KEY=... node scripts/e2e/twin-clone-e2e.mjs \
 *     [--base https://ferni-ui-dev-1031920444452.us-central1.run.app] [--keep]
 *
 * Prints step names, statuses and ids only: never tokens, keys or audio.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const DEV_HOST = 'https://ferni-ui-dev-1031920444452.us-central1.run.app';
const BASE = argValue('--base', DEV_HOST);
if (BASE !== DEV_HOST) {
  console.error(`Runs only against the dev host (${DEV_HOST}): it makes a real clone`);
  process.exit(2);
}
const PROJECT = argValue('--project', 'johnb-2025');
const KEEP = args.includes('--keep');
const API_KEY = process.env.FIREBASE_WEB_API_KEY;
if (process.platform !== 'darwin') {
  console.error('Needs macOS: the consent and sample are spoken with `say` and `afconvert`');
  process.exit(2);
}
if (!API_KEY) {
  console.error('FIREBASE_WEB_API_KEY is not set (the public web config apiKey)');
  process.exit(2);
}

const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const uid = `voice-eval-twinclone-${stamp}-${randomBytes(2).toString('hex')}`;
const email = `${uid}@example.com`;
const password = randomBytes(18).toString('base64url');
// A fictional name the consent statement can be built from
const displayName = 'Avery Testwell';
const work = mkdtempSync(join(tmpdir(), 'twin-clone-e2e-'));
const results = [];

function note(step, ok, detail = {}) {
  results.push({ step, ok, ...detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${step} ${JSON.stringify(detail)}`);
}

/** Speaks text into a 16 kHz mono WAV with macOS `say` and returns it base64. */
function spoken(text, name, voice = 'Samantha') {
  const aiff = join(work, `${name}.aiff`);
  const wav = join(work, `${name}.wav`);
  execFileSync('say', ['-v', voice, '-o', aiff, text]);
  execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', aiff, wav]);
  return readFileSync(wav).toString('base64');
}

let idToken = '';
async function api(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { authorization: `Bearer ${idToken}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const auth = getAuth();
let agentId = null;

try {
  await auth.createUser({ uid, email, password, displayName, emailVerified: true });
  note('account created', true, { uid });

  const signIn = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );
  const signed = await signIn.json();
  idToken = signed.idToken ?? '';
  note('signed in', Boolean(idToken), {
    status: signIn.status,
    error: signed.error?.message,
  });
  if (!idToken) throw new Error('sign-in failed');

  // The web app saves a profile (bogle_users/{uid}) before anything else; without one the
  // consent store reads the account as erased and refuses to write
  const profile = await api('PUT', '/api/account/profile', { name: displayName });
  note('profile saved', profile.status < 300, {
    status: profile.status,
    error: profile.json?.error,
  });
  if (profile.status >= 300) throw new Error('profile save failed');

  const created = await api('POST', '/api/custom-agents', {
    name: 'Grandpa Test',
    type: 'legacy',
    description: 'Fictional e2e agent',
  });
  agentId = created.json?.agent?.id ?? created.json?.id ?? null;
  note('legacy agent created', Boolean(agentId), { status: created.status, agentId });
  if (!agentId) throw new Error(`agent create: ${JSON.stringify(created.json)}`);

  const started = await api('POST', `/api/custom-agents/${agentId}/voice/consent`, {
    forWhom: 'self',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  const consentId = started.json?.consentId;
  note('consent started', started.status === 200 && Boolean(consentId), {
    status: started.status,
    error: started.json?.error,
    statementWords: started.json?.text?.split(/\s+/).length,
  });
  if (!consentId || typeof started.json?.text !== 'string') throw new Error('consent start failed');

  const verified = await api(
    'POST',
    `/api/custom-agents/${agentId}/voice/consent/${consentId}/verify`,
    { audio: spoken(started.json.text, 'consent'), mimeType: 'audio/wav' }
  );
  note('consent verified (synthetic voice)', verified.status === 200, {
    status: verified.status,
    error: verified.json?.error,
    verified: verified.json?.verified,
  });
  if (verified.status !== 200) throw new Error('consent verify failed');

  const sampleText = [
    'I grew up in a small town by the river, where every summer smelled like cut grass.',
    'My father fixed radios in the garage, and I would sit on an upturned bucket and hand him tools.',
    'When I was seventeen I took the bus to the city with forty dollars and a phone number.',
    'People ask me what I learned, and I always say the same thing: show up, be kind, and finish the job.',
    'Now I mostly garden, read the paper twice, and call my grandkids on Sundays.',
  ].join(' ');
  const uploaded = await api('POST', `/api/custom-agents/${agentId}/voice/upload`, {
    audio: spoken(sampleText, 'sample'),
    mimeType: 'audio/wav',
    filename: 'sample.wav',
    consentId,
  });
  const uploadId = uploaded.json?.uploadId;
  note('sample uploaded', uploaded.status === 200 && Boolean(uploadId), {
    status: uploaded.status,
    error: uploaded.json?.error,
    quality: uploaded.json?.quality,
    totalDuration: uploaded.json?.totalDuration,
  });
  if (!uploadId) throw new Error('upload failed');

  const cloned = await api('POST', `/api/custom-agents/${agentId}/voice/clone`, {
    uploadId,
    consentId,
    userName: displayName,
  });
  // A simulated clone means the host has no Cartesia key: the run proved nothing about cloning
  // Off production a Cartesia error answers 200 with a voice_fallback_ placeholder, and a
  // missing key with voice_sim_: neither is a clone
  const voiceId = String(cloned.json?.voice?.voiceId ?? cloned.json?.voiceId ?? '');
  const realClone =
    cloned.status === 200 &&
    cloned.json?.isSimulated === false &&
    voiceId !== '' &&
    !/^voice_(fallback|sim)_/.test(voiceId);
  note('voice cloned', realClone, {
    status: cloned.status,
    error: cloned.json?.error,
    isSimulated: cloned.json?.isSimulated,
    // Printed so a clone left behind by a failed erase can be removed at Cartesia by hand
    voiceId,
  });
  if (!realClone) throw new Error('clone failed or simulated');

  const status = await api('GET', `/api/custom-agents/${agentId}/voice/status`);
  note('voice status', status.status === 200, { status: status.status, body: status.json });

  const preview = await api('POST', `/api/custom-agents/${agentId}/voice/preview`, {
    text: 'Hello, it is good to hear from you.',
  });
  const audioUrl = String(preview.json?.audioUrl ?? '');
  // preview:// is the fallback when Cartesia didn't speak
  note(
    'voice preview',
    preview.status === 200 && audioUrl !== '' && !audioUrl.startsWith('preview://'),
    {
      status: preview.status,
      error: preview.json?.error,
    }
  );

  const reuse = await api('POST', `/api/custom-agents/${agentId}/voice/clone`, {
    uploadId,
    consentId,
    userName: displayName,
  });
  note(
    'spent consent refused on a second clone',
    reuse.status === 403 && reuse.json?.error === 'consent_used',
    {
      status: reuse.status,
      error: reuse.json?.error,
    }
  );
} catch (error) {
  note('run stopped', false, { error: String(error).slice(0, 300) });
} finally {
  if (!KEEP) {
    if (agentId && idToken) {
      const del = await api('DELETE', `/api/custom-agents/${agentId}`);
      note('agent deleted (clone + audio erased)', del.status < 300, { status: del.status });
    }
    if (idToken) {
      // Erases bogle_users/{uid} and its voice_consents (statement, transcript), then the sign-in
      const erased = await api('DELETE', '/api/account', { confirmation: 'DELETE_MY_ACCOUNT' });
      const failures = erased.json?.details?.failures ?? [];
      note('account records erased', erased.status < 300 && failures.length === 0, {
        status: erased.status,
        error: erased.json?.error,
        failures,
      });
    }
    try {
      await auth.deleteUser(uid);
      note('account deleted', true);
    } catch (error) {
      const gone = error?.code === 'auth/user-not-found';
      note('account deleted', gone, gone ? undefined : { error: String(error).slice(0, 200) });
    }
  }
  rmSync(work, { recursive: true, force: true });
  const failed = results.filter((r) => !r.ok).length;
  console.log(
    `\n${results.length - failed}/${results.length} steps passed; agent ${agentId ?? '-'}`
  );
  process.exitCode = failed ? 1 : 0;
}
