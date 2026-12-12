import { useState } from "react";
import { DialogTrigger, Form } from "react-aria-components";
import { Hash, Plus, Trash2 } from "lucide-react";
import { api, type Channel } from "../api.js";
import { useAsync } from "../lib/useAsync.js";
import { Button } from "../components/ui/Button.js";
import { ConfirmDialog, Dialog } from "../components/ui/Dialog.js";
import { EmptyState, ErrorState, PageHeader, TableSkeleton } from "../components/ui/Display.js";
import { Switch } from "../components/ui/Switch.js";
import { Cell, Column, Row, Table, TableBody, TableHeader } from "../components/ui/Table.js";
import { TextField } from "../components/ui/TextField.js";
import { toast } from "../components/ui/Toast.js";
import { errorMessage } from "../lib/errors.js";

export default function ChannelsPage() {
  const { data: channels, setData, error, loading, reload } = useAsync(api.getChannels);
  // 対象は閉じた後も残し、閉じるアニメーションの間も説明文を表示し続ける
  const [deleting, setDeleting] = useState<Channel | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  // 先に見た目を切り替え、失敗したら元に戻す
  const toggle = async (channel: Channel, enabled: boolean) => {
    const apply = (value: boolean) =>
      setData((prev) => prev?.map((c) => (c.channel_id === channel.channel_id ? { ...c, enabled: value } : c)));
    apply(enabled);
    try {
      await api.setChannelEnabled(channel.channel_id, enabled);
    } catch (e) {
      apply(!enabled);
      toast.error("監視状態を変更できませんでした", errorMessage(e));
    }
  };

  const remove = async (channel: Channel) => {
    try {
      await api.deleteChannel(channel.channel_id);
      toast.success(`#${channel.channel_name} を削除しました`);
      await reload();
    } catch (e) {
      toast.error("削除できませんでした", errorMessage(e));
      throw e;
    }
  };

  const addButton = (
    <DialogTrigger>
      <Button variant="primary">
        <Plus aria-hidden className="size-4" />
        チャンネルを追加
      </Button>
      <AddChannelDialog onAdded={reload} />
    </DialogTrigger>
  );

  return (
    <>
      <PageHeader
        title="チャンネル"
        info="ボットが監視するチャンネルを管理します"
        actions={channels && channels.length > 0 ? addButton : undefined}
      />

      {loading ? (
        <TableSkeleton />
      ) : error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : !channels || channels.length === 0 ? (
        <EmptyState
          icon={Hash}
          title="登録されたチャンネルはありません"
          description="チャンネルを追加すると、ボットがそのチャンネルを監視します"
          action={addButton}
        />
      ) : (
        <Table aria-label="チャンネル一覧">
          <TableHeader>
            <Column isRowHeader>チャンネル</Column>
            <Column className="max-sm:hidden">ID</Column>
            <Column>監視</Column>
            <Column className="w-px">
              <span className="sr-only">操作</span>
            </Column>
          </TableHeader>
          <TableBody items={channels}>
            {(ch) => (
              <Row id={ch.channel_id}>
                <Cell>
                  <div className="font-medium">#{ch.channel_name}</div>
                  <div className="font-mono text-xs text-fg-muted sm:hidden">{ch.channel_id}</div>
                </Cell>
                <Cell className="font-mono text-[13px] text-fg-muted max-sm:hidden">{ch.channel_id}</Cell>
                <Cell>
                  <Switch
                    isSelected={ch.enabled}
                    onChange={(enabled) => void toggle(ch, enabled)}
                    aria-label={`#${ch.channel_name} を監視する`}
                  >
                    <span className="text-[13px] text-fg-muted">{ch.enabled ? "ON" : "OFF"}</span>
                  </Switch>
                </Cell>
                <Cell>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`#${ch.channel_name} を削除`}
                    onPress={() => {
                      setDeleting(ch);
                      setDeleteOpen(true);
                    }}
                    className="data-[hovered]:bg-danger-soft data-[hovered]:text-danger"
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </Button>
                </Cell>
              </Row>
            )}
          </TableBody>
        </Table>
      )}

      <ConfirmDialog
        isOpen={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="チャンネルを削除しますか？"
        description={
          deleting && (
            <>
              <span className="font-medium text-fg">#{deleting.channel_name}</span>{" "}
              の登録を削除します。この操作は取り消せません。
            </>
          )
        }
        confirmLabel="削除する"
        onConfirm={() => (deleting ? remove(deleting) : Promise.resolve())}
      />
    </>
  );
}

function AddChannelDialog({ onAdded }: { onAdded: () => Promise<void> }) {
  const [pending, setPending] = useState(false);

  return (
    <Dialog title="チャンネルを追加" info="追加したチャンネルは監視 ON の状態で登録されます">
      {(close) => (
        <Form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const channel_id = String(form.get("channel_id") ?? "").trim();
            const channel_name = String(form.get("channel_name") ?? "").trim();
            if (!channel_id || !channel_name) return;
            setPending(true);
            try {
              await api.upsertChannel({ channel_id, channel_name, enabled: true });
              toast.success(`#${channel_name} を追加しました`);
              close();
              await onAdded();
            } catch (err) {
              toast.error("追加できませんでした", errorMessage(err));
            } finally {
              setPending(false);
            }
          }}
        >
          <TextField
            name="channel_id"
            label="チャンネル ID"
            placeholder="C123456789"
            info="Slack のチャンネル詳細の一番下に表示される ID"
            mono
            isRequired
            autoFocus
          />
          <TextField name="channel_name" label="チャンネル名" placeholder="general" isRequired />
          <div className="mt-2 flex justify-end gap-2">
            <Button onPress={close} isDisabled={pending}>
              キャンセル
            </Button>
            <Button type="submit" variant="primary" isPending={pending}>
              追加
            </Button>
          </div>
        </Form>
      )}
    </Dialog>
  );
}
