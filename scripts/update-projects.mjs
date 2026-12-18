#!/usr/bin/env node
// Regenerates the auto-managed blocks in the profile README from public repositories:
//   <!-- PROJECTS:START --> ... <!-- PROJECTS:END -->  — new public repos not described manually
//   <!-- SERVICES:START --> ... <!-- SERVICES:END -->  — a "Чем могу быть полезен" line for those repos
//   <!-- STACK:START --> ... <!-- STACK:END -->        — extra tech tags from languages and topics

import fs from "node:fs";

const token = process.env.GITHUB_TOKEN || "";
const owner = process.env.GITHUB_REPOSITORY_OWNER || "grinch-lab";
const profileRepo = (process.env.GITHUB_REPOSITORY || `${owner}/${owner}`).split("/")[1] || owner;

const README_PATH = "README.md";
const MARKERS = {
  projects: ["<!-- PROJECTS:START -->", "<!-- PROJECTS:END -->"],
  services: ["<!-- SERVICES:START -->", "<!-- SERVICES:END -->"],
  stack: ["<!-- STACK:START -->", "<!-- STACK:END -->"],
};

const TOPIC_STOP = new Set(["portfolio", "productivity", "keep-awake", "factoring"]);
const TOPIC_DISPLAY = {
  ai: "AI",
  "ai-agents": "ИИ-агенты",
  "claude-code": "Claude Code",
  opencode: "OpenCode",
  powertoys: "PowerToys Awake",
  windows: "Windows",
  python: "Python",
  flask: "Flask",
  jinja2: "Jinja2",
  javascript: "JavaScript",
  nodejs: "Node.js",
  typescript: "TypeScript",
};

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

function stripBlock(text, [start, end]) {
  const escapedStart = start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedEnd = end.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`[ \\t]*${escapedStart}[\\s\\S]*?${escapedEnd}`, "m"), "");
}

function replaceBlock(text, [start, end], content) {
  const escapedStart = start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedEnd = end.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`${escapedStart}[\\s\\S]*?${escapedEnd}`, "m");
  if (!regex.test(text)) {
    console.warn(`Marker ${start} not found in ${README_PATH}; block not updated`);
    return text;
  }
  return text.replace(regex, content);
}

let readme = fs.readFileSync(README_PATH, "utf8");

// Manual part = README without every auto-managed block. Used to detect repos already described by hand.
let manualPart = readme;
for (const markers of Object.values(MARKERS)) manualPart = stripBlock(manualPart, markers);
const lowerManual = manualPart.toLowerCase();

const repos = await fetchAllRepos();
const publicRepos = repos
  .filter((repo) => repo && !repo.fork && !repo.archived && !repo.private)
  .filter((repo) => repo.name.toLowerCase() !== owner.toLowerCase() && repo.name !== profileRepo)
  .sort((a, b) => String(b.pushed_at || "").localeCompare(String(a.pushed_at || "")));

const unlisted = publicRepos.filter((repo) => !lowerManual.includes(repo.name.toLowerCase()));

// 1. Projects block: repos not mentioned manually.
const projectLines = unlisted.map((repo) => {
  const description = (repo.description || "Описание пока не добавлено.").trim().replace(/\s+/g, " ");
  const tags = [];
  if (repo.language) tags.push(`\`${repo.language}\``);
  for (const topic of (repo.topics || []).slice(0, 6)) tags.push(`\`${topic}\``);
  const suffix = tags.length ? ` ${tags.join(" ")}` : "";
  return `- **[${repo.name}](${repo.html_url})** — ${description}${suffix}`;
});

const projectsBlock = projectLines.length
  ? [
      MARKERS.projects[0],
      "## Ещё проекты на GitHub",
      "",
      "_Публичные репозитории, которые ещё не описаны выше вручную. Блок обновляется автоматически из поля Description, языка и Topics на GitHub._",
      "",
      ...projectLines,
      MARKERS.projects[1],
    ].join("\n")
  : `${MARKERS.projects[0]}${MARKERS.projects[1]}`;

// 2. Services block: brief line in "Чем могу быть полезен" for the same auto-detected repos.
const serviceText = unlisted
  .map((repo) => {
    const description = (repo.description || "").trim().replace(/\s+/g, " ");
    return `[${repo.name}](${repo.html_url})${description ? ` — ${description}` : ""}`;
  })
  .join("; ");

const servicesBlock = serviceText
  ? `${MARKERS.services[0]}\n\n- **Собственные инструменты и автоматизация:** ${serviceText}.\n\n${MARKERS.services[1]}`
  : `${MARKERS.services[0]}${MARKERS.services[1]}`;

// 3. Stack block: extra languages/topics from public repos, skipping anything already mentioned manually.
const manualLower = manualPart.toLowerCase();
const seen = new Set();
const stackItems = [];
for (const repo of publicRepos) {
  const candidates = [];
  if (repo.language) candidates.push(String(repo.language));
  for (const topic of repo.topics || []) {
    if (TOPIC_STOP.has(String(topic).toLowerCase())) continue;
    candidates.push(TOPIC_DISPLAY[String(topic).toLowerCase()] || String(topic));
  }
  for (const raw of candidates) {
    const label = String(raw).trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    if (manualLower.includes(key)) continue;
    seen.add(key);
    stackItems.push(label);
  }
}

const stackBlock = stackItems.length
  ? `${MARKERS.stack[0]} · ${stackItems.map((item) => `\`${item}\``).join(" · ")}${MARKERS.stack[1]}`
  : `${MARKERS.stack[0]}${MARKERS.stack[1]}`;

readme = replaceBlock(readme, MARKERS.projects, projectsBlock);
readme = replaceBlock(readme, MARKERS.services, servicesBlock);
readme = replaceBlock(readme, MARKERS.stack, stackBlock);
readme = readme.replace(/[ \t]+\n/g, "\n");

const previous = fs.readFileSync(README_PATH, "utf8");
if (readme === previous) {
  console.log("README already up to date");
  process.exit(0);
}

fs.writeFileSync(README_PATH, readme, "utf8");
console.log(
  `Updated ${README_PATH}: ${unlisted.length} auto project(s), ${stackItems.length} auto stack tag(s)`,
);
