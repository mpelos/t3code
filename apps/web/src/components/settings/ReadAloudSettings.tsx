import { T, useGT } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { useState } from "react";
import {
  QWEN_NARRATION_VOICES,
  QWEN_NARRATION_LANGUAGES,
  type EnvironmentId,
  type NarrationSettings,
} from "@t3tools/contracts";
import {
  narrationProviderOptions,
  fishNarrationModelOptions,
  narrationSettingsDraft,
  selectNarrationProvider,
  narrationSettingsFromDraft,
  type NarrationProvider,
} from "@t3tools/client-runtime/narration";
import { settlePromise, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  narrationEnvironment,
  narrationContextAtom,
  selectNarrationEnvironment,
} from "~/state/narrationEnvironment";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SecretInput } from "./SecretInput";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useEnvironments } from "~/state/environments";
import { settingsScopeEnvironmentLabel } from "./settingsScopeAxis";
import { useSearchableSetting } from "./settingsSearch";

export function ReadAloudSettings() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const { environments } = useEnvironments();
  const { environmentId } = useAtomValue(narrationContextAtom);
  const environment = environments.find((candidate) => candidate.environmentId === environmentId);
  const options = environments.map((candidate) => ({
    value: candidate.environmentId,
    label: settingsScopeEnvironmentLabel(candidate, environments),
  }));
  const connected = environment?.connection.phase === "connected";
  return (
    <SettingsSection {...searchableSetting("speech")}>
      <SettingsRow
        title={gt("Read aloud environment")}
        description={gt(
          "Use this environment for read aloud in every chat on this device. Credentials stay on this environment.",
        )}
        control={
          <Select
            items={options}
            value={environment?.environmentId ?? null}
            onValueChange={(next) => {
              if (next !== null) void selectNarrationEnvironment(next);
            }}
            disabled={options.length === 0}
          >
            <SelectTrigger aria-label={gt("Read aloud environment")}>
              <SelectValue placeholder={gt("Choose an environment")} />
            </SelectTrigger>
            <SelectPopup>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      {connected && environment.serverConfig ? (
        <NarrationForm
          key={environment.environmentId}
          environmentId={environment.environmentId}
          config={environment.serverConfig.settings.speech.narration}
        />
      ) : (
        <SettingsRow
          title={
            connected
              ? gt("Loading speech settings…")
              : environment
                ? gt("Connect to {label} to configure speech", { label: environment.label })
                : gt("Connect an environment to configure speech")
          }
          description={
            connected
              ? gt("Waiting for the environment's configuration.")
              : gt("Open Settings → Connections to connect the environment running your chats.")
          }
        />
      )}
    </SettingsSection>
  );
}

function NarrationForm({
  environmentId,
  config,
}: {
  readonly environmentId: EnvironmentId;
  readonly config: NarrationSettings | null;
}) {
  const gt = useGT();
  const current = config;
  const [draft, setDraft] = useState(() => narrationSettingsDraft(current));
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allowed = useAtomValue(narrationEnvironment.configure.permissionAtom(environmentId));
  const update = useAtomCommand(narrationEnvironment.configure, { reportFailure: false });
  const label = "Read aloud";
  const disabled = !allowed || pending;
  function changeDraft(next: typeof draft) {
    setSaved(false);
    setError(null);
    setDraft(next);
  }
  async function save() {
    setError(null);
    setSaved(false);
    setPending(true);
    const built = await settlePromise(async () => ({
      role: "narration" as const,
      config: narrationSettingsFromDraft(draft, current),
    }));
    const result =
      built._tag === "Failure" ? built : await update({ environmentId, input: built.value });
    setPending(false);
    if (result._tag === "Failure") {
      const cause = squashAtomCommandFailure(result);
      setError(cause instanceof Error ? cause.message : gt("Could not save speech settings."));
    } else {
      setDraft({ ...draft, credential: "" });
      setSaved(true);
    }
  }
  return (
    <SettingsRow
      id="speech-narration"
      title={label}
      description={gt("Listen to the agent's responses.")}
    >
      <div className="flex max-w-xl flex-col gap-3 py-3">
        <Select
          items={narrationProviderOptions}
          value={draft.provider}
          onValueChange={(provider: NarrationProvider | null) => {
            if (provider) changeDraft(selectNarrationProvider(draft, provider));
          }}
          disabled={disabled}
        >
          <SelectTrigger aria-label={`${label} provider`}>
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {narrationProviderOptions.map((provider) => (
              <SelectItem key={provider.value} value={provider.value}>
                {provider.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        {draft.provider !== "disabled" ? (
          <>
            {draft.provider !== "qwen" ? (
              <SecretInput
                aria-label={`${label} credentials`}
                configured={Boolean(
                  current?.provider === draft.provider &&
                  "credential" in current &&
                  current.credential,
                )}
                value={draft.credential}
                placeholder={
                  draft.provider === "google" ? gt("Service account JSON") : gt("API key")
                }
                disabled={disabled}
                onChange={(event) => changeDraft({ ...draft, credential: event.target.value })}
              />
            ) : null}
            {draft.provider === "google" ? (
              <p className="text-xs text-muted-foreground">
                <T>
                  Paste a Google Cloud service account JSON key with access to Text-to-Speech.
                  Enable the corresponding API and billing in its project.
                </T>
              </p>
            ) : null}
            {draft.provider === "qwen" ? (
              <>
                <Input
                  aria-label={gt("Local voice server URL")}
                  placeholder="http://127.0.0.1:18320"
                  value={draft.baseUrl}
                  disabled={disabled}
                  onChange={(event) => changeDraft({ ...draft, baseUrl: event.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  <T>
                    Run Qwen3-TTS with MLX Audio on the selected Read aloud environment. This
                    address belongs to that environment, including when using mobile.
                  </T>
                </p>
                <Select
                  items={QWEN_NARRATION_LANGUAGES.map((value) => ({ value, label: value }))}
                  value={draft.language}
                  disabled={disabled}
                  onValueChange={(language) => {
                    if (language) changeDraft({ ...draft, language });
                  }}
                >
                  <SelectTrigger aria-label={gt("Read aloud language")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {QWEN_NARRATION_LANGUAGES.map((language) => (
                      <SelectItem key={language} value={language}>
                        {language}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
                <Select
                  items={QWEN_NARRATION_VOICES.map((value) => ({ value, label: value }))}
                  value={draft.voice}
                  disabled={disabled}
                  onValueChange={(voice) => {
                    if (voice) changeDraft({ ...draft, voice });
                  }}
                >
                  <SelectTrigger aria-label={gt("Narration voice")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {QWEN_NARRATION_VOICES.map((voice) => (
                      <SelectItem key={voice} value={voice}>
                        {voice}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </>
            ) : null}
            {draft.provider === "google" ? (
              <Input
                aria-label={`${label} language`}
                placeholder={gt("Language code (pt-BR)")}
                value={draft.language}
                disabled={disabled}
                onChange={(event) => changeDraft({ ...draft, language: event.target.value })}
              />
            ) : null}
            {draft.provider !== "qwen" ? (
              <Input
                aria-label={gt("Narration voice")}
                placeholder={
                  draft.provider === "fish"
                    ? gt("Fish Audio voice ID (reference_id)")
                    : draft.provider === "elevenlabs"
                      ? gt("ElevenLabs voice ID")
                      : gt("Voice name")
                }
                value={draft.voice}
                disabled={disabled}
                onChange={(event) => changeDraft({ ...draft, voice: event.target.value })}
              />
            ) : null}
            {draft.provider === "fish" ? (
              <>
                <Select
                  items={fishNarrationModelOptions}
                  value={draft.fishModel}
                  disabled={disabled}
                  onValueChange={(model: typeof draft.fishModel | null) => {
                    if (model) changeDraft({ ...draft, fishModel: model });
                  }}
                >
                  <SelectTrigger aria-label={gt("Read aloud model")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {fishNarrationModelOptions.map(({ value, label }) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
                <p className="text-xs text-muted-foreground">
                  <T>
                    Copy the voice ID from a voice on fish.audio. Language is detected
                    automatically.
                  </T>
                  {draft.fishModel === "s2.1-pro"
                    ? gt(" The paid model requires API credit in Fish Audio.")
                    : gt(" The free model is subject to Fish Audio usage limits.")}
                </p>
              </>
            ) : null}
          </>
        ) : null}
        {draft.provider !== "disabled" ? (
          <p className="text-xs text-muted-foreground">
            {draft.provider === "qwen"
              ? gt(
                  "Saving generates a short audio sample on the selected environment to verify the local model.",
                )
              : gt(
                  "Saving tests your credentials with a short request to the selected provider and may use credits.",
                )}
          </p>
        ) : null}
        {!allowed ? (
          <p className="text-sm text-muted-foreground">
            <T>You need settings access to update this environment's read aloud configuration.</T>
          </p>
        ) : null}
        {saved ? (
          <p role="status" className="text-sm text-muted-foreground">
            {draft.provider === "disabled"
              ? gt("Disabled.")
              : draft.provider === "qwen"
                ? gt("Local narration verified and saved.")
                : gt("Credentials verified and saved.")}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive-foreground">
            {error}
          </p>
        ) : null}
        <div>
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => void save()}>
            {pending
              ? gt("Saving…")
              : `${draft.provider === "disabled" ? "Save" : "Validate and save"} ${label.toLowerCase()}`}
          </Button>
        </div>
      </div>
    </SettingsRow>
  );
}
