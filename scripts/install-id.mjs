// This machine's installation id as `X-Hadoku-Install`, sent beside the key on
// every request a script here makes to the edge (fetch-episode.mjs).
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
