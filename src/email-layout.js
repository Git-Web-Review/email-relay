/**
 * The email every notification type shares: header, event title, intro (the
 * rendered template or user format), event details, button, review summary
 * and footer. Built once as data, then written as HTML and as plain text so
 * both carry the same information.
 *
 * HTML rules: tables and inline styles only (Outlook, Gmail and Thunderbird
 * drop <style> or flex/grid), nothing fetched from the network, every value
 * escaped. The <style> block only adds dark colors for clients that honor it.
 */

export const LOGO_CID = "logo@git-web-review";

const labels = {
  FR: {
    review: "Review",
    description: "Description",
    author: "Auteur",
    reviewers: "Reviewers",
    project: "Projet",
    branch: "Branche",
    commit: "Commit",
    commits: "Commits",
    version: "Version",
    status: "Statut",
    gitweb: "Git-web",
    openReview: "Ouvrir la review",
    comment: "Commentaire",
    changes: "Changements",
    statusChange: "Statut",
    reviewedCommits: "Commits reviewés",
    message: "Message",
    acked: "acké",
    waiting: "en attente",
    commitsAcked: "commits ackés",
    noReviewers: "Aucun",
    footer: "Vous recevez ce mail parce que vous suivez cette review.",
    preferences: "Gérer mes préférences de notification",
  },
  EN: {
    review: "Review",
    description: "Description",
    author: "Author",
    reviewers: "Reviewers",
    project: "Project",
    branch: "Branch",
    commit: "Commit",
    commits: "Commits",
    version: "Version",
    status: "Status",
    gitweb: "Git-web",
    openReview: "Open the review",
    comment: "Comment",
    changes: "Changes",
    statusChange: "Status",
    reviewedCommits: "Reviewed commits",
    message: "Message",
    acked: "acked",
    waiting: "waiting",
    commitsAcked: "commits acked",
    noReviewers: "None",
    footer: "You get this email because you follow this review.",
    preferences: "Manage my notification preferences",
  },
};

const color = {
  bg: "#f6f7f9",
  card: "#ffffff",
  text: "#1f2328",
  muted: "#59636e",
  divider: "#d9dde2",
  accent: "#2f6fdb",
  ok: "#106b28",
  warn: "#7a5200",
};
const FONT =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "SFMono-Regular,Consolas,'Liberation Mono',Menlo,monospace";

const DARK_STYLE = `@media (prefers-color-scheme: dark) {
.gwr-bg { background: #1b1f24 !important; }
.gwr-card { background: #242a31 !important; border-color: #343b43 !important; }
.gwr-text { color: #e6edf3 !important; }
.gwr-muted { color: #9ea7b3 !important; }
.gwr-quote { background: #1b1f24 !important; border-color: #525d6a !important; }
.gwr-link { color: #7aa7ec !important; }
.gwr-ok { color: #6fc275 !important; }
.gwr-warn { color: #e3b341 !important; }
.gwr-row { border-color: #343b43 !important; }
}`;

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Only web links become links: a payload value never yields javascript:. */
function safeUrl(value) {
  return typeof value === "string" && /^https?:\/\//i.test(value)
    ? value
    : null;
}

const shortHash = (hash) => (hash ? String(hash).slice(0, 12) : null);
const projectName = (project) =>
  project
    ? (project
        .split("/")
        .pop()
        ?.replace(/\.git$/, "") ?? project)
    : null;

/** What the event is about, by type: comment, version, status, commits. */
function eventDetails(view, l) {
  const location = view.filePath
    ? `${view.filePath}${view.lineNumber ? `:${view.lineNumber}` : ""}`
    : null;
  switch (view.type) {
    case "COMMENT_RECEIVED":
    case "COMMENT_MENTION":
      return [
        location && { label: l.comment, text: location, mono: true },
        view.commentExcerpt && {
          label: location ? null : l.comment,
          text: view.commentExcerpt,
          quote: true,
        },
      ];
    case "REVIEW_NEW_VERSION":
      return [
        view.versionCounts && { label: l.changes, text: view.versionCounts },
      ];
    case "REVIEW_STATUS_CHANGED":
      return [
        (view.previousStatusLabel || view.nextStatusLabel) && {
          label: l.statusChange,
          text: `${view.previousStatusLabel ?? "?"} → ${view.nextStatusLabel ?? "?"}`,
        },
      ];
    case "COMMIT_REVIEWED":
      return [
        view.commitTitles.length && {
          label: l.reviewedCommits,
          text: view.commitTitles.map((title) => `• ${title}`).join("\n"),
        },
      ];
    case "COMMIT_ACKED":
      return [
        view.payload.commitHash && {
          label: l.commit,
          text: `${shortHash(view.payload.commitHash)} ${view.payload.commitTitle ?? ""}`.trim(),
          mono: true,
        },
      ];
    default:
      return [];
  }
}

function reviewerStates(view, l) {
  const total = view.payload.reviewCommitCount;
  return view.reviewers
    .filter((reviewer) => reviewer && typeof reviewer.name === "string")
    .map((reviewer) => {
      if (reviewer.done) {
        return { name: reviewer.name, state: `✓ ${l.acked}`, tone: "ok" };
      }
      if (reviewer.ackedCount > 0) {
        const count = total
          ? `${reviewer.ackedCount}/${total}`
          : reviewer.ackedCount;
        return {
          name: reviewer.name,
          state: `${count} ${l.commitsAcked}`,
          tone: "warn",
        };
      }
      return { name: reviewer.name, state: l.waiting, tone: "muted" };
    });
}

/** The Overview tab of the review, as rows; empty values are left out. */
function summaryRows(view, l) {
  const p = view.payload;
  const reviewers = reviewerStates(view, l);
  const version = Number.isInteger(p.version) ? `v${p.version}` : null;
  return [
    { label: l.review, text: view.title, strong: true },
    { label: l.description, text: view.description, block: true },
    { label: l.author, text: view.owner },
    p.reviewers && {
      label: l.reviewers,
      text: reviewers.length
        ? reviewers.map((r) => `${r.name} (${r.state})`).join(", ")
        : l.noReviewers,
      reviewers,
    },
    { label: l.project, text: projectName(view.sourceProject) },
    { label: l.branch, text: view.sourceBranch },
    { label: l.commit, text: shortHash(view.sourceCommit), mono: true },
    {
      label: l.commits,
      text: Number.isInteger(p.reviewCommitCount)
        ? String(p.reviewCommitCount)
        : null,
    },
    { label: l.version, text: version },
    { label: l.status, text: view.statusLabel },
    {
      label: l.gitweb,
      text: safeUrl(view.gitwebUrl),
      href: safeUrl(view.gitwebUrl),
    },
  ].filter((row) => row && row.text);
}

function layoutData(heading, lines, view, options) {
  const l = labels[view.locale] ?? labels.FR;
  const settingsUrl = `${options.frontendUrl.replace(/\/$/, "")}/settings`;
  return {
    l,
    heading,
    intro: lines,
    details: eventDetails(view, l).filter(Boolean),
    url: safeUrl(view.url),
    summary: summaryRows(view, l),
    settingsUrl: safeUrl(settingsUrl),
  };
}

// ---------------------------------------------------------------- plain text

function renderText(data) {
  const width = Math.max(...data.summary.map((row) => row.label.length), 0);
  const parts = [data.heading, "", ...data.intro];
  for (const detail of data.details) {
    const text = detail.quote
      ? detail.text
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n")
      : detail.text;
    parts.push("", detail.label ? `${detail.label}:` : null, text);
  }
  if (data.url) {
    parts.push("", `${data.l.openReview}: ${data.url}`);
  }
  if (data.summary.length) {
    parts.push("", "----");
    for (const row of data.summary) {
      const value = row.block
        ? `\n${row.text
            .split("\n")
            .map((line) => `  ${line}`)
            .join("\n")}`
        : ` ${row.text}`;
      parts.push(`${`${row.label}:`.padEnd(width + 1)}${value}`);
    }
  }
  parts.push("", "-- ", data.l.footer);
  if (data.settingsUrl) {
    parts.push(`${data.l.preferences}: ${data.settingsUrl}`);
  }
  return parts.filter((part) => part !== null).join("\n");
}

// ---------------------------------------------------------------------- html

const textStyle = (size, extra = "") =>
  `font-family:${FONT};font-size:${size}px;line-height:1.5;color:${color.text};${extra}`;

function link(href, text, extra = "") {
  return `<a class="gwr-link" href="${escapeHtml(href)}" target="_blank" rel="noreferrer" style="color:${color.accent};text-decoration:underline;word-break:break-all;${extra}">${escapeHtml(text)}</a>`;
}

/** Escaped text with its line breaks kept. */
const multiline = (text) => escapeHtml(text).replaceAll("\n", "<br>");

function detailHtml(detail) {
  const label = detail.label
    ? `<div class="gwr-muted" style="${textStyle(12, `color:${color.muted};font-weight:600;text-transform:uppercase;letter-spacing:.04em;padding-bottom:4px`)}">${escapeHtml(detail.label)}</div>`
    : "";
  const body = detail.quote
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="gwr-quote gwr-text" bgcolor="${color.bg}" style="${textStyle(14, `background:${color.bg};border-left:3px solid ${color.divider};padding:10px 14px`)}">${multiline(detail.text)}</td></tr></table>`
    : `<div class="gwr-text" style="${textStyle(14, detail.mono ? `font-family:${MONO};font-size:13px` : "")}">${multiline(detail.text)}</div>`;
  return `<tr><td style="padding:0 0 14px">${label}${body}</td></tr>`;
}

function buttonHtml(url, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 22px"><tr><td bgcolor="${color.accent}" style="background:${color.accent};border-radius:6px"><a href="${escapeHtml(url)}" target="_blank" rel="noreferrer" style="display:inline-block;padding:11px 22px;font-family:${FONT};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:6px">${escapeHtml(label)}</a></td></tr></table>`;
}

const toneColor = { ok: color.ok, warn: color.warn, muted: color.muted };

function summaryValueHtml(row) {
  if (row.href) {
    return link(row.href, row.text);
  }
  if (row.reviewers?.length) {
    return row.reviewers
      .map(
        (r) =>
          `<div>${escapeHtml(r.name)} <span class="gwr-${r.tone}" style="color:${toneColor[r.tone]};font-size:13px">· ${escapeHtml(r.state)}</span></div>`,
      )
      .join("");
  }
  const style = row.mono
    ? `font-family:${MONO};font-size:13px`
    : row.strong
      ? "font-weight:600"
      : "";
  return `<span style="${style}">${multiline(row.text)}</span>`;
}

function summaryHtml(rows) {
  if (!rows.length) {
    return "";
  }
  const body = rows
    .map(
      (row) =>
        `<tr><td class="gwr-muted gwr-row" valign="top" width="110" style="${textStyle(13, `color:${color.muted};padding:7px 12px 7px 0;border-top:1px solid ${color.divider};white-space:nowrap`)}">${escapeHtml(row.label)}</td><td class="gwr-text gwr-row" valign="top" style="${textStyle(14, `padding:7px 0;border-top:1px solid ${color.divider};word-break:break-word`)}">${summaryValueHtml(row)}</td></tr>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${body}</table>`;
}

function renderHtml(data, view, options) {
  const { l } = data;
  const logo = options.logo
    ? `<td valign="middle" style="padding-right:10px"><img src="cid:${LOGO_CID}" width="28" height="28" alt="" style="display:block;border:0"></td>`
    : "";
  const intro = data.intro
    .map(
      (line) =>
        `<p class="gwr-text" style="${textStyle(15, "margin:0 0 10px")}">${escapeHtml(line)}</p>`,
    )
    .join("");
  const details = data.details.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px">${data.details.map(detailHtml).join("")}</table>`
    : "";
  const footerLink = data.settingsUrl
    ? `<br>${link(data.settingsUrl, l.preferences, "word-break:normal")}`
    : "";

  return `<!doctype html>
<html lang="${view.locale === "EN" ? "en" : "fr"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(data.heading)}</title>
<style>${DARK_STYLE}</style>
</head>
<body class="gwr-bg" style="margin:0;padding:0;background:${color.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(data.intro[0] ?? "")}</div>
<table role="presentation" class="gwr-bg" width="100%" bgcolor="${color.bg}" cellpadding="0" cellspacing="0" border="0" style="background:${color.bg}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">
<tr><td style="padding:0 4px 14px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${logo}<td valign="middle" class="gwr-text" style="${textStyle(16, "font-weight:600")}">${escapeHtml(view.app)}</td></tr></table></td></tr>
<tr><td class="gwr-card" bgcolor="${color.card}" style="background:${color.card};border:1px solid ${color.divider};border-radius:8px;padding:24px 24px 16px">
<h1 class="gwr-text" style="${textStyle(20, "margin:0 0 14px;font-weight:600;line-height:1.3")}">${escapeHtml(data.heading)}</h1>
${intro}${details}
${data.url ? buttonHtml(data.url, l.openReview) : ""}
${summaryHtml(data.summary)}
</td></tr>
<tr><td class="gwr-muted" style="${textStyle(12, `color:${color.muted};padding:14px 4px`)}">${escapeHtml(l.footer)}${footerLink}</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}

/**
 * options: {frontendUrl, logo} — `logo` says the caller attaches the logo
 * image under LOGO_CID.
 */
export function renderEmail({ heading, lines, view }, options) {
  const data = layoutData(heading, lines, view, options);
  return { text: renderText(data), html: renderHtml(data, view, options) };
}
