import {
  FieldError,
  Input,
  Label,
  Text,
  TextField as RACTextField,
  composeRenderProps,
  type TextFieldProps as RACTextFieldProps,
} from "react-aria-components";
import { twMerge } from "tailwind-merge";
import { InfoTip } from "./InfoTip.js";

const inputStyles =
  "h-9 w-full rounded-control border border-border bg-surface px-3 text-fg outline-none transition-colors placeholder:text-fg-muted/70 data-[focused]:border-accent data-[focused]:ring-2 data-[focused]:ring-accent/20 data-[invalid]:border-danger max-md:h-11";

export interface TextFieldProps extends RACTextFieldProps {
  label: string;
  /**
   * ラベル横の ⓘ から読む補足。画面には出さないが、読み上げ用に同じ文を
   * 入力欄の説明(aria-describedby)としても付ける。
   */
  info?: string;
  placeholder?: string;
  /** 等幅フォントで表示する(ID の入力など) */
  mono?: boolean;
}

export function TextField({ label, info, placeholder, mono, className, ...props }: TextFieldProps) {
  return (
    <RACTextField
      {...props}
      className={composeRenderProps(className, (cn) => twMerge("flex flex-col gap-1.5", cn))}
    >
      <div className="flex items-center gap-1">
        <Label className="text-[13px] font-medium text-fg">{label}</Label>
        {info && <InfoTip label={label}>{info}</InfoTip>}
      </div>
      <Input placeholder={placeholder} className={twMerge(inputStyles, mono && "font-mono")} />
      {info && (
        <Text slot="description" className="sr-only">
          {info}
        </Text>
      )}
      <FieldError className="text-xs text-danger" />
    </RACTextField>
  );
}
