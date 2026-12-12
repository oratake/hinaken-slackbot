import { useState } from "react";
import { DialogTrigger, Form } from "react-aria-components";
import { Pencil, Plus, SlidersHorizontal } from "lucide-react";
import { api, type Setting } from "../api.js";
import { useAsync } from "../lib/useAsync.js";
import { Button } from "../components/ui/Button.js";
import { Dialog } from "../components/ui/Dialog.js";
import { Card, EmptyState, ErrorState, PageHeader, Skeleton, TableSkeleton } from "../components/ui/Display.js";
import { Cell, Column, Row, Table, TableBody, TableHeader } from "../components/ui/Table.js";
import { InfoTip } from "../components/ui/InfoTip.js";
import { TextField } from "../components/ui/TextField.js";
import { toast } from "../components/ui/Toast.js";
import { errorMessage } from "../lib/errors.js";

const NOTIFY_CHANNEL_KEY = "notify_channel_id";

export default function SettingsPage() {
  const { data: settings, error, loading, reload } = useAsync(api.getSettings);
  const [editing, setEditing] = useState<Setting | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  /** 保存して一覧を読み直す。失敗はトーストで知らせ、呼び出し側には例外で返す */
  const save = async (key: string, value: string) => {
    try {
      await api.setSetting(key, value);
      toast.success("保存しました");
      await reload();
    } catch (e) {
      toast.error("保存できませんでした", errorMessage(e));
      throw e;
    }
  };

  const notifySetting = settings?.find((s) => s.key === NOTIFY_CHANNEL_KEY);
  const otherSettings = settings?.filter((s) => s.key !== NOTIFY_CHANNEL_KEY) ?? [];

  if (loading) {
    return (
      <>
        <PageHeader title="通知" />
        <Card className="mb-8 p-6">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="mt-4 h-9 w-full max-w-md" />
        </Card>
        <TableSkeleton />
      </>
    );
  }

  if (error) {
    return (
      <>
        <PageHeader title="通知" />
        <ErrorState message={error.message} onRetry={reload} />
      </>
    );
  }

  return (
    <>
      <PageHeader title="通知" />

      <Card className="mb-10">
        <div className="border-b border-border px-6 py-4">
          <div className="flex items-center gap-1.5">
            <h2 className="font-semibold">通知先チャンネル</h2>
            <InfoTip label="通知先チャンネル">
              チャンネル作成通知・新スタンプ通知の投稿先。チャンネル ID(C... 形式)を指定してください。
            </InfoTip>
          </div>
        </div>
        {/* 保存後に現在値で入力欄を作り直すため key に値を使う */}
        <NotifyChannelForm key={notifySetting?.value ?? ""} current={notifySetting?.value ?? ""} onSave={save} />
      </Card>

      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <h2 className="font-semibold">その他の設定</h2>
          <DialogTrigger>
            <Button size="sm">
              <Plus aria-hidden className="size-4" />
              設定を追加
            </Button>
            <SettingDialog onSave={save} />
          </DialogTrigger>
        </div>

        {otherSettings.length === 0 ? (
          <EmptyState icon={SlidersHorizontal} title="設定はありません" />
        ) : (
          <Table aria-label="その他の設定">
            <TableHeader>
              <Column isRowHeader>キー</Column>
              <Column>値</Column>
              <Column className="w-px">
                <span className="sr-only">操作</span>
              </Column>
            </TableHeader>
            <TableBody items={otherSettings}>
              {(s) => (
                <Row id={s.key}>
                  <Cell className="font-mono text-[13px]">{s.key}</Cell>
                  <Cell className="break-all">{s.value}</Cell>
                  <Cell>
                    <Button variant="ghost" size="icon" aria-label={`${s.key} を編集`} onPress={() => {
                        setEditing(s);
                        setEditOpen(true);
                      }}
                    >
                      <Pencil aria-hidden className="size-4" />
                    </Button>
                  </Cell>
                </Row>
              )}
            </TableBody>
          </Table>
        )}
      </section>

      {editing && (
        // 対象は閉じた後も残し、閉じるアニメーションを最後まで再生させる
        <SettingDialog
          key={editing.key}
          isOpen={editOpen}
          onOpenChange={setEditOpen}
          editing={editing}
          onSave={save}
        />
      )}
    </>
  );
}

function NotifyChannelForm({ current, onSave }: { current: string; onSave: (key: string, value: string) => Promise<void> }) {
  const [value, setValue] = useState(current);
  const [pending, setPending] = useState(false);

  return (
    <Form
      className="flex flex-wrap items-end gap-3 px-6 py-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        try {
          await onSave(NOTIFY_CHANNEL_KEY, value.trim());
        } catch {
          // 通知は onSave 側で済んでいる
        } finally {
          setPending(false);
        }
      }}
    >
      <TextField
        label="チャンネル ID"
        placeholder="C0123456789"
        mono
        value={value}
        onChange={setValue}
        className="w-full max-w-xs"
      />
      <Button type="submit" variant="primary" isPending={pending} isDisabled={value.trim() === current}>
        保存
      </Button>
    </Form>
  );
}

/** 設定の追加(editing なし)と値の編集(editing あり)を兼ねるダイアログ */
function SettingDialog({
  editing,
  onSave,
  isOpen,
  onOpenChange,
}: {
  editing?: Setting;
  onSave: (key: string, value: string) => Promise<void>;
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
}) {
  const [pending, setPending] = useState(false);

  return (
    <Dialog
      title={editing ? "設定を編集" : "設定を追加"}
      description={editing && <span className="font-mono">{editing.key}</span>}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
    >
      {(close) => (
        <Form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const key = editing ? editing.key : String(form.get("key") ?? "").trim();
            const value = String(form.get("value") ?? "");
            if (!key || (!editing && !value)) return;
            setPending(true);
            try {
              await onSave(key, value);
              close();
            } catch {
              // 通知は onSave 側で済んでいる
            } finally {
              setPending(false);
            }
          }}
        >
          {!editing && <TextField name="key" label="キー" mono isRequired autoFocus />}
          <TextField
            name="value"
            label="値"
            defaultValue={editing?.value}
            isRequired={!editing}
            autoFocus={Boolean(editing)}
          />
          <div className="mt-2 flex justify-end gap-2">
            <Button onPress={close} isDisabled={pending}>
              キャンセル
            </Button>
            <Button type="submit" variant="primary" isPending={pending}>
              {editing ? "保存" : "追加"}
            </Button>
          </div>
        </Form>
      )}
    </Dialog>
  );
}
