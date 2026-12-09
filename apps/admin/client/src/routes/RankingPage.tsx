import { useEffect, useState } from "react";
import { api, type RankingEntry } from "../api.js";

const RANK_STYLES: Record<number, string> = {
  1: "text-yellow-500",
  2: "text-gray-400",
  3: "text-amber-700",
};

function formatBalance(n: number): string {
  return `$${n.toLocaleString("en-US")}`;
}

export default function RankingPage() {
  const [entries, setEntries] = useState<RankingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getRanking()
      .then(setEntries)
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <h2 className="text-xl font-semibold mb-4">長者番付</h2>
      <p className="text-sm text-gray-500 mb-4">
        博打を行ったことのあるユーザーの軍資金一覧(軍資金の降順)
      </p>
      {error && <p className="text-red-600 mb-4">{error}</p>}
      {loading ? (
        <p>読み込み中...</p>
      ) : entries.length === 0 ? (
        <p className="text-gray-500">まだ軍資金を持つユーザーがいません。</p>
      ) : (
        <table className="w-full bg-white shadow rounded">
          <thead>
            <tr className="border-b">
              <th className="text-left p-2">順位</th>
              <th className="text-left p-2">アイコン</th>
              <th className="text-left p-2">ユーザー名</th>
              <th className="text-left p-2">ユーザーID</th>
              <th className="text-right p-2">軍資金</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.user_id} className="border-b">
                <td className={`p-2 font-semibold ${RANK_STYLES[e.rank] ?? ""}`}>{e.rank}位</td>
                <td className="p-2">
                  {e.avatar_url ? (
                    <img src={e.avatar_url} alt="" className="w-8 h-8 rounded-full" />
                  ) : (
                    <span className="inline-flex w-8 h-8 rounded-full bg-gray-200 text-gray-500 items-center justify-center text-sm">
                      ?
                    </span>
                  )}
                </td>
                <td className="p-2">{e.name ?? "(不明)"}</td>
                <td className="p-2 font-mono text-sm">{e.user_id}</td>
                <td className="p-2 text-right font-semibold">{formatBalance(e.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}