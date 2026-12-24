"use client";

import {
  AlertTriangle,
  BellPlus,
  CheckCircle2,
  Clock3,
  FileCode2,
  GitBranch,
  PauseCircle,
  RefreshCw,
  ShieldAlert,
  TerminalSquare,
} from "lucide-react";
import * as React from "react";

import { dmCopy, dmFormat } from "../i18n/copy";
import {
  formatDeadlineText,
  type DelegationDecision,
  type DelegationItem,
  type DelegationSource,
} from "../mate/model";
import type { PolicyDecision } from "../policy/model";
import {
  Badge,
  Button,
  Card,
  Disclosure,
  DisclosureTrigger,
  Kbd,
  ScrollArea,
  Text,
} from "../ui";

function SourceKindBadge({
  zh,
  source,
}: {
  zh: boolean;
  source: DelegationSource;
}) {
  const labelKey =
    source.kind === "external"
      ? "mate.deliver.source.external"
      : source.kind === "command"
        ? "mate.deliver.source.command"
        : "mate.deliver.source.repo";
  return <Badge variant="default">{dmCopy(zh, labelKey)}</Badge>;
}

export function MateDecisionActionCard({
  zh,
  decision,
  timezone,
  canMutate,
  quarantined,
  busy,
  onChoose,
  onHold,
  onUpdateDeadline,
}: {
  zh: boolean;
  decision: DelegationDecision;
  timezone: string;
  canMutate: boolean;
  quarantined: boolean;
  busy: boolean;
  onChoose: (choiceKey: string) => void;
  onHold: () => void;
  onUpdateDeadline: (timeoutSec: number) => void;
}) {
  const locked = busy || quarantined || !canMutate;
  const eligible =
    decision.kind === "choice" &&
    decision.allow_default_continue &&
    !decision.user_held &&
    decision.deadline_at > 0 &&
    !decision.quiet_paused;
  const deadlineInfo = eligible
    ? formatDeadlineText(decision.deadline_at, timezone, zh)
    : null;
  const recLabel =
    decision.options.find((o) => o.key === decision.recommended_key)?.label ??
    decision.recommended_key ??
    "";

  return (
    <Card
      variant="compact"
      data-testid="mate-decision-action-card"
      className="grid gap-3 border-hairline bg-warning-soft"
    >
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="warning">{dmCopy(zh, "mate.decision.heading")}</Badge>
          {decision.quiet_paused && (
            <Badge variant="info">
              <PauseCircle className="size-3.5" aria-hidden="true" />
              {dmCopy(zh, "mate.reason.decide")}
            </Badge>
          )}
        </div>
        <Text size="sm" tone="ink" className="font-medium">
          {decision.title}
        </Text>
        {decision.prompt && (
          <Text size="caption" tone="body">
            {decision.prompt}
          </Text>
        )}
      </div>

      {/* Default-continue status (Go-computed; NO countdown when ineligible or user-held) */}
      {decision.quiet_paused ? (
        <div
          data-testid="mate-decision-quiet-note"
          className="flex items-start gap-2 rounded-ds-md border border-hairline bg-canvas p-2.5"
        >
          <PauseCircle
            className="mt-0.5 size-4 shrink-0 text-ink"
            aria-hidden="true"
          />
          <Text size="caption" tone="ink">
            {dmCopy(zh, "mate.decision.quietPaused")}
          </Text>
        </div>
      ) : eligible && deadlineInfo ? (
        <div
          data-testid="mate-decision-countdown"
          className="flex items-start gap-2 rounded-ds-md border border-hairline bg-canvas p-2.5"
        >
          <Clock3
            className="mt-0.5 size-4 shrink-0 text-ink"
            aria-hidden="true"
          />
          <Text size="caption" tone="ink">
            {dmFormat(zh, "mate.decision.defaultContinue", {
              clock: deadlineInfo.clockText,
              choice: recLabel,
              remaining: deadlineInfo.remainingText,
            })}
          </Text>
        </div>
      ) : (
        <div
          data-testid="mate-decision-no-default"
          className="flex items-start gap-2 rounded-ds-md border border-hairline bg-canvas p-2.5"
        >
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0 text-ink"
            aria-hidden="true"
          />
          <Text size="caption" tone="ink">
            {dmCopy(zh, "mate.decision.noDefault")}
          </Text>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {decision.options.map((opt, idx) => {
          const isRec =
            Boolean(decision.recommended_key) &&
            opt.key === decision.recommended_key;
          return (
            <Button
              key={opt.key}
              variant={isRec ? "primary" : "secondary"}
              size="sm"
              type="button"
              disabled={locked}
              data-testid={`mate-decision-option-${opt.key}`}
              onClick={() => onChoose(opt.key)}
              className="max-[600px]:min-h-ds-touch max-[600px]:min-w-ds-touch"
            >
              <span>
                {dmFormat(zh, "mate.decision.pickOption", { key: opt.key })} ·{" "}
                {opt.label}
              </span>
              {isRec && (
                <Badge variant="default">
                  {dmCopy(zh, "mate.decision.recommended")}
                </Badge>
              )}
              {(idx === 0 || idx === 1) && (
                <span className="hidden min-[600px]:inline-flex">
                  <Kbd>{idx + 1}</Kbd>
                </span>
              )}
            </Button>
          );
        })}
      </div>

      {decision.kind === "choice" &&
        decision.allow_default_continue &&
        !decision.user_held && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={locked}
              data-testid="mate-decision-hold"
              onClick={onHold}
              className="max-[600px]:min-h-ds-touch max-[600px]:min-w-ds-touch"
            >
              {dmCopy(zh, "mate.decision.hold")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={locked}
              data-testid="mate-decision-extend-30m"
              onClick={() => onUpdateDeadline(1800)}
              className="max-[600px]:min-h-ds-touch max-[600px]:min-w-ds-touch"
            >
              {dmCopy(zh, "mate.decision.extend30m")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={locked}
              data-testid="mate-decision-extend-2h"
              onClick={() => onUpdateDeadline(7200)}
              className="max-[600px]:min-h-ds-touch max-[600px]:min-w-ds-touch"
            >
              {dmCopy(zh, "mate.decision.extend2h")}
            </Button>
          </div>
        )}
    </Card>
  );
}

export function MateDecisionDeliverable({
  zh,
  item,
  canMutate,
  busy,
  onSwitchChoice,
  onRemindNextWeek,
  onAdopt,
  onRevise,
}: {
  zh: boolean;
  item: DelegationItem;
  canMutate: boolean;
  busy: boolean;
  onSwitchChoice: (decId: string, choiceKey: string) => void;
  onRemindNextWeek: () => void;
  onAdopt: () => void;
  onRevise: () => void;
}) {
  const locked = busy || item.quarantined || !canMutate;
  const del = item.delivery;
  const choiceDecision = item.decisions.find((d) => d.kind === "choice");
  const altOption = choiceDecision?.options.find(
    (o) => o.key !== (del.defaulted_choice ?? choiceDecision.chosen_key),
  );
  const confKey =
    del.confidence === "high"
      ? "mate.deliver.confidence.high"
      : del.confidence === "low"
        ? "mate.deliver.confidence.low"
        : del.confidence === "medium"
          ? "mate.deliver.confidence.medium"
          : null;
  const sources = del.sources ?? [];
  const divergences = del.divergences ?? [];
  const unknowns = del.unknowns ?? [];
  const priors = del.prior_deliverables ?? [];

  return (
    <section
      data-testid="mate-decision-deliverable"
      className="grid gap-3 rounded-ds-lg border border-hairline bg-canvas p-4"
    >
      {del.defaulted_without_confirmation && (
        <div
          data-testid="mate-defaulted-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-ds-md border border-hairline bg-warning-soft p-3"
        >
          <Text size="sm" tone="ink" className="font-medium">
            {dmFormat(zh, "mate.deliver.defaultBanner", {
              choice: del.defaulted_choice ?? "",
            })}
          </Text>
          {choiceDecision && altOption && (
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={locked}
              data-testid="mate-deliver-switch-choice"
              onClick={() => onSwitchChoice(choiceDecision.id, altOption.key)}
              className="max-[600px]:min-h-ds-touch max-[600px]:min-w-ds-touch"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              {dmFormat(zh, "mate.deliver.switchTo", { choice: altOption.key })}
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Text size="caption" tone="ink" className="font-medium">
            {dmCopy(zh, "mate.deliver.conclusion")}
          </Text>
          {confKey && <Badge variant="info">{dmCopy(zh, confKey)}</Badge>}
          {Boolean(del.adopted_at) && (
            <Badge variant="success">
              {dmCopy(zh, "mate.deliver.adoptedTag")}
            </Badge>
          )}
        </div>
        {del.conclusion && (
          <Text size="sm" tone="ink" className="font-medium">
            {del.conclusion}
          </Text>
        )}
        {del.reasons && del.reasons.length > 0 && (
          <ol className="grid gap-1.5 pl-4 text-body-sm text-body list-decimal">
            {del.reasons.slice(0, 5).map((reason, idx) => (
              <li key={idx}>{reason}</li>
            ))}
          </ol>
        )}
      </div>

      <div className="grid gap-2 border-t border-hairline pt-3">
        <Text size="caption" tone="ink" className="font-medium">
          {dmCopy(zh, "mate.deliver.sources")}
        </Text>
        {sources.length === 0 ? (
          <Text size="caption" tone="body">
            {dmCopy(zh, "mate.deliver.noSources")}
          </Text>
        ) : (
          <ul className="grid gap-2">
            {sources.map((src, idx) => {
              const isExternal =
                src.kind === "external" || src.untrusted_reference;
              return (
                <li
                  key={idx}
                  data-testid={`mate-source-${src.kind}`}
                  className="flex flex-wrap items-center gap-2 rounded-ds-md border border-hairline bg-canvas-soft p-2.5"
                >
                  <SourceKindBadge zh={zh} source={src} />
                  <Text size="caption" tone="ink" className="font-medium">
                    {src.label}
                  </Text>
                  {src.ref && (
                    <Text
                      size="caption"
                      tone="body"
                      className="font-mono break-all"
                    >
                      {src.ref}
                    </Text>
                  )}
                  {src.kind === "command" && src.exit_code !== undefined && (
                    <Badge
                      variant={src.exit_code === 0 ? "success" : "danger"}
                    >
                      {dmFormat(zh, "mate.deliver.exitCode", {
                        code: src.exit_code,
                      })}
                    </Badge>
                  )}
                  {isExternal && (
                    <Badge variant="warning">
                      <ShieldAlert className="size-3.5" aria-hidden="true" />
                      {dmCopy(zh, "mate.deliver.externalHint")}
                    </Badge>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {(divergences.length > 0 || unknowns.length > 0) && (
        <div
          data-testid="mate-deliver-divergences"
          className="grid gap-2 border-t border-hairline pt-3"
        >
          <Text size="caption" tone="ink" className="font-medium">
            {dmCopy(zh, "mate.deliver.divergences")}
          </Text>
          {divergences.map((div, idx) => (
            <div
              key={idx}
              className="grid gap-1 rounded-ds-md border border-hairline bg-canvas-soft p-2.5"
            >
              <Text size="caption" tone="ink">
                {div.summary}
              </Text>
              {div.agents.length > 0 && (
                <Text size="caption" tone="body">
                  {dmFormat(zh, "mate.deliver.divergenceFrom", {
                    agents: div.agents.join(" / "),
                  })}
                </Text>
              )}
            </div>
          ))}
          {unknowns.length > 0 && (
            <div className="grid gap-1">
              <Text size="caption" tone="body" className="font-medium">
                {dmCopy(zh, "mate.deliver.unknowns")}
              </Text>
              <ul className="grid gap-1 pl-4 text-caption text-body list-disc">
                {unknowns.map((u, idx) => (
                  <li key={idx}>{u}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {priors.length > 0 && (
        <Disclosure data-testid="mate-prior-deliverables">
          <DisclosureTrigger>
            {dmFormat(zh, "mate.deliver.priorTitle", { count: priors.length })}
          </DisclosureTrigger>
          <div className="grid gap-2">
            {priors.map((snap) => (
              <div
                key={snap.version}
                className="grid gap-1 rounded-ds-md border border-hairline bg-canvas-soft p-3"
              >
                <Text size="caption" tone="ink" className="font-medium">
                  {dmFormat(zh, "mate.deliver.priorVersion", {
                    version: snap.version,
                    choice: snap.choice_key ?? "—",
                  })}
                </Text>
                <Text size="caption" tone="body">
                  {snap.conclusion}
                </Text>
              </div>
            ))}
          </div>
        </Disclosure>
      )}

      <div className="grid gap-2 border-t border-hairline pt-3">
        <Text size="caption" tone="body">
          {dmCopy(zh, "mate.deliver.nextSteps")}
        </Text>
        <div className="flex flex-wrap items-center gap-2">
          {item.item_state === "delivered" && !del.adopted_at && (
            <Button
              variant="primary"
              size="sm"
              type="button"
              disabled={locked}
              data-testid="mate-deliver-adopt"
              onClick={onAdopt}
              className="max-[600px]:min-h-ds-touch max-[600px]:min-w-ds-touch"
            >
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              {dmCopy(zh, "mate.board.adopt")}
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            type="button"
            disabled={locked}
            data-testid="mate-deliver-remind"
            onClick={onRemindNextWeek}
            className="max-[600px]:min-h-ds-touch max-[600px]:min-w-ds-touch"
          >
            <BellPlus className="size-3.5" aria-hidden="true" />
            {dmCopy(zh, "mate.deliver.remindNextWeek")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={locked}
            data-testid="mate-deliver-revise"
            onClick={onRevise}
            className="max-[600px]:min-h-ds-touch max-[600px]:min-w-ds-touch"
          >
            {dmCopy(zh, "mate.board.revise")}
          </Button>
        </div>
        <Text size="caption" tone="body">
          {dmCopy(zh, "mate.deliver.reviseHint")}
        </Text>
      </div>
    </section>
  );
}

export function MateCodeDeliverable({
  zh,
  item,
  linkedPolicyDecision,
  canMutate,
  busy,
  onAdopt,
  onRevise,
}: {
  zh: boolean;
  item: DelegationItem;
  linkedPolicyDecision?: PolicyDecision | null;
  canMutate: boolean;
  busy: boolean;
  onAdopt: () => void;
  onRevise: () => void;
}) {
  const locked = busy || item.quarantined || !canMutate;
  const del = item.delivery;
  const files = del.files ?? [];
  const val = del.validation;
  const isVerifiedPass = Boolean(
    val?.verified_by_deermate && val.status === "passed",
  );
  const isVerifiedFail = Boolean(
    val?.verified_by_deermate && val.status === "failed",
  );

  return (
    <section
      data-testid="mate-code-deliverable"
      className="grid gap-3 rounded-ds-lg border border-hairline bg-canvas p-4"
    >
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <FileCode2 className="size-4 text-ink" aria-hidden="true" />
          <Text size="caption" tone="ink" className="font-medium">
            {dmCopy(zh, "mate.deliver.codeChanged")}
          </Text>
          {Boolean(del.adopted_at) && (
            <Badge variant="success">
              {dmCopy(zh, "mate.deliver.adoptedTag")}
            </Badge>
          )}
        </div>
        {(del.summary ?? del.conclusion) && (
          <Text size="sm" tone="ink">
            {del.summary ?? del.conclusion}
          </Text>
        )}
        {files.length > 0 && (
          <ul className="grid gap-1.5">
            {files.map((f) => (
              <li
                key={f.path}
                className="flex flex-wrap items-center justify-between gap-2 rounded-ds-md border border-hairline bg-canvas-soft px-3 py-2 font-mono text-caption"
              >
                <span className="min-w-0 break-all text-ink">{f.path}</span>
                <span className="shrink-0 text-body">
                  +{f.additions} −{f.deletions}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Disclosure data-testid="mate-code-diff-disclosure">
          <DisclosureTrigger>
            {dmCopy(zh, "mate.deliver.viewDiff")}
          </DisclosureTrigger>
          {del.diff ? (
            <ScrollArea className="max-h-56 rounded-ds-md border border-hairline bg-canvas-soft p-3">
              <pre className="whitespace-pre-wrap break-words font-mono text-code text-body">
                {del.diff}
              </pre>
            </ScrollArea>
          ) : (
            <Text size="caption" tone="body">
              {dmCopy(zh, "mate.deliver.diffEmpty")}
            </Text>
          )}
        </Disclosure>
      </div>

      {/* Independent verification (AC-DL-11): only DeerMate re-run counts */}
      <div
        data-testid="mate-code-validation"
        className="grid gap-2 border-t border-hairline pt-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <TerminalSquare className="size-4 text-ink" aria-hidden="true" />
          <Text size="caption" tone="ink" className="font-medium">
            {dmCopy(zh, "mate.deliver.validation")}
          </Text>
          {isVerifiedPass ? (
            <Badge variant="success">
              {dmCopy(zh, "mate.deliver.validationPassed")}
            </Badge>
          ) : isVerifiedFail ? (
            <Badge variant="danger">
              {dmCopy(zh, "mate.deliver.validationFailed")}
            </Badge>
          ) : (
            <Badge variant="warning">
              {dmCopy(zh, "mate.deliver.validationUnchecked")}
            </Badge>
          )}
        </div>
        {val?.command && (
          <div className="flex flex-wrap items-center gap-2 font-mono text-caption text-body">
            <span>{val.command}</span>
            {val.exit_code !== undefined && (
              <Badge variant={val.exit_code === 0 ? "success" : "danger"}>
                {dmFormat(zh, "mate.deliver.exitCode", {
                  code: val.exit_code,
                })}
              </Badge>
            )}
          </div>
        )}
        {val?.output_excerpt && (
          <ScrollArea className="max-h-32 rounded-ds-md border border-hairline bg-canvas-soft p-2.5">
            <pre className="whitespace-pre-wrap break-words font-mono text-code text-body">
              {val.output_excerpt}
            </pre>
          </ScrollArea>
        )}
      </div>

      {linkedPolicyDecision?.state === "pending_approval" && (
        <div className="grid gap-1 border-t border-hairline pt-3">
          <div className="flex items-center gap-2">
            <GitBranch className="size-4 text-ink" aria-hidden="true" />
            <Text size="caption" tone="ink" className="font-medium">
              {dmCopy(zh, "mate.deliver.pendingOutbound")}
            </Text>
          </div>
          <Text size="caption" tone="body">
            {dmCopy(zh, "mate.deliver.pendingOutboundHint")}
          </Text>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
        {item.item_state === "delivered" && !del.adopted_at && (
          <Button
            variant="primary"
            size="sm"
            type="button"
            disabled={locked}
            data-testid="mate-code-adopt"
            onClick={onAdopt}
            className="max-[600px]:min-h-ds-touch max-[600px]:min-w-ds-touch"
          >
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
            {dmCopy(zh, "mate.board.adopt")}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          type="button"
          disabled={locked}
          data-testid="mate-code-revise"
          onClick={onRevise}
          className="max-[600px]:min-h-ds-touch max-[600px]:min-w-ds-touch"
        >
          {dmCopy(zh, "mate.board.revise")}
        </Button>
      </div>
    </section>
  );
}
