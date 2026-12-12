import { Hono } from "hono";
import * as v from "valibot";
import { ChannelRepository, MethodRepository, SettingsRepository, type DrizzleDB } from "@slackbot/db";
import { COMMAND_CATALOG, METHOD_IDS, type MethodId } from "@slackbot/shared";

const upsertChannelSchema = v.object({
  channel_id: v.string(),
  channel_name: v.string(),
  enabled: v.boolean(),
});

const enabledSchema = v.object({
  enabled: v.boolean(),
});

const setSettingSchema = v.object({
  key: v.string(),
  value: v.string(),
});

/** ボット設定: 応答するチャンネル・機能の ON/OFF・通知先などの設定。 */
export function botRoutes(db: DrizzleDB): Hono {
  const channelRepo = new ChannelRepository(db);
  const methodRepo = new MethodRepository(db);
  const settingsRepo = new SettingsRepository(db);
  // カタログにあって DB にない機能の行を足す(冪等)
  methodRepo.seed();
  const app = new Hono();

  // Channels
  app.get("/channels", (c) => {
    return c.json(channelRepo.list());
  });

  app.post("/channels", async (c) => {
    const parsed = v.parse(upsertChannelSchema, await c.req.json());
    const row = channelRepo.upsert(parsed.channel_id, parsed.channel_name, parsed.enabled);
    return c.json(row, 201);
  });

  app.put("/channels/:channel_id/enabled", async (c) => {
    const channelId = c.req.param("channel_id");
    const parsed = v.parse(enabledSchema, await c.req.json());
    const row = channelRepo.setEnabled(channelId, parsed.enabled);
    if (!row) return c.json({ error: "not found" }, 404);
    return c.json(row);
  });

  app.delete("/channels/:channel_id", (c) => {
    channelRepo.delete(c.req.param("channel_id"));
    return c.body(null, 204);
  });

  // Methods(画面では「機能」)。カタログの順に、DB の ON/OFF を重ねて返す
  app.get("/methods", (c) => {
    const byId = new Map(methodRepo.list().map((r) => [r.method_id, r.enabled]));
    return c.json(
      COMMAND_CATALOG.map((entry) => ({
        method_id: entry.id,
        category: entry.category,
        label: entry.label,
        enabled: byId.get(entry.id) ?? true,
      }))
    );
  });

  app.put("/methods/:method_id/enabled", async (c) => {
    const methodId = c.req.param("method_id") as MethodId;
    if (!METHOD_IDS.includes(methodId)) {
      return c.json({ error: "unknown method" }, 400);
    }
    const parsed = v.parse(enabledSchema, await c.req.json());
    return c.json(methodRepo.setEnabled(methodId, parsed.enabled));
  });

  // Settings(画面では「通知」)
  app.get("/settings", (c) => {
    return c.json(settingsRepo.list());
  });

  app.put("/settings", async (c) => {
    const parsed = v.parse(setSettingSchema, await c.req.json());
    return c.json(settingsRepo.set(parsed.key, parsed.value));
  });

  return app;
}
