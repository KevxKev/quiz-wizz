// Starts (or resets) the local Supabase database, creates the login for the song list
// and points .env.local at it. Only ever talks to this computer.
//   npm run db:start   start, keeping existing local data
//   npm run db:reset   start over with fresh sample data
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

const ENV_FILE = ".env.local";
const BACKUP_FILE = ".env.live-backup.local";
const HOST_USERNAME = "devhost";
const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

const run = (args, options = {}) => execSync(`npx supabase ${args}`, { stdio: "inherit", ...options });

function readEnvFile() {
  if (!existsSync(ENV_FILE)) return {};
  const lines = readFileSync(ENV_FILE, "utf8").split(/\r?\n/);
  return Object.fromEntries(
    lines
      .filter((line) => /^\w+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).replace(/^"|"$/g, "")]),
  );
}

const isLocal = (url) => URL.canParse(url ?? "") && LOCAL_HOSTS.includes(new URL(url).hostname);

run("start");
if (process.argv[2] === "reset") run("db reset --local");
else run("migration up --local");

const status = JSON.parse(run("status --output json", { stdio: ["ignore", "pipe", "ignore"], encoding: "utf8" }));
const apiUrl = status.API_URL;
const publicKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
const secretKey = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
if (!isLocal(apiUrl) || !publicKey || !secretKey) {
  throw new Error("Could not read the local Supabase address and keys. Nothing was changed.");
}

async function api(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: { apikey: secretKey, "Content-Type": "application/json", ...options.headers },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path} failed (${response.status}): ${text}`);
  return text ? JSON.parse(text) : null;
}

const env = readEnvFile();
const password = env.DEV_HOST_PASSWORD || randomBytes(9).toString("base64url");
const email = `${HOST_USERNAME}@olympus-night.invalid`; // same rule as components/AdminGate.tsx

const { users } = await api("/auth/v1/admin/users?per_page=1000");
const existing = users.find((user) => user.email === email);
const host = existing
  ? await api(`/auth/v1/admin/users/${existing.id}`, { method: "PUT", body: JSON.stringify({ password }) })
  : await api("/auth/v1/admin/users", {
      method: "POST",
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
await api("/rest/v1/app_admins?on_conflict=user_id", {
  method: "POST",
  headers: { Prefer: "resolution=ignore-duplicates" },
  body: JSON.stringify({ user_id: host.id }),
});

if (env.NEXT_PUBLIC_SUPABASE_URL && !isLocal(env.NEXT_PUBLIC_SUPABASE_URL) && !existsSync(BACKUP_FILE)) {
  copyFileSync(ENV_FILE, BACKUP_FILE);
  console.log(`Your previous settings were kept in ${BACKUP_FILE} (the app does not read that file).`);
}
writeFileSync(
  ENV_FILE,
  [
    "# Written by scripts/dev-db.mjs: local development database only.",
    "NEXT_PUBLIC_SITE_URL=http://localhost:4100",
    `NEXT_PUBLIC_SUPABASE_URL=${apiUrl}`,
    `NEXT_PUBLIC_SUPABASE_ANON_KEY=${publicKey}`,
    "# Login for the song list, http://localhost:4100/entries (playing needs none)",
    `DEV_HOST_USERNAME=${HOST_USERNAME}`,
    `DEV_HOST_PASSWORD=${password}`,
    "",
  ].join("\n"),
);

console.log(`\nLocal database ready. Song list login: ${HOST_USERNAME} (password in ${ENV_FILE}).`);
console.log("Next: npm run dev, then open http://localhost:4100");
