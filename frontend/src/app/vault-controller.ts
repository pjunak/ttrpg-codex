import { html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";
import { ServerVault, VaultError, type VaultSource } from "../core/vault.js";
import { uiIcon } from "../ui/icons/index.js";
import { uiText, type MessageKey } from "./ui-localization.js";
import { chooseVaultFolder, rememberedVault } from "./vault-folder.js";
import { VaultIndex, type VaultReading } from "./vault-notes.js";

type VaultState = "idle" | "loading" | "choose" | "permission" | "failed" | "ready";

/**
 * Opens the campaign's vault for one component and shows what is needed until
 * it is open: a folder to choose, a permission to repeat, or why it failed.
 */
export class VaultController implements ReactiveController {
  readonly #host: ReactiveControllerHost;
  #state: VaultState = "idle";
  #error: MessageKey | undefined;
  #index: VaultIndex | undefined;
  #source: VaultSource | undefined;
  #kind: VaultReading["source"] | undefined;
  #request: AbortController | undefined;

  constructor(
    host: ReactiveControllerHost,
    /** Told once each time a vault's notes are listed. */
    private readonly opened: (index: VaultIndex, folderName: string | undefined) => void = () => {},
  ) {
    this.#host = host;
    host.addController(this);
  }

  hostDisconnected(): void {
    this.close();
  }

  get index(): VaultIndex | undefined {
    return this.#state === "ready" ? this.#index : undefined;
  }

  get idle(): boolean {
    return this.#state === "idle";
  }

  close(): void {
    this.#request?.abort("vault-closed");
    this.#request = undefined;
    this.#kind = undefined;
    this.#index = undefined;
    this.#source = undefined;
    this.#set("idle");
  }

  /** Lists the vault's notes afresh. `ask` lets the browser show its permission prompt. */
  async open(kind: VaultReading["source"], ask = false): Promise<void> {
    const signal = this.#begin(kind);
    await this.#guard(signal, async () => {
      if (kind === "server") return this.#list(new ServerVault(), undefined, signal);
      const access = await rememberedVault(ask);
      signal.throwIfAborted();
      if (access.state === "ready") await this.#list(access.vault, access.vault.name, signal);
      else this.#set(access.state);
    });
  }

  readonly #choose = async (): Promise<void> => {
    const signal = this.#begin("browser");
    await this.#guard(signal, async () => {
      const vault = await chooseVaultFolder();
      signal.throwIfAborted();
      if (vault === undefined) this.#set("choose");
      else await this.#list(vault, vault.name, signal);
    });
  };

  async read(path: string): Promise<Blob> {
    const signal = this.#request?.signal;
    if (this.#source === undefined || signal === undefined) throw new VaultError("unavailable");
    return this.#source.read(path, signal);
  }

  /** What stands in for the vault until it is open. */
  gate() {
    if (this.#state === "ready" || this.#state === "idle") return nothing;
    if (this.#state === "loading")
      return html`<p class="settings-hint" role="status">${uiText("vault.loading")}</p>`;
    const button = (label: MessageKey, run: () => void) =>
      html`<button class="ui-action" type="button" @click=${run}>${uiText(label)}</button>`;
    const kind = this.#kind ?? "server";
    const again = () => void this.open(kind, true);
    return html`<div class="vault-gate">
      ${this.#error === undefined ? nothing : html`<p role="alert">${uiText(this.#error)}</p>`}
      ${
        this.#state === "permission"
          ? html`<p>${uiText("vault.permission")}</p>`
          : this.#state === "choose"
            ? html`<p>${uiText("vault.choose")}</p>`
            : nothing
      }
      <div class="vault-gate-actions">
        ${this.#state === "permission" ? button("vault.allow", again) : nothing}
        ${this.#state === "failed" ? button("vault.retry", again) : nothing}
        ${kind === "browser" ? button("vault.chooseFolder", () => void this.#choose()) : nothing}
      </div>
    </div>`;
  }

  /** Lists again, or picks another folder, once the vault is open. */
  tools(disabled = false) {
    const kind = this.#kind;
    if (this.#state !== "ready" || kind === undefined) return nothing;
    return html`<div class="vault-gate-actions">
      <button class="ui-action" type="button" ?disabled=${disabled} @click=${() => void this.open(kind, true)}>${uiIcon("refresh")} ${uiText("vault.refresh")}</button>
      ${kind === "browser" ? html`<button class="ui-action" type="button" ?disabled=${disabled} @click=${this.#choose}>${uiText("vault.chooseFolder")}</button>` : nothing}
    </div>`;
  }

  #begin(kind: VaultReading["source"]): AbortSignal {
    this.#request?.abort("vault-reopened");
    this.#request = new AbortController();
    this.#kind = kind;
    this.#error = undefined;
    this.#set("loading");
    return this.#request.signal;
  }

  async #guard(signal: AbortSignal, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (cause: unknown) {
      if (signal.aborted) return;
      this.#error = vaultErrorKey(cause);
      this.#set("failed");
    }
  }

  async #list(source: VaultSource, name: string | undefined, signal: AbortSignal): Promise<void> {
    const index = new VaultIndex(await source.list(signal));
    signal.throwIfAborted();
    this.#source = source;
    this.#index = index;
    this.#set("ready");
    this.opened(index, name);
  }

  #set(state: VaultState): void {
    this.#state = state;
    this.#host.requestUpdate();
  }
}

export function vaultErrorKey(cause: unknown): MessageKey {
  if (!(cause instanceof VaultError)) return "vault.unavailable";
  return cause.kind === "not-configured"
    ? "vault.notConfigured"
    : cause.kind === "missing"
      ? "vault.missing"
      : cause.kind === "too-large"
        ? "vault.tooLarge"
        : "vault.unavailable";
}
