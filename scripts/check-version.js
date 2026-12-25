// Gate: app.config.js version/versionCode must equal the git commit count.
// Run before builds/CI:  npm run version:check   (exits 1 on mismatch)
const { execSync } = require("child_process");
const cfg = require("../app.config.js");

function gitCount() {
  try {
    return parseInt(execSync("git rev-list --count HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(), 10);
  } catch (e) {
    return 0;
  }
}

const count = gitCount();
const code = cfg.android && cfg.android.versionCode;
const name = cfg.version;

if (!count) {
  console.error("version:check — git commit count unavailable (not a git repo or no commits)");
  process.exit(1);
}
if (code !== count) {
  console.error(`version:check — android.versionCode ${code} != git commit count ${count}`);
  process.exit(1);
}
if (name !== `2.2.${count}`) {
  console.error(`version:check — version "${name}" != 2.2.${count}`);
  process.exit(1);
}
console.log(`version:check OK — ${name} (versionCode ${code}) = ${count} commits`);
