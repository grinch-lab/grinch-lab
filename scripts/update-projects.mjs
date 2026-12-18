#!/usr/bin/env node
// Regenerates the "Ещё проекты на GitHub" block in the profile README from public repositories.
// Repositories already mentioned manually in the README are skipped; new public repositories
// automatically appear with their GitHub description and topics.

import fs from "node:fs";

const token = process.env.GITHUB_TOKEN || "";
const owner = process.env.GITHUB_REPOSITORY_OWNER || "grinch-lab";
const profileRepo = (process.env.GITHUB_REPOSITORY || `${owner}/${owner}`).split("/")[1] || owner;

const README_PATH = "README.md";
const START = "<!-- PROJECTS:START -->";
const END = "<!-- PROJECTS:END -->";

const headers = {
  Accept: "application/vnd.github+json",
  "User-Agent": `${owner}-profile-readme-updater`,
  "X-GitHub-Api-Version": "2022-11-28",
};
if (token) headers.Authorization = `Bearer ${token}`;

async function fetchAllRepos() {
  const all = [];
  for (let page = 1; page <= 10; page += 1) {
    const url = `https://api.github.com/users/${encodeURIComponent(owner)}/repos?per_page=100&page=${page}&type=owner&sort=pushed`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`GitHub API ${res.status}: ${body.slice(0, 300)}`);
    }
    const batch = await res.json();
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

const readme = fs.readFileSync(README_PATH, "utf8");
const blockRegex = new RegExp(`${START}[\\s\\S]*?${END}`, "m");
const manualPart = blockRegex.test(readme) ? readme.replace(blockRegex, "") : readme;

const repos = await fetchAllRepos();
const lowerManual = manualPart.toLowerCase();
const unlisted = repos
  .filter((repo) => repo && !repo.fork && !repo.archived && !repo.private)
  .filter((repo) => repo.name.toLowerCase() !== owner.toLowerCase() && repo.name !== profileRepo)
  .filter((repo) => !lowerManual.includes(repo.name.toLowerCase()))
  .sort((a, b) => String(b.pushed_at || "").localeCompare(String(a.pushed_at || "")));

const lines = unlisted.map((repo) => {
  const description = (repo.description || "Описание пока не добавлено.").trim().replace(/\s+/g, " ");
  const tags = [];
  if (repo.language) tags.push(`\`${repo.language}\``);
  for (const topic of (repo.topics || []).slice(0, 6)) tags.push(`\`${topic}\``);
  const suffix = tags.length ? ` ${tags.join(" ")}` : "";
  return `- **[${repo.name}](${repo.html_url})** — ${description}${suffix}`;
});

const block = lines.length
  ? [
      START,
      "## Ещё проекты на GitHub",
      "",
      "_Публичные репозитории, которые ещё не описаны выше вручную. Блок обновляется автоматически из поля Description на GitHub._",
      "",
      ...lines,
      END,
    ].join("\n")
  : `${START}\n${END}`;

const nextReadme = blockRegex.test(readme)
  ? readme.replace(blockRegex, block)
  : `${readme.trimEnd()}\n\n${block}\n`;

if (nextReadme === readme) {
  console.log("README already up to date");
  process.exit(0);
}

fs.writeFileSync(README_PATH, nextReadme, "utf8");
console.log(`Updated ${README_PATH}: ${unlisted.length} repo(s) in auto-generated block`);
