import React from "react";
import AntButton from "antd/es/button";
import Checkbox from "antd/es/checkbox";
import ConfigProvider from "antd/es/config-provider";
import AntInput from "antd/es/input";
import AntSelect from "antd/es/select";
import theme from "antd/es/theme";
import zhCN from "antd/locale/zh_CN";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  SelectHTMLAttributes,
} from "react";

export function UIProvider({ children }: React.PropsWithChildren) {
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: "#50e5c2",
          colorBgContainer: "#10131a",
          colorBgElevated: "#171a21",
          colorBorder: "#353c48",
          colorText: "#eeeff5",
          borderRadius: 8,
          controlHeight: 42,
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
        },
      }}
    >
      {children}
    </ConfigProvider>
  );
}

export function Button({
  type = "submit",
  className = "",
  color: _color,
  buttonType,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  buttonType?: "primary" | "default" | "text" | "link";
}) {
  const classes = className.split(/\s+/);
  const structural = classes.some((name) =>
    [
      "bare",
      "icon",
      "pick",
      "edit",
      "add",
      "chosen",
      "on",
      "mode",
      "active",
    ].includes(name),
  );
  const appearance = buttonType || (structural ? "default" : "primary");
  return (
    <AntButton
      autoInsertSpace={false}
      {...props}
      htmlType={type}
      type={appearance}
      danger={classes.includes("danger")}
      className={[className, appearance === "primary" ? "action-primary" : ""]
        .filter(Boolean)
        .join(" ")}
    />
  );
}

// Keep native FormData, browser validation and existing event contracts across all forms.
// File and colour inputs retain their platform picker.
export function Input({
  size: _size,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  if (
    props.type === "file" ||
    props.type === "color" ||
    props.type === "range" ||
    props.hidden
  )
    return <input {...props} />;
  if (props.type === "checkbox") {
    const { onChange, className, ...rest } = props;
    return (
      <Checkbox
        {...rest}
        className={className}
        onChange={(event) =>
          onChange?.(event as unknown as React.ChangeEvent<HTMLInputElement>)
        }
      />
    );
  }
  return <AntInput {...props} />;
}

export function Select({
  children,
  onChange,
  value,
  defaultValue,
  name,
  required,
  ...props
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "multiple" | "size">) {
  const options = React.Children.toArray(children)
    .filter(React.isValidElement)
    .map((child) => {
      const option =
        child.props as React.OptionHTMLAttributes<HTMLOptionElement>;
      return {
        value: String(option.value ?? ""),
        label: option.children,
        disabled: option.disabled,
      };
    });
  const [selected, setSelected] = React.useState(
    String(defaultValue ?? options[0]?.value ?? ""),
  );
  const current = String(value ?? selected);
  return (
    <>
      <AntSelect
        className={props.className}
        id={props.id}
        aria-label={props["aria-label"]}
        disabled={props.disabled}
        value={current}
        options={options}
        virtual={false}
        onChange={(next) => {
          setSelected(next);
          onChange?.({
            target: { value: next },
            currentTarget: { value: next },
          } as React.ChangeEvent<HTMLSelectElement>);
        }}
        getPopupContainer={(trigger) =>
          trigger.closest(".ant-modal-content, .card, .shell") || document.body
        }
        style={{ width: "100%", ...props.style }}
      />
      {name && <input type="hidden" name={name} value={current} />}
      {required && !current && (
        <input
          className="select-required"
          tabIndex={-1}
          required
          value=""
          readOnly
          aria-hidden="true"
        />
      )}
    </>
  );
}

export const TextArea = AntInput.TextArea;
