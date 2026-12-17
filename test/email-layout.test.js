import assert from "node:assert/strict";
import { test } from "node:test";
import { renderEmail } from "../src/email-layout.js";
import { renderEmailNotification } from "../src/notification-template.js";

const options = { frontendUrl: "https://review.example.com/" };

const review = {
  reviewId: "r-1",
  title: "Fix <login> redirect",
  description: "Keep the target page.\nSecond line & more.",
  status: "IN_REVIEW",
  version: 3,
  gitwebUrl: "https://git.example.com/?p=auth.git;a=commit;h=3f2a9c1",
  ownerEmail: "ci@service.local",
  ownerName: "CI bot",
  sourceProject: "team/auth.git",
  sourceBranch: "fix/login",
  sourceCommit: "3f2a9c1d2e4b5a6978",
  reviewCommitCount: 2,
  reviewers: [
    { name: "alice", ackedCount: 2, done: true },
    { name: "bob", ackedCount: 1, done: false },
    { name: "carol", ackedCount: 0, done: false },
  ],
  actorName: "alice",
};

const events = {
  REVIEW_PENDING: {},
  REVIEW_NEW_VERSION: { newCount: 1, rebasedCount: 2, commitCount: 3 },
  REVIEW_STATUS_CHANGED: { previousStatus: "IN_REVIEW", nextStatus: "ACKED" },
  COMMENT_RECEIVED: {
    commentNumber: 4,
    isReply: true,
    filePath: "src/login.ts",
    lineNumber: 128,
    commentExcerpt: "Keep <b>the</b> query?",
  },
  COMMENT_MENTION: {
    commentNumber: 4,
    commentExcerpt: "@bob look",
    addedAsReviewer: true,
  },
  COMMENT_RESOLVED: { commentNumber: 4, done: true },
  COMMIT_REVIEWED: {
    commitCount: 2,
    commitTitles: "fix: keep target\ntest: cover it",
  },
  COMMIT_ACKED: {
    commitHash: "abcdef0123456789",
    commitTitle: "fix: keep target",
    acked: true,
  },
  TEXT: { title: "Maintenance", message: "Down at 6pm" },
  DEFAULT: {},
};

// What each type must say beyond the shared summary, in its plain text.
const expected = {
  REVIEW_PENDING: {
    FR: "CI bot vous demande de relire",
    EN: "CI bot asks you to review",
  },
  REVIEW_NEW_VERSION: { FR: "1 nouveaux, 2 rebasés", EN: "1 new, 2 rebased" },
  REVIEW_STATUS_CHANGED: { FR: "En review → Ackée", EN: "In review → Acked" },
  COMMENT_RECEIVED: { FR: "src/login.ts:128", EN: "> Keep <b>the</b> query?" },
  COMMENT_MENTION: { FR: "ajouté comme reviewer", EN: "added as a reviewer" },
  COMMENT_RESOLVED: {
    FR: "alice a résolu le commentaire #4",
    EN: "alice resolved comment #4",
  },
  COMMIT_REVIEWED: { FR: "• test: cover it", EN: "alice reviewed 2 commits" },
  COMMIT_ACKED: {
    FR: "abcdef012345 fix: keep target",
    EN: "alice acked a commit",
  },
  TEXT: { FR: "Down at 6pm", EN: "Down at 6pm" },
  DEFAULT: { FR: "Notification", EN: "Notification" },
};

async function render(type, locale, extra = {}, user = {}) {
  const event = {
    type,
    user: { email: "x@example.com", locale, ...user },
    payload: { ...review, ...events[type], ...extra },
  };
  const rendered = await renderEmailNotification(event, options);
  return {
    subject: rendered.subject,
    ...renderEmail(rendered, { ...options, logo: true }),
  };
}

for (const type of Object.keys(events)) {
  for (const locale of ["FR", "EN"]) {
    test(`${type} ${locale} renders the layout and its details`, async () => {
      const email = await render(type, locale);
      assert.match(email.subject, /^\[git-web-review\] /);
      assert.ok(email.text.includes(expected[type][locale]), email.text);
      assert.ok(email.html.includes('src="cid:logo@git-web-review"'));
      assert.ok(email.html.includes("https://review.example.com/settings"));
      // Nothing to fetch: the only image is the inline logo.
      assert.doesNotMatch(email.html, /(src|background)=["']?https?:/i);
      assert.doesNotMatch(email.html, /<script|display:\s*(flex|grid)/i);
      if (type !== "TEXT" && type !== "DEFAULT") {
        for (const value of [
          "CI bot",
          "auth",
          "fix/login",
          "3f2a9c1d2e4b",
          "v3",
        ]) {
          assert.ok(email.text.includes(value), `${value} missing from text`);
          assert.ok(email.html.includes(value), `${value} missing from html`);
        }
        assert.ok(email.html.includes("https://review.example.com/review/r-1"));
      }
    });
  }
}

test("values are escaped in the html", async () => {
  const email = await render("COMMENT_RECEIVED", "EN");
  assert.ok(email.html.includes("Fix &lt;login&gt; redirect"));
  assert.ok(email.html.includes("Keep &lt;b&gt;the&lt;/b&gt; query?"));
  assert.ok(email.html.includes("Second line &amp; more."));
  assert.doesNotMatch(email.html, /<b>the<\/b>|<login>/);
});

test("reviewers show their ack state", async () => {
  const email = await render("REVIEW_PENDING", "FR");
  assert.ok(
    email.text.includes(
      "alice (✓ acké), bob (1/2 commits ackés), carol (en attente)",
    ),
  );
});

test("a non-web link is never rendered as a link", async () => {
  const email = await render("REVIEW_PENDING", "EN", {
    reviewId: null,
    gitwebUrl: "javascript:alert(1)",
  });
  assert.doesNotMatch(email.html, /javascript:/);
});

test("a user printf format replaces the intro and keeps the layout", async () => {
  const email = await render(
    "COMMENT_RECEIVED",
    "FR",
    {},
    {
      mailFormat: "%A: %t\n%a on %f:%l: %c",
    },
  );
  assert.equal(email.subject, "git-web-review: Fix <login> redirect");
  assert.ok(
    email.text.includes("alice on src/login.ts:128: Keep <b>the</b> query?"),
  );
  assert.ok(email.html.includes("Ouvrir la review"));
});

test("an event without the new fields still renders", async () => {
  const event = {
    type: "REVIEW_PENDING",
    user: { email: "x@example.com" },
    payload: { reviewId: "r-1", title: "Old", ownerEmail: "bob@example.com" },
  };
  const email = renderEmail(
    await renderEmailNotification(event, options),
    options,
  );
  assert.ok(email.text.includes("bob@example.com vous demande de relire"));
  assert.doesNotMatch(email.html, /cid:/);
});
