import { ToggleRight } from "lucide-react";
import { CATEGORY_LABELS, CATEGORY_ORDER } from "@slackbot/shared";
import { api, type Method } from "../api.js";
import { useAsync } from "../lib/useAsync.js";
import { EmptyState, ErrorState, PageHeader, TableSkeleton } from "../components/ui/Display.js";
import { Switch } from "../components/ui/Switch.js";
import { Cell, Column, Row, Table, TableBody, TableHeader } from "../components/ui/Table.js";
import { toast } from "../components/ui/Toast.js";
import { errorMessage } from "../lib/errors.js";

export default function MethodsPage() {
  const { data: methods, setData, error, loading, reload } = useAsync(api.getMethods);

  // 先に見た目を切り替え、失敗したら元に戻す
  const toggle = async (method: Method, enabled: boolean) => {
    const apply = (value: boolean) =>
      setData((prev) => prev?.map((m) => (m.method_id === method.method_id ? { ...m, enabled: value } : m)));
    apply(enabled);
    try {
      await api.setMethodEnabled(method.method_id, enabled);
    } catch (e) {
      apply(!enabled);
      toast.error("状態を変更できませんでした", errorMessage(e));
    }
  };

  return (
    <>
      <PageHeader title="機能" description="ボットが応答する機能の ON / OFF を切り替えます" />

      {loading ? (
        <TableSkeleton />
      ) : error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : !methods || methods.length === 0 ? (
        <EmptyState icon={ToggleRight} title="機能がありません" />
      ) : (
        // カタログの区分(賭場・ツール・ヘルプ)ごとに表を分ける
        <div className="flex flex-col gap-8">
          {CATEGORY_ORDER.map((category) => {
            const items = methods.filter((m) => m.category === category);
            if (items.length === 0) return null;
            const label = CATEGORY_LABELS[category];
            return (
              <section key={category}>
                <h2 className="mb-3 font-semibold">{label}</h2>
                <Table aria-label={`${label}の機能`}>
                  <TableHeader>
                    <Column isRowHeader>機能</Column>
                    <Column className="w-px">状態</Column>
                  </TableHeader>
                  <TableBody items={items}>
                    {(m) => (
                      <Row id={m.method_id}>
                        <Cell className="font-medium">{m.label}</Cell>
                        <Cell>
                          <Switch
                            isSelected={m.enabled}
                            onChange={(enabled) => void toggle(m, enabled)}
                            aria-label={`${m.label} を有効にする`}
                          >
                            <span className="w-7 text-[13px] text-fg-muted">{m.enabled ? "ON" : "OFF"}</span>
                          </Switch>
                        </Cell>
                      </Row>
                    )}
                  </TableBody>
                </Table>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
