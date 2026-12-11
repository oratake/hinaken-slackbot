import { eq } from "drizzle-orm";
import type { DrizzleDB } from "../types.js";
import { userProfiles, type UserProfileRow } from "../schema.js";

/** 占い用のユーザープロフィール(誕生日・名前占いの名前)。 */
export class UserProfileRepository {
  constructor(private db: DrizzleDB) {}

  get(userId: string): UserProfileRow | undefined {
    return this.db.select().from(userProfiles).where(eq(userProfiles.user_id, userId)).get();
  }

  /** 誕生日 (YYYY-MM-DD) を登録・上書きする。 */
  setBirthday(userId: string, birthday: string): void {
    const updated_at = new Date().toISOString();
    this.db
      .insert(userProfiles)
      .values({ user_id: userId, birthday, updated_at })
      .onConflictDoUpdate({ target: userProfiles.user_id, set: { birthday, updated_at } })
      .run();
  }

  /** 名前占いに使う名前を登録・上書きする。 */
  setFortuneName(userId: string, fortuneName: string): void {
    const updated_at = new Date().toISOString();
    this.db
      .insert(userProfiles)
      .values({ user_id: userId, fortune_name: fortuneName, updated_at })
      .onConflictDoUpdate({ target: userProfiles.user_id, set: { fortune_name: fortuneName, updated_at } })
      .run();
  }
}
