import { formatBalance } from "../lib/format.js";

/** 軍資金のうち、ブラックジャックの卓に保留中の額(保留がなければ何も出さない)。 */
export function PendingNote({ pending }: { pending: number }) {
  if (pending <= 0) return null;
  return <div className="text-xs font-normal text-fg-muted">うち BJ の卓に {formatBalance(pending)}</div>;
}
