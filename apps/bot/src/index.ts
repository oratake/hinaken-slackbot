import { App } from "@slack/bolt";
import { getDb, MethodRepository } from "@slackbot/db";
import { config } from "./config.js";
import { methods } from "./registry.js";
import { registerBlackjackActions } from "./casino/games/blackjack/actions.js";
import { createDispatcher } from "./slack/dispatcher.js";
import { registerNotifications } from "./slack/notifications.js";

async function main() {
  if (!config.slackBotToken || !config.slackAppToken) {
    console.error("Missing SLACK_BOT_TOKEN or SLACK_APP_TOKEN");
    process.exit(1);
  }

  const db = getDb(config.dbPath);
  new MethodRepository(db).seed();

  const app = new App({
    token: config.slackBotToken,
    appToken: config.slackAppToken,
    socketMode: true,
  });

  const dispatch = createDispatcher({ db, methods, client: app.client as never });

  app.event("message", async ({ event }) => {
    await dispatch(event as never);
  });

  registerBlackjackActions(app, db);
  registerNotifications(app, db);

  await app.start();
  console.log("Slack bot started in Socket Mode");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
