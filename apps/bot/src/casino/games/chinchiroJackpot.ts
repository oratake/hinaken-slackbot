/**
 * 賽の神社の賽銭箱(ジャックポット)。
 *
 * - 引き直しの賽銭は全額、子が負けた額は 5% が賽銭箱に貯まる。$1 未満の端数はセントで繰り越す。
 * - 子がピンゾロで勝ったら「神の賽」を 1 つ振り、1 が出たら賽銭箱を受け取る(約 1/1,000 勝負)。
 * - 受け取れるのは賭け金の 100 倍まで(残りは賽銭箱に残る)。$1 だけ賭けて総取りされないようにするため。
 * - 賽銭箱が $20 に満たないときは、神社が足して $20 にする。
 */
import type { ChinchiroJackpotState } from "@slackbot/db";

/** 子が負けた額のうち、賽銭箱に入る割合(%)。 */
export const JACKPOT_CONTRIBUTION_PERCENT = 5;
/** 当たったときの最低保証額。 */
export const JACKPOT_MINIMUM = 20;
/** 受け取れる上限(賭け金の何倍か)。 */
export const JACKPOT_BET_CAP = 100;
/** 神の賽でこの目が出たら当たり。 */
export const JACKPOT_DIE_FACE = 1;

/** 子が loss ドル負けたときの積み立て。端数はセントで繰り越す。 */
export function contribute(state: ChinchiroJackpotState, loss: number): ChinchiroJackpotState {
  if (loss <= 0) return state;
  const cents = state.carry_cents + loss * JACKPOT_CONTRIBUTION_PERCENT;
  return { ...state, pool: state.pool + Math.floor(cents / 100), carry_cents: cents % 100 };
}

/** 引き直しの賽銭を賽銭箱に入れる。 */
export function addOffering(state: ChinchiroJackpotState, amount: number): ChinchiroJackpotState {
  return { ...state, pool: state.pool + amount };
}

/** 賭け金 bet で当たったときに受け取る額と、払い出し後の賽銭箱の額。 */
export function jackpotPayout(pool: number, bet: number): { payout: number; poolAfter: number } {
  const payout = Math.min(Math.max(pool, JACKPOT_MINIMUM), bet * JACKPOT_BET_CAP);
  return { payout, poolAfter: Math.max(0, pool - payout) };
}
