import { useState, type ReactNode } from "react";
import { Dialog as RACDialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { Button } from "./Button.js";
import { InfoTip } from "./InfoTip.js";

interface DialogProps {
  title: string;
  /** 見出しの下に常に出す文(取り消せない操作の説明など、隠してはいけないもの) */
  description?: ReactNode;
  /** 見出し横の ⓘ から読む補足 */
  info?: ReactNode;
  /** 関数で渡すと、ダイアログを閉じる close() を受け取れる */
  children: ReactNode | ((close: () => void) => ReactNode);
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  role?: "dialog" | "alertdialog";
}

/**
 * モーダルダイアログ。DialogTrigger の中に置くか、isOpen / onOpenChange で開閉を制御する。
 * alertdialog は背景クリックで閉じない(誤操作で確認を飛ばさないため)。
 */
export function Dialog({ title, description, info, children, isOpen, onOpenChange, role = "dialog" }: DialogProps) {
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable={role === "dialog"}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 data-[entering]:animate-fade-in data-[exiting]:animate-fade-out"
    >
      <Modal className="w-full max-w-md rounded-card border border-border bg-surface shadow-xl data-[entering]:animate-pop-in data-[exiting]:animate-pop-out">
        <RACDialog role={role} className="p-6 outline-none">
          {({ close }) => (
            <>
              <div className="flex items-center gap-1.5">
                <Heading slot="title" className="text-base font-semibold text-fg">
                  {title}
                </Heading>
                {info && <InfoTip label={title}>{info}</InfoTip>}
              </div>
              {description && <p className="mt-1 text-fg-muted">{description}</p>}
              <div className="mt-5">{typeof children === "function" ? children(close) : children}</div>
            </>
          )}
        </RACDialog>
      </Modal>
    </ModalOverlay>
  );
}

interface ConfirmDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  /** 失敗したときは呼び出し側で通知する。例外を投げてもダイアログは開いたまま */
  onConfirm: () => Promise<void>;
}

/** 削除などの取り消せない操作の確認ダイアログ(window.confirm の置き換え) */
export function ConfirmDialog({ isOpen, onOpenChange, title, description, confirmLabel, onConfirm }: ConfirmDialogProps) {
  const [pending, setPending] = useState(false);
  return (
    <Dialog role="alertdialog" isOpen={isOpen} onOpenChange={onOpenChange} title={title} description={description}>
      {(close) => (
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onPress={close} isDisabled={pending}>
            キャンセル
          </Button>
          <Button
            variant="danger"
            isPending={pending}
            onPress={async () => {
              setPending(true);
              try {
                await onConfirm();
                close();
              } catch {
                // 通知は onConfirm 側の責務
              } finally {
                setPending(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      )}
    </Dialog>
  );
}
