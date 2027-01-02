import { smsAvailable } from "@/modules/notifications";
import { type ActorContext, actingUser, authorize } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { Conflict } from "@/platform/problem";

import { selectCodeSettings } from "../db/two-factor";

/** Where the acting user's sign-in codes can go (ADR-069), for their profile. */
export interface MyCodeSettings {
  /** The role requires a code at sign-in. */
  required: boolean;
  /** The phone an admin entered: the sign-in page can send a code there. */
  phone: string | null;
  /** An sms.md account is saved, so codes can go by SMS. */
  smsAvailable: boolean;
}

export async function getMyCodeSettings(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<MyCodeSettings> {
  authorize(ctx, "identity.self.manage");
  const settings = await selectCodeSettings(db, actingUser(ctx, "identity.self.manage"));
  if (!settings) throw new Conflict("user_inactive");
  return { ...settings, smsAvailable: await smsAvailable(db) };
}
