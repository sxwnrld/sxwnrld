// Génère assets/contributions.svg : graphe de contributions en 3D, vu de face (grille droite).
// Usage : GITHUB_TOKEN=... USERNAME=... node scripts/contributions.mjs
import { writeFileSync } from "node:fs";

const { GITHUB_TOKEN: token, USERNAME: login } = process.env;
if (!token || !login) throw new Error("GITHUB_TOKEN et USERNAME sont requis");

const query = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      totalCommitContributions totalIssueContributions totalPullRequestContributions
      totalPullRequestReviewContributions totalRepositoryContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date weekday contributionCount contributionLevel } }
      }
      commitContributionsByRepository(maxRepositories: 100) {
        repository { isPrivate primaryLanguage { name color } }
        contributions { totalCount }
      }
    }
    repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC) {
      nodes { stargazerCount forkCount }
    }
  }
}`;

const res = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "User-Agent": "profile-graph" },
  body: JSON.stringify({ query, variables: { login } }),
});
const json = await res.json();
if (!res.ok || json.errors || !json.data?.user) throw new Error(`API GitHub : ${res.status} ${JSON.stringify(json.errors ?? json)}`);

const { contributionsCollection: cc, repositories } = json.data.user;
const weeks = cc.contributionCalendar.weeks;
const days = weeks.flatMap((w) => w.contributionDays);
const total = cc.contributionCalendar.totalContributions;
const stars = repositories.nodes.reduce((s, r) => s + r.stargazerCount, 0);
const forks = repositories.nodes.reduce((s, r) => s + r.forkCount, 0);

const n = (v) => +v.toFixed(2);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const W = 860, H = 540;

// --- Grille : chaque jour est un bloc vertical, avec une face du dessus et une face avant
const LEVELS = ["NONE", "FIRST_QUARTILE", "SECOND_QUARTILE", "THIRD_QUARTILE", "FOURTH_QUARTILE"];
const TOP = ["#1c2229", "#59616b", "#8b949e", "#c9d1d9", "#ffffff"];
const FRONT = ["#12161b", "#343a42", "#59616b", "#8b949e", "#a9b1ba"];
const BASE = ["#0f1216", "#23282e", "#343a42", "#484f58", "#59616b"]; // bas de la face avant
const GX = 35, GY = 144, PITCH_X = (W - 2 * GX) / weeks.length, PITCH_Y = 17, GAP = 2.4, MAX_H = 60;
const bw = PITCH_X - GAP, bd = 8;
const max = Math.max(1, ...days.map((d) => d.contributionCount));

let grid = "";
for (let row = 0; row < 7; row++) { // de l'arrière vers l'avant
  weeks.forEach((week, col) => {
    const day = week.contributionDays.find((d) => d.weekday === row);
    if (!day) return;
    const c = day.contributionCount, lvl = Math.max(0, LEVELS.indexOf(day.contributionLevel));
    const h = c ? 8 + (MAX_H - 8) * (c / max) : 3;
    const x = n(GX + col * PITCH_X), y = GY + row * PITCH_Y;
    const face = (top, height, fill) => `<rect x="${x}" y="${n(top)}" width="${n(bw)}" height="${n(height)}" fill="${fill}"/>`;
    const anim = c ? ` class="bk" style="animation-delay:${n(col * 0.02)}s"` : "";
    grid += `<g${anim}><title>${day.date} : ${c}</title>${face(y - h + bd, h, `url(#f${lvl})`)}${face(y - h, bd, TOP[lvl])}</g>
`;
  });
}

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
let months = "", prev = -1, lastCol = -9;
weeks.forEach((week, col) => {
  const m = +week.contributionDays[0].date.slice(5, 7) - 1;
  if (m !== prev && col - lastCol >= 3 && col <= weeks.length - 3) {
    months += `<text x="${n(GX + col * PITCH_X)}" y="280" class="s">${MONTHS[m]}</text>`;
    lastCol = col;
  }
  prev = m;
});

// --- Langages (commits par langage principal des dépôts publics)
const byLang = new Map();
for (const { repository: r, contributions } of cc.commitContributionsByRepository) {
  if (r.isPrivate || !r.primaryLanguage) continue;
  const l = byLang.get(r.primaryLanguage.name) ?? { name: r.primaryLanguage.name, color: r.primaryLanguage.color ?? "#6e7681", count: 0 };
  l.count += contributions.totalCount;
  byLang.set(l.name, l);
}
const sorted = [...byLang.values()].sort((a, b) => b.count - a.count);
const langs = sorted.slice(0, 5);
const rest = sorted.slice(5).reduce((s, l) => s + l.count, 0);
if (rest) langs.push({ name: "Autres", color: "#484f58", count: rest });
const langTotal = langs.reduce((s, l) => s + l.count, 0);

const DX = 120, DY = 415, R = 62, C = 2 * Math.PI * R;
let donut = "", legend = "", offset = 0;
langs.forEach((l, i) => {
  const len = (l.count / langTotal) * C, ly = DY - (langs.length - 1) * 12 + i * 24;
  const gap = langs.length > 1 ? Math.min(2, len / 2) : 0;
  donut += `<circle cx="${DX}" cy="${DY}" r="${R}" fill="none" stroke="${l.color}" stroke-width="26" stroke-dasharray="${n(len - gap)} ${n(C - len + gap)}" stroke-dashoffset="${n(-offset)}" transform="rotate(-90 ${DX} ${DY})"/>`;
  legend += `<rect x="222" y="${ly - 6}" width="12" height="12" rx="2" fill="${l.color}"/><text x="243" y="${ly + 5}" class="l">${esc(l.name)}</text>`;
  offset += len;
});

// --- Radar (échelle logarithmique : 1, 10, 100, 1000)
const RX = 705, RY = 420, RR = 74;
const axes = [["Commits", cc.totalCommitContributions], ["Issues", cc.totalIssueContributions], ["Pull req.", cc.totalPullRequestContributions],
  ["Reviews", cc.totalPullRequestReviewContributions], ["Repos", cc.totalRepositoryContributions]];
const pt = (i, r) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5; return [n(RX + r * Math.cos(a)), n(RY + r * Math.sin(a))]; };
const poly = (f) => axes.map((a, i) => pt(i, f(a)).join(",")).join(" ");
let radar = [1, 2, 3, 4].map((k) => `<polygon points="${poly(() => (RR * k) / 4)}" fill="none" stroke="#30363d"/>`).join("");
axes.forEach(([name], i) => {
  const [x, y] = pt(i, RR), [lx, ly] = pt(i, RR + 12);
  const anchor = i === 0 ? "middle" : i < 3 ? "start" : "end";
  radar += `<line x1="${RX}" y1="${RY}" x2="${x}" y2="${y}" stroke="#30363d"/><text x="${lx}" y="${ly + (i === 0 ? 0 : 5)}" text-anchor="${anchor}" class="s">${name}</text>`;
});
radar += `<polygon points="${poly(([, v]) => (v ? Math.min(1, (Math.log10(v) + 1) / 4) : 0.1) * RR)}" fill="#ffffff" fill-opacity=".35" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>`;

const stat = (y, v, label) => `<text x="455" y="${y}" text-anchor="end" class="n">${v}</text><text x="467" y="${y}" class="l">${label}</text>`;
const plural = (v, w) => (v > 1 ? `${w}s` : w);
const fr = (d) => d.split("-").reverse().join("/");
const label = `${total} ${plural(total, "contribution")} sur un an`;

writeFileSync(new URL("../assets/contributions.svg", import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
<title>${label}</title>
<defs>${FRONT.map((c, i) => `<linearGradient id="f${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="${BASE[i]}"/></linearGradient>`).join("")}</defs>
<style>
  text { font-family: ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono','Courier New',monospace; }
  .p { font-size: 15px; } .u { fill: #ffffff; font-weight: 700; } .bl { fill: #58a6ff; font-weight: 700; } .w { fill: #c9d1d9; }
  .t { font-size: 13px; fill: #8b949e; } .s { font-size: 12px; fill: #8b949e; } .l { font-size: 14px; fill: #c9d1d9; }
  .n { font-size: 28px; font-weight: 700; fill: #ffffff; }
  .bk { animation: bk .7s ease-out backwards; }
  @keyframes bk { from { opacity: 0; transform: translateY(-14px); } }
  @media (prefers-reduced-motion: reduce) { .bk { animation: none; } }
</style>
<rect x="1" y="1" width="858" height="${H - 2}" rx="12" fill="#0d1117" stroke="#30363d" stroke-width="1.5"/>
<path d="M1 13 a12 12 0 0 1 12 -12 h834 a12 12 0 0 1 12 12 v23 h-858 z" fill="#161b22"/>
<line x1="1" y1="36" x2="859" y2="36" stroke="#30363d"/>
<circle cx="22" cy="19" r="6" fill="#ff5f56"/><circle cx="42" cy="19" r="6" fill="#ffbd2e"/><circle cx="62" cy="19" r="6" fill="#27c93f"/>
<text x="430" y="24" text-anchor="middle" class="t">sxwnrld@github: ~/contributions — zsh</text>
<text x="30" y="70" class="p" xml:space="preserve"><tspan class="u">sxwnrld@github</tspan><tspan class="w">:</tspan><tspan class="bl">~</tspan><tspan class="w">$ git log --graph --3d</tspan></text>
<text x="825" y="70" text-anchor="end" class="s">${fr(days[0].date)} - ${fr(days.at(-1).date)}</text>
${grid}${months}
<line x1="35" y1="304" x2="825" y2="304" stroke="#21262d"/>
${donut}${legend}
${stat(385, total, plural(total, "contribution"))}${stat(425, stars, plural(stars, "étoile"))}${stat(465, forks, plural(forks, "fork"))}
${radar}
</svg>
`);
console.log(label);
