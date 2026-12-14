import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChannelRepository, ChinchiroHistoryRepository, MethodRepository, UserBalanceRepository, chinchiroRewards } from "@slackbot/db";
import { setupTestDb, type TestDb } from "../../testing/db.js";
import { registerGameActions } from "../../slack/actions.js";
import { chinchiroMethod, REPLAY } from "./chinchiro.js";
import { findOmikuji } from "./chinchiroOmikuji.js";
import { newPlayer, playRound } from "./chinchiroRound.js";
import { currentEvent, playRaid, updateEvents, type Room } from "./chinchiroEvents.js";

afterEach(() => vi.restoreAllMocks());

it.each([[.449,1], [.45,2], [.76,3], [.86,4], [.95,5]])("復活抽選 %s → ★%s", (roll, stars) => {
  vi.spyOn(Math,"random").mockReturnValue(0); // 親ピンゾロ
  const rng = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(roll);
  const round = playRound(newPlayer("today",-1),undefined,false,undefined,rng);
  expect(round.stars).toBe(stars);
  expect(round.revived).toBe(stars>=3);
  expect(round.result.multiplier).toBe(stars===5 ? 30 : stars===4 ? 10 : 5);
  expect(round.dice).toBe(stars===5 ? 3 : stars===3 ? 1 : 0);
});

it("裏覚醒の初勝利は1回だけ。継続は覚醒の次から7戦", () => {
  vi.spyOn(Math,"random");
  const state = newPlayer("today",0);
  state.progress = 12;
  function win() {
    vi.mocked(Math.random).mockReset().mockReturnValueOnce(0).mockReturnValueOnce(.2).mockReturnValueOnce(.4);
    return playRound(state,findOmikuji("tada"),false,undefined,()=>.01);
  }
  expect(win().hidden).toBe(true);
  expect(state.left).toBe(7);
  expect(win().lines.join("")).toContain("覚醒初勝利");
  expect(win().lines.join("")).not.toContain("覚醒初勝利");
  for(let i=0;i<5;i++) win();
  expect(state.left).toBe(0);
  expect(win().awakened).toBe(false);
});

it("神域は個人別の回数制限と時間延長を適用する", () => {
  const room: Room = {games:0};
  const trigger = (time: number) => updateEvents(room,time,currentEvent(room,"U",time),
    {kind:"pinzoro",value:1,label:"ピンゾロ"},0,false,false,false,()=>0);
  trigger(0);
  trigger(1);
  expect(room.domain?.end).toBe(420000);
  for(let i=0;i<4;i++) expect(currentEvent(room,"U",2)).toBe("神域");
  expect(currentEvent(room,"U",3)).toBeUndefined();
  expect(currentEvent(room,"V",3)).toBe("神域");
  expect(currentEvent(room,"V",420000)).toBeUndefined();
});

describe("チンチロの精算", () => {
  let testDb: TestDb;
  beforeEach(()=> { testDb=setupTestDb(); });
  afterEach(()=>testDb.sqlite.close());

  it("神の介入の演出中に再送されても1戦だけ精算し、同じ投稿を更新する", async () => {
    const {db}=testDb;
    vi.useFakeTimers();
    try {
      vi.spyOn(Math,"random").mockReturnValue(.99)
        .mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValueOnce(0)
        .mockReturnValueOnce(0).mockReturnValueOnce(.99)
        .mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValueOnce(0);
      const chat={postMessage:vi.fn().mockResolvedValue({ts:"123"}),update:vi.fn()};
      const ctx={db,client:{chat} as never,event:{type:"message",user:"U",channel:"C",event_id:"Ev1"}};
      const first=chinchiroMethod.execute("チンチロ: $1",ctx);
      await chinchiroMethod.execute("チンチロ: $1",ctx);
      await vi.advanceTimersByTimeAsync(1600);
      await first;
      expect(chat.update).toHaveBeenCalledTimes(1);
      expect(chat.update.mock.calls[0][0].text).toContain("神の介入");
      expect(new UserBalanceRepository(db).get("U")).toBe(60);
      expect(new ChinchiroHistoryRepository(db).listByUser("U")).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });

  it("討伐報酬は全参加者に加算。同日別チャンネルは対象外、翌日は再度受取可", () => {
    const {db}=testDb;
    const balances=new UserBalanceRepository(db);
    function battle(channel:string,date:string) {
      const room:Room={games:149};
      const play=(user:string,hit:number)=>playRaid(db,room,channel,user,date,0,hit,false,()=>0);
      play("A",0);
      play("A",70);
      play("B",30);
      expect(room.raid).toBeUndefined();
    }
    battle("C","day1");
    battle("D","day1");
    expect(balances.get("A")).toBe(19);
    expect(balances.get("B")).toBe(16);
    battle("C","day2");
    expect(db.select().from(chinchiroRewards).all()).toHaveLength(4);
    expect(balances.get("B")).toBe(22);
  });

  it("結果ボタンから同額で本人だけが再戦。連打・残高不足・無効化では精算しない", async () => {
    const {db}=testDb;
    const methods=new MethodRepository(db);
    const balances=new UserBalanceRepository(db);
    new ChannelRepository(db).upsert("C","test");
    methods.setEnabled("chinchiro",true);
    const client={chat:{postMessage:vi.fn(),postEphemeral:vi.fn()}};
    const action=vi.fn();
    registerGameActions({action} as never,db);
    const handler=action.mock.calls.find(([id])=>id===REPLAY)![1];
    vi.spyOn(Math,"random").mockReturnValue(.99);
    await chinchiroMethod.execute("チンチロ: $2",{db,client:client as never,event:{type:"message",user:"U",channel:"C"}});
    const button=client.chat.postMessage.mock.calls[0][0].blocks[1].elements[0];
    expect(button.action_id).toBe(REPLAY);
    const click=(user:string)=>handler({ack:vi.fn(),client,body:{
      type:"block_actions",user:{id:user},channel:{id:"C"},actions:[button],
    }});
    await click("V");
    balances.set("U",1);
    await click("U");
    balances.set("U",20);
    methods.setEnabled("chinchiro",false);
    await click("U");
    expect(client.chat.postMessage).toHaveBeenCalledTimes(1);
    methods.setEnabled("chinchiro",true);
    await Promise.all([click("U"),click("U")]);
    expect(new ChinchiroHistoryRepository(db).listByUser("U").map(row=>row.bet)).toEqual([2,2]);
    expect(balances.get("U")).toBe(14);
    expect(client.chat.postMessage).toHaveBeenCalledTimes(2);
  });
});
