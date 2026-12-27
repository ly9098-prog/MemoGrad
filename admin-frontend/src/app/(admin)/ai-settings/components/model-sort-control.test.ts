import { type KeyboardEvent, type ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { ModelSortControl } from "./model-sort-control";

vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useRef: (current: unknown) => ({ current }),
  useState: (initial: unknown) => [initial, vi.fn()],
  useEffect: () => undefined,
}));

function handle(isDragging: boolean) {
  const onMove = vi.fn();
  const sensorKeyDown = vi.fn();
  const view = ModelSortControl({
    modelId: 1, name: "Model A", first: false, last: false, isDragging,
    onMove, dragHandleRef: vi.fn(),
    dragAttributes: {
      role: "button", tabIndex: 0, "aria-disabled": false,
      "aria-pressed": isDragging, "aria-roledescription": "sortable",
      "aria-describedby": "sort-help",
    },
    dragListeners: { onKeyDown: sensorKeyDown },
  });
  const button = view.props.children[0] as ReactElement<{
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  }>;
  return { onMove, sensorKeyDown, keyDown: button.props.onKeyDown };
}

describe("model sort keyboard controls", () => {
  it.each(["ArrowUp", "ArrowDown", "Escape", " "])(
    "leaves %s to the sensor during dragging without saving a shortcut move",
    (key) => {
      const control = handle(true);
      const event = { key, preventDefault: vi.fn() } as unknown as KeyboardEvent<HTMLButtonElement>;
      control.keyDown(event);
      expect(control.sensorKeyDown).toHaveBeenCalledExactlyOnceWith(event);
      expect(control.onMove).not.toHaveBeenCalled();
      expect(event.preventDefault).not.toHaveBeenCalled();
    },
  );

  it.each([["ArrowUp", -1], ["ArrowDown", 1]] as const)(
    "preserves the immediate %s shortcut outside dragging",
    (key, direction) => {
      const control = handle(false);
      const event = { key, preventDefault: vi.fn() } as unknown as KeyboardEvent<HTMLButtonElement>;
      control.keyDown(event);
      expect(control.onMove).toHaveBeenCalledExactlyOnceWith(direction);
      expect(event.preventDefault).toHaveBeenCalledOnce();
    },
  );
});
