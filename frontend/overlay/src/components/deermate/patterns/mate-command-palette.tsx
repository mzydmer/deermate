"use client";

import * as React from "react";

import { dmCopy, dmFormat } from "../i18n/copy";
import type { DelegationItem } from "../mate/model";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Kbd,
  StatusBadge,
  Text,
} from "../ui";
import { cn } from "../ui/utils";

type PaletteEntry = {
  id: string;
  group: "action" | "item";
  label: string;
  shortcut?: string;
  status?: DelegationItem["item_state"];
  run: () => void;
};

export function MateCommandPalette({
  zh,
  open,
  items,
  onOpenChange,
  onDelegateText,
  onFocusComposer,
  onOpenNextNeeds,
  onToggleTheme,
  onOpenShortcuts,
  onOpenItem,
}: {
  zh: boolean;
  open: boolean;
  items: DelegationItem[];
  onOpenChange: (open: boolean) => void;
  onDelegateText: (goal: string) => void;
  onFocusComposer: () => void;
  onOpenNextNeeds: () => void;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onOpenItem: (itemId: string) => void;
}) {
  const [query, setQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(0);

  React.useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  const entries = React.useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const actions: PaletteEntry[] = [
      {
        id: "act:delegate",
        group: "action",
        label: dmCopy(zh, "mate.palette.delegate"),
        shortcut: "N",
        run: onFocusComposer,
      },
      {
        id: "act:next",
        group: "action",
        label: dmCopy(zh, "mate.palette.nextNeeds"),
        shortcut: "J",
        run: onOpenNextNeeds,
      },
      {
        id: "act:theme",
        group: "action",
        label: dmCopy(zh, "mate.palette.toggleTheme"),
        run: onToggleTheme,
      },
      {
        id: "act:help",
        group: "action",
        label: dmCopy(zh, "mate.palette.shortcuts"),
        shortcut: "?",
        run: onOpenShortcuts,
      },
    ];
    const itemEntries: PaletteEntry[] = items.map((it) => ({
      id: `item:${it.id}`,
      group: "item",
      label: it.title,
      status: it.item_state,
      run: () => onOpenItem(it.id),
    }));
    const all = [...actions, ...itemEntries];
    if (!q) return all;
    return all.filter((e) => e.label.toLowerCase().includes(q));
  }, [
    items,
    onFocusComposer,
    onOpenItem,
    onOpenNextNeeds,
    onOpenShortcuts,
    onToggleTheme,
    query,
    zh,
  ]);

  React.useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function runEntry(entry?: PaletteEntry) {
    if (entry) {
      onOpenChange(false);
      entry.run();
      return;
    }
    const trimmed = query.trim();
    if (trimmed) {
      onOpenChange(false);
      onDelegateText(trimmed);
    }
  }

  const actions = entries.filter((e) => e.group === "action");
  const itemRows = entries.filter((e) => e.group === "item");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="mate-command-palette"
        className="max-w-xl gap-3 p-4"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{dmCopy(zh, "mate.palette.title")}</DialogTitle>
          <DialogDescription>
            {dmCopy(zh, "mate.palette.placeholder")}
          </DialogDescription>
        </DialogHeader>
        <Input
          autoFocus
          data-testid="mate-palette-input"
          aria-label={dmCopy(zh, "mate.palette.placeholder")}
          placeholder={dmCopy(zh, "mate.palette.placeholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((idx) =>
                entries.length ? (idx + 1) % entries.length : 0,
              );
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((idx) =>
                entries.length
                  ? (idx - 1 + entries.length) % entries.length
                  : 0,
              );
            } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              runEntry(entries[activeIndex]);
            }
          }}
        />
        <div className="grid max-h-80 gap-2 overflow-y-auto">
          {entries.length === 0 ? (
            <div className="grid gap-2 py-4 text-center">
              <Text size="caption" tone="body">
                {dmCopy(zh, "mate.palette.empty")}
              </Text>
              {query.trim() && (
                <div>
                  <Button
                    variant="primary"
                    size="sm"
                    data-testid="mate-palette-delegate-fallback"
                    onClick={() => runEntry(undefined)}
                  >
                    {dmFormat(zh, "mate.palette.delegateQuery", {
                      query: query.trim(),
                    })}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <>
              {actions.length > 0 && (
                <div className="grid gap-1">
                  <Text size="caption" tone="body" className="px-2">
                    {dmCopy(zh, "mate.palette.actions")}
                  </Text>
                  {actions.map((entry) => {
                    const idx = entries.indexOf(entry);
                    return (
                      <Button
                        key={entry.id}
                        variant="ghost"
                        size="sm"
                        type="button"
                        onClick={() => runEntry(entry)}
                        className={cn(
                          "w-full justify-between px-2.5",
                          idx === activeIndex && "bg-canvas-soft-2 text-ink",
                        )}
                      >
                        <span className="truncate">{entry.label}</span>
                        {entry.shortcut && <Kbd>{entry.shortcut}</Kbd>}
                      </Button>
                    );
                  })}
                </div>
              )}
              {itemRows.length > 0 && (
                <div className="grid gap-1">
                  <Text size="caption" tone="body" className="px-2">
                    {dmCopy(zh, "mate.palette.items")}
                  </Text>
                  {itemRows.map((entry) => {
                    const idx = entries.indexOf(entry);
                    return (
                      <Button
                        key={entry.id}
                        variant="ghost"
                        size="sm"
                        type="button"
                        onClick={() => runEntry(entry)}
                        className={cn(
                          "w-full justify-between gap-2 px-2.5",
                          idx === activeIndex && "bg-canvas-soft-2 text-ink",
                        )}
                      >
                        <span className="truncate">{entry.label}</span>
                        {entry.status && (
                          <StatusBadge domain="mate" status={entry.status} />
                        )}
                      </Button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function MateShortcutsDialog({
  zh,
  open,
  onOpenChange,
}: {
  zh: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const rows: { label: string; keys: string }[] = [
    { label: dmCopy(zh, "mate.shortcuts.palette"), keys: "⌘ / Ctrl + K" },
    { label: dmCopy(zh, "mate.shortcuts.composer"), keys: "/ · N" },
    { label: dmCopy(zh, "mate.shortcuts.move"), keys: "J / K" },
    { label: dmCopy(zh, "mate.shortcuts.open"), keys: "Enter" },
    { label: dmCopy(zh, "mate.shortcuts.choose"), keys: "1 / 2" },
    { label: dmCopy(zh, "mate.shortcuts.confirm"), keys: "⌘ / Ctrl + Enter" },
    { label: dmCopy(zh, "mate.shortcuts.close"), keys: "Esc" },
    { label: dmCopy(zh, "mate.shortcuts.help"), keys: "?" },
    {
      label: dmCopy(zh, "mate.shortcuts.noApprove"),
      keys: dmCopy(zh, "mate.shortcuts.noApproveVal"),
    },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="mate-shortcuts-dialog" className="max-w-md">
        <DialogHeader>
          <DialogTitle>{dmCopy(zh, "mate.shortcuts.title")}</DialogTitle>
          <DialogDescription>
            {dmCopy(zh, "mate.shortcuts.desc")}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {rows.map((r) => (
            <div
              key={r.label}
              className="flex items-center justify-between gap-3 border-b border-hairline pb-2 text-body-sm last:border-b-0 last:pb-0"
            >
              <Text tone="ink">{r.label}</Text>
              <Kbd>{r.keys}</Kbd>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
