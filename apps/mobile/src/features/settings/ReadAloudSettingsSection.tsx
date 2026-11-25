import { T, useGT } from "gt-react-native";
import { SettingsScreen } from "./components/SettingsScreen";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { useAtomValue } from "@effect/atom-react";
import { useState } from "react";
import { View, Pressable } from "react-native";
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
} from "@t3tools/client-runtime/narration";
import { settlePromise, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { narrationEnvironment, narrationContextAtom } from "../../state/narrationEnvironment";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Menu } from "../../components/ui/Menu";
import { useRemoteConnectionStatus } from "../../state/use-remote-environment-registry";
import { saveMobilePreferences } from "../../state/preferences";
import { SettingsSection } from "./components/SettingsSection";

export function ReadAloudSettingsRouteScreen() {
  const gt = useGT();
  return (
    <SettingsScreen title={gt("Read aloud")}>
      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4 pb-6"
      >
        <ReadAloudSettingsSection />
      </ScreenScrollView>
    </SettingsScreen>
  );
}

export function ReadAloudSettingsSection() {
  const gt = useGT();
  const speech = useAtomValue(narrationContextAtom);
  const { connectedEnvironments } = useRemoteConnectionStatus();
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const environment = connectedEnvironments.find(
    (candidate) => candidate.environmentId === speech.environmentId,
  );
  const config = useAtomValue(serverEnvironment.configValueAtom(speech.environmentId))?.settings
    .speech;
  return (
    <SettingsSection
      title={gt("Read aloud")}
      footer="Use the selected environment for read aloud in every chat on this device. Credentials stay on that environment."
    >
      <Menu
        actions={connectedEnvironments.map((candidate) => ({
          id: candidate.environmentId,
          title: candidate.environmentLabel,
        }))}
        onPressAction={({ nativeEvent }) => {
          const next = connectedEnvironments.find(
            (candidate) => candidate.environmentId === nativeEvent.event,
          );
          if (next) savePreferences({ speechEnvironmentId: next.environmentId });
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Read aloud environment")}
          className="min-h-14 flex-row items-center justify-between gap-3 px-4 py-3"
        >
          <Text className="text-base text-foreground">
            <T>Read aloud environment</T>
          </Text>
          <Text className="shrink text-sm text-foreground-muted">
            {environment?.environmentLabel ?? gt("Choose an environment")}
          </Text>
        </Pressable>
      </Menu>
      {environment?.connectionState === "connected" && config ? (
        <NarrationForm
          key={speech.environmentId}
          environmentId={environment.environmentId}
          config={config.narration}
        />
      ) : (
        <Text className="p-4 text-sm text-foreground-muted">
          {speech.environmentId
            ? gt("Connect the selected environment to configure Speech.")
            : gt("Choose a connected environment to configure Speech.")}
        </Text>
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
  function field(name: "credential" | "language" | "voice" | "baseUrl", placeholder: string) {
    return (
      <AppTextInput
        accessibilityLabel={name === "baseUrl" ? gt("Local voice server URL") : `${label} ${name}`}
        className="rounded-lg border border-border-subtle px-3 py-2 text-base text-foreground"
        placeholder={placeholder}
        value={draft[name]}
        onChangeText={(value) => changeDraft({ ...draft, [name]: value })}
        editable={!disabled}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={name === "credential"}
      />
    );
  }
  function choice<T extends string>(
    name: string,
    value: T,
    options: readonly { readonly value: T; readonly label: string }[],
    onSelect: (value: T) => void,
  ) {
    return (
      <View pointerEvents={disabled ? "none" : "auto"}>
        <Menu
          actions={options.map(({ value, label }) => ({ id: value, title: label }))}
          onPressAction={({ nativeEvent }) => {
            const option = options.find(({ value }) => value === nativeEvent.event);
            if (option) onSelect(option.value);
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${label} ${name.toLowerCase()}`}
            disabled={disabled}
            className="min-h-12 flex-row items-center justify-between rounded-lg border border-border-subtle px-3 py-2"
          >
            <Text className="text-foreground-muted">{name}</Text>
            <Text className="text-foreground">
              {options.find((option) => option.value === value)?.label}
            </Text>
          </Pressable>
        </Menu>
      </View>
    );
  }
  return (
    <View className="gap-3 p-4">
      <Text className="font-t3-medium text-base text-foreground">{label}</Text>
      <View pointerEvents={disabled ? "none" : "auto"}>
        <Menu
          actions={narrationProviderOptions.map((option) => ({
            id: option.value,
            title: option.label,
          }))}
          onPressAction={({ nativeEvent }) => {
            const provider = narrationProviderOptions.find(
              (option) => option.value === nativeEvent.event,
            );
            if (provider) changeDraft(selectNarrationProvider(draft, provider.value));
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${label} provider`}
            disabled={disabled}
            className="min-h-12 flex-row items-center justify-between rounded-lg border border-border-subtle px-3 py-2"
          >
            <Text className="text-foreground-muted">
              <T>Provider</T>
            </Text>
            <Text className="text-foreground">
              {narrationProviderOptions.find((option) => option.value === draft.provider)?.label}
            </Text>
          </Pressable>
        </Menu>
      </View>
      {draft.provider !== "disabled" ? (
        <>
          {draft.provider !== "qwen"
            ? field(
                "credential",
                current?.provider === draft.provider &&
                  "credential" in current &&
                  current.credential
                  ? "Stored credential; enter to replace"
                  : draft.provider === "google"
                    ? "Service account JSON"
                    : "API key",
              )
            : null}
          {draft.provider === "google" ? (
            <Text className="text-sm text-foreground-muted">
              <T>
                Paste a service account JSON key with access to Text-to-Speech. Enable the API and
                billing in its project.
              </T>
            </Text>
          ) : null}
          {draft.provider === "qwen" ? (
            <>
              {field("baseUrl", "Local server URL (on the Read aloud environment)")}
              <Text className="text-sm text-foreground-muted">
                <T>
                  Run Qwen3-TTS with MLX Audio on the selected Read aloud environment. Audio is
                  generated there and sent to this device.
                </T>
              </Text>
              {choice(
                "Language",
                draft.language,
                QWEN_NARRATION_LANGUAGES.map((value) => ({ value, label: value })),
                (language) => changeDraft({ ...draft, language }),
              )}
              {choice(
                "Voice",
                draft.voice,
                QWEN_NARRATION_VOICES.map((value) => ({ value, label: value })),
                (voice) => changeDraft({ ...draft, voice }),
              )}
            </>
          ) : null}
          {draft.provider === "google" ? field("language", "Language code (pt-BR)") : null}
          {draft.provider !== "qwen"
            ? field(
                "voice",
                draft.provider === "fish"
                  ? "Fish Audio voice ID (reference_id)"
                  : draft.provider === "elevenlabs"
                    ? "ElevenLabs voice ID"
                    : "Voice name",
              )
            : null}
          {draft.provider === "fish" ? (
            <>
              {choice("Model", draft.fishModel, fishNarrationModelOptions, (fishModel) =>
                changeDraft({ ...draft, fishModel }),
              )}
              <Text className="text-sm text-foreground-muted">
                <T>
                  Copy the voice ID from a voice on fish.audio. Language is detected automatically.
                </T>
                {draft.fishModel === "s2.1-pro"
                  ? gt(" The paid model requires API credit in Fish Audio.")
                  : gt(" The free model is subject to Fish Audio usage limits.")}
              </Text>
            </>
          ) : null}
        </>
      ) : null}
      {draft.provider !== "disabled" ? (
        <Text className="text-sm text-foreground-muted">
          {draft.provider === "qwen"
            ? gt(
                "Saving generates a short audio sample on the selected environment to verify the local model.",
              )
            : gt(
                "Saving tests your credentials with a short request to the selected provider and may use credits.",
              )}
        </Text>
      ) : null}
      {!allowed ? (
        <Text className="text-sm text-foreground-muted">
          <T>You need settings access to update this environment's read aloud configuration.</T>
        </Text>
      ) : null}
      {saved ? (
        <Text accessibilityRole="alert">
          {draft.provider === "disabled"
            ? gt("Disabled.")
            : draft.provider === "qwen"
              ? gt("Local narration verified and saved.")
              : gt("Credentials verified and saved.")}
        </Text>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" className="text-sm text-danger-foreground">
          {error}
        </Text>
      ) : null}
      <Button
        label={`${draft.provider === "disabled" ? "Save" : "Validate and save"} ${label.toLowerCase()}`}
        disabled={disabled}
        loading={pending}
        onPress={() => void save()}
      />
    </View>
  );
}
