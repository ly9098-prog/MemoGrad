"use client";

import {
  forwardRef,
  useImperativeHandle,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import {
  useDropzone,
  type Accept,
  type FileRejection,
} from "react-dropzone";
import { cn } from "@/lib/utils";
import styles from "./interaction.module.css";

export type FileDropzoneHandle = {
  open: () => void;
};

export type FileDropzoneState = {
  isDragActive: boolean;
  isDragAccept: boolean;
  isDragReject: boolean;
  open: () => void;
};

export type FileDropzoneRootAttributes = HTMLAttributes<HTMLDivElement> & Record<string, unknown>;

type FileDropzoneProps = Omit<HTMLAttributes<HTMLDivElement>, "children" | "onDrop"> & {
  onFiles: (files: File[]) => void;
  accept?: Accept;
  multiple?: boolean;
  disabled?: boolean;
  maxFiles?: number;
  maxSize?: number;
  noClick?: boolean;
  noPaste?: boolean;
  inputId?: string;
  inputLabel?: string;
  onReject?: (rejections: FileRejection[]) => void;
  rootAttributes?:
    | FileDropzoneRootAttributes
    | ((state: FileDropzoneState) => FileDropzoneRootAttributes);
  children:
    | ReactNode
    | ((state: FileDropzoneState) => ReactNode);
};

export const FileDropzone = forwardRef<FileDropzoneHandle, FileDropzoneProps>(
  function FileDropzone(
    {
      onFiles,
      accept,
      multiple = false,
      disabled = false,
      maxFiles,
      maxSize,
      noClick = true,
      noPaste = true,
      inputId,
      inputLabel,
      onReject,
      rootAttributes,
      className,
      children,
      ...rootProps
    },
    ref,
  ) {
    const {
      getRootProps,
      getInputProps,
      isDragActive,
      isDragAccept,
      isDragReject,
      open,
    } = useDropzone({
      accept,
      multiple,
      disabled,
      maxFiles,
      maxSize,
      noClick,
      noPaste,
      onDrop: (acceptedFiles, rejections) => {
        if (acceptedFiles.length > 0) onFiles(acceptedFiles);
        if (rejections.length > 0) onReject?.(rejections);
      },
    });

    useImperativeHandle(ref, () => ({ open }), [open]);
    const state = { isDragActive, isDragAccept, isDragReject, open };
    const dynamicRootProps = typeof rootAttributes === "function"
      ? rootAttributes(state)
      : rootAttributes;

    return (
      <div
        {...getRootProps({
          "data-slot": "file-dropzone",
          "data-drag-state": disabled ? "disabled" : isDragReject ? "reject" : isDragAccept ? "accept" : isDragActive ? "active" : "idle",
          "aria-disabled": disabled || undefined,
          ...rootProps,
          ...dynamicRootProps,
          className: cn(styles.dropzone, className, dynamicRootProps?.className),
        })}
      >
        <input
          {...getInputProps({
            id: inputId,
            "aria-label": inputLabel,
            className: "sr-only",
          })}
        />
        {typeof children === "function"
          ? children(state)
          : children}
      </div>
    );
  },
);
