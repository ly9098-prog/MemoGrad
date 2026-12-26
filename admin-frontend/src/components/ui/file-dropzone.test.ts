import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FileDropzone } from "./file-dropzone";

type DropzoneOptions = {
  accept?: unknown;
  multiple?: boolean;
  disabled?: boolean;
  noClick?: boolean;
  noPaste?: boolean;
  maxSize?: number;
  onDrop?: (accepted: File[], rejected: unknown[]) => void;
};

const h = vi.hoisted(() => ({
  options: null as DropzoneOptions | null,
  open: vi.fn(),
}));

vi.mock("react-dropzone", () => ({
  useDropzone: (options: DropzoneOptions) => {
    h.options = options;
    return {
      getRootProps: (props: Record<string, unknown>) => ({
        ...props,
        "data-dropzone-root": "true",
      }),
      getInputProps: (props: Record<string, unknown>) => ({
        ...props,
        "data-dropzone-input": "true",
      }),
      isDragActive: true,
      isDragAccept: true,
      isDragReject: false,
      open: h.open,
    };
  },
}));

beforeEach(() => {
  h.options = null;
  h.open.mockReset();
});

describe("FileDropzone", () => {
  it("forwards drag-and-drop options, input accessibility and root state", () => {
    const onFiles = vi.fn();
    const accept = {
      "image/png": [".png"],
      "image/webp": [".webp"],
    };
    const html = renderToStaticMarkup(
      // eslint-disable-next-line react/no-children-prop -- createElement needs a render-prop child.
      createElement(FileDropzone, {
        accept,
        multiple: true,
        maxSize: 5 * 1024 * 1024,
        inputId: "asset-upload",
        inputLabel: "选择图片",
        onFiles,
        rootAttributes: (state) => ({
          "data-active": state.isDragActive ? "true" : undefined,
        }),
        children: ({ isDragActive }) => createElement(
          "span",
          null,
          isDragActive ? "释放以导入" : "等待文件",
        ),
      }),
    );

    expect(h.options).toMatchObject({
      accept,
      multiple: true,
      maxSize: 5 * 1024 * 1024,
      disabled: false,
      noClick: true,
      noPaste: true,
    });
    expect(html).toContain('data-dropzone-root="true"');
    expect(html).toContain('data-active="true"');
    expect(html).toContain('data-drag-state="accept"');
    expect(html).toContain('data-dropzone-input="true"');
    expect(html).toContain('id="asset-upload"');
    expect(html).toContain('aria-label="选择图片"');
    expect(html).toContain("释放以导入");

    const accepted = [{ name: "sample.png" } as File];
    h.options?.onDrop?.(accepted, []);
    expect(onFiles).toHaveBeenCalledExactlyOnceWith(accepted);
  });

  it("reports rejected files without starting an upload", () => {
    const onFiles = vi.fn();
    const onReject = vi.fn();
    // eslint-disable-next-line react/no-children-prop -- The required render-prop union needs children in the typed props object.
    renderToStaticMarkup(createElement(FileDropzone, { onFiles, onReject, disabled: true, children: "上传" }));
    const rejected = [{ file: { name: "bad.exe" }, errors: [{ code: "file-invalid-type" }] }];
    h.options?.onDrop?.([], rejected);
    expect(onFiles).not.toHaveBeenCalled();
    expect(onReject).toHaveBeenCalledExactlyOnceWith(rejected);
    expect(h.options?.disabled).toBe(true);
  });
});
