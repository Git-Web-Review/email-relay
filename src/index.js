import Redis from "ioredis";
import nodemailer from "nodemailer";
import fs from "node:fs";
import { LOGO_CID, renderEmail } from "./email-layout.js";
import { renderEmailNotification } from "./notification-template.js";

// Sent inline with every email: the default logo of the web app, so nothing
// is fetched from the network to display the header.
const logo = fs.readFileSync(new URL("../assets/logo.png", import.meta.url));

const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
const redisChannel = process.env.REDIS_CHANNEL ?? "notifications:email";
const frontendUrl = (
  process.env.FRONTEND_URL ?? "http://localhost:5173"
).replace(/\/$/, "");
const mailFrom = process.env.MAIL_FROM ?? "git-web-review@localhost";
const dryRun = parseBoolean(process.env.EMAIL_DRY_RUN ?? "false");

// The password is passed as an option rather than inside the URL: a
// base64-generated password contains `/`, `+` and `=`, which make the URL invalid.
const subscriber = new Redis(redisUrl, {
  password: process.env.REDIS_PASSWORD || undefined,
});
const transporter = dryRun
  ? null
  : nodemailer.createTransport({
      host: process.env.SMTP_HOST ?? "localhost",
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: parseBoolean(process.env.SMTP_SECURE ?? "false"),
      // Without this, nodemailer tries STARTTLS then carries on in the clear if
      // the server does not advertise it: SMTP_USER and SMTP_PASSWORD would go
      // out in the clear against a misconfigured server or a STARTTLS strip.
      requireTLS: !parseBoolean(process.env.SMTP_ALLOW_PLAINTEXT ?? "false"),
      auth:
        process.env.SMTP_USER || process.env.SMTP_PASSWORD
          ? {
              user: process.env.SMTP_USER ?? "",
              pass: process.env.SMTP_PASSWORD ?? "",
            }
          : undefined,
    });

function parseBoolean(value) {
  return /^(1|true|yes|on)$/i.test(String(value));
}

function asString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function parseEvent(message) {
  try {
    const event = JSON.parse(message);
    if (!event || typeof event !== "object") {
      return null;
    }

    const user = event.user;
    if (!user || typeof user !== "object" || !asString(user.email)) {
      return null;
    }

    return event;
  } catch (error) {
    console.error("Invalid Redis notification event", error);
    return null;
  }
}

async function formatEvent(event) {
  const rendered = await renderEmailNotification(event, { frontendUrl });
  return {
    subject: rendered.subject,
    ...renderEmail(rendered, { frontendUrl, logo: true }),
  };
}

async function sendEmail(event) {
  if (!event.user.mailNotificationsEnabled) {
    return;
  }

  const recipient = asString(event.user.email);
  if (!recipient) {
    return;
  }

  const formatted = await formatEvent(event);
  if (dryRun) {
    console.log(`[dry-run] email to ${recipient}: ${formatted.subject}`);
    return;
  }

  await transporter.sendMail({
    from: mailFrom,
    to: recipient,
    subject: formatted.subject,
    text: formatted.text,
    html: formatted.html,
    attachments: [
      { filename: "logo.png", content: logo, cid: LOGO_CID, contentDisposition: "inline" },
    ],
  });
  console.log(`email sent to ${recipient}: ${formatted.subject}`);
}

subscriber.on("message", (_channel, message) => {
  const event = parseEvent(message);
  if (!event) {
    return;
  }

  void sendEmail(event).catch((error) => {
    console.error("Failed to send email notification", error);
  });
});

subscriber.on("error", (error) => {
  console.error("Redis subscriber error", error);
});

if (transporter) {
  void transporter.verify().catch((error) => {
    console.error("SMTP verification failed; relay will keep running", error);
  });
}

await subscriber.subscribe(redisChannel);
console.log(
  `email-relay listening on Redis channel ${redisChannel}${dryRun ? " in dry-run mode" : ""}`,
);

const shutdown = async () => {
  subscriber.disconnect();
  if (transporter) {
    transporter.close();
  }
};

process.on("SIGINT", () => void shutdown().finally(() => process.exit(0)));
process.on("SIGTERM", () => void shutdown().finally(() => process.exit(0)));
