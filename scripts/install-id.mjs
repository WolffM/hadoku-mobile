// This machine's installation id as `X-Hadoku-Install`, sent beside the key on
// every request a script here makes to the edge (fetch-episode.mjs), and on the
// sign-in a script or test types into the app's WebView (signInSendsInstall).
//
// A key used from a network the edge has not seen for its identity pages the
// auth channel unless the request carries an installation id it knows, and
// hokon's NordVPN exit changes. dev-vault creates the id at
// $XDG_CONFIG_HOME/hadoku/install-id (default ~/.config/hadoku/install-id);
// this only reads it, once per process. No file sends nothing.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const INSTALL_ID = /^[0-9a-f]{32}$/;
let cached;

export function installHeaders() {
  if (cached) return cached;
  cached = {};
  const file = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'hadoku', 'install-id');
  let id;
  try {
    id = readFileSync(file, 'utf8').trim();
  } catch (err) {
    // No file is the normal case off a dev machine; one that cannot be read is worth saying once.
    if (err.code !== 'ENOENT') console.error(`install-id: cannot read ${file}: ${err.code}`);
    return cached;
  }
  if (INSTALL_ID.test(id)) cached = { 'X-Hadoku-Install': id };
  return cached;
}

/** Tests only: forget the id read so far. */
export function resetInstallHeaders() {
  cached = undefined;
}

/** The id as curl --config `header = "…"` lines (none without one). */
export function curlInstallHeaders() {
  return Object.entries(installHeaders()).map(([name, value]) => `header = "${name}: ${value}"`);
}

/** Where the site's /auth form posts the typed key, as `X-User-Key`. */
const SIGN_IN_URL = 'https://hadoku.me/session/create';

/**
 * Makes the sign-in the page is about to submit carry this machine's id.
 *
 * The site's /auth form sends the key to /session/create as `X-User-Key`, so
 * the edge judges that request like any keyed call: with no id, by its network,
 * and hokon's VPN exit moves across networks, so each new one paged the auth
 * channel (issue #8). A WebView cannot be told to add a header, so Playwright
 * adds it to that one request, and to nothing else (not to other origins).
 *
 * Throws with no id rather than sign in and page. Returns a check to call once
 * signed in: it throws unless the sign-in went through here, so a form that
 * posts somewhere else one day fails the run instead of paging again.
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<() => void>}
 */
export async function signInSendsInstall(page) {
  const headers = installHeaders();
  if (!headers['X-Hadoku-Install']) {
    throw new Error(
      'no installation id: the sign-in would page the auth channel as a key on a new network. ' +
        'Run under dev-vault, which creates ~/.config/hadoku/install-id.',
    );
  }
  let sent = 0;
  await page.route(SIGN_IN_URL, (route) => {
    sent++;
    return route.continue({ headers: { ...route.request().headers(), ...headers } });
  });
  return () => {
    if (!sent) throw new Error(`the sign-in never reached ${SIGN_IN_URL}, so it went without the installation id`);
  };
}
