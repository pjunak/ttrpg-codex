import { VaultError, vaultFileLimit, type VaultFile, type VaultSource } from "../core/vault.js";

// The part of the File System Access API that TypeScript's DOM library leaves out.
interface FolderHandle extends FileSystemDirectoryHandle {
  queryPermission(options: { mode: "read" }): Promise<PermissionState>;
  requestPermission(options: { mode: "read" }): Promise<PermissionState>;
}
interface FolderPicker {
  showDirectoryPicker?(options: { id: string; mode: "read" }): Promise<FolderHandle>;
}

const propertiesLimit = 16 * 1024;
const readable = /\.(?:md|png|jpe?g|webp|gif|svg)$/iu;

/** A vault folder this browser was given. */
export class FolderVault implements VaultSource {
  #files = new Map<string, () => Promise<File>>();

  constructor(
    readonly name: string,
    private readonly scan: () => Promise<ReadonlyMap<string, () => Promise<File>>>,
  ) {}

  async list(signal: AbortSignal): Promise<readonly VaultFile[]> {
    this.#files = new Map(await this.scan());
    signal.throwIfAborted();
    return Promise.all(
      [...this.#files].map(async ([path, open]) => ({
        path,
        properties: /\.md$/iu.test(path)
          ? noteProperties(await (await open()).slice(0, propertiesLimit).text())
          : "",
      })),
    );
  }

  async read(path: string, signal: AbortSignal): Promise<Blob> {
    const open = this.#files.get(path);
    if (open === undefined) throw new VaultError("missing");
    const file = await open();
    signal.throwIfAborted();
    return file;
  }
}

/** The YAML block at the start of a note, without its fences. */
export function noteProperties(source: string): string {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)(?:^|\r?\n)---[ \t]*(?:\r?\n|$)/mu.exec(source);
  return match?.index === 0 ? (match[1] ?? "").replaceAll("\r\n", "\n") : "";
}

async function scanFolder(
  folder: FileSystemDirectoryHandle,
): Promise<Map<string, () => Promise<File>>> {
  const files = new Map<string, () => Promise<File>>();
  const visit = async (directory: FileSystemDirectoryHandle, prefix: string): Promise<void> => {
    for await (const [name, entry] of directory.entries()) {
      if (name.startsWith(".")) continue;
      if (entry.kind === "directory")
        await visit(entry as FileSystemDirectoryHandle, `${prefix}${name}/`);
      else if (entry.kind === "file" && readable.test(name)) {
        if (files.size >= vaultFileLimit) throw new VaultError("too-large");
        files.set(prefix + name, () => (entry as FileSystemFileHandle).getFile());
      }
    }
  };
  await visit(folder, "");
  return files;
}

function folderVault(folder: FolderHandle): FolderVault {
  return new FolderVault(folder.name, () => scanFolder(folder));
}

/** Files from a folder input, for browsers that cannot keep a folder open. */
export function uploadedVault(selected: readonly File[]): FolderVault | undefined {
  const files = new Map<string, () => Promise<File>>();
  for (const file of selected) {
    const [, ...parts] = file.webkitRelativePath.split("/");
    if (parts.length === 0 || parts.some((part) => part.startsWith("."))) continue;
    if (!readable.test(file.name)) continue;
    files.set(parts.join("/"), () => Promise.resolve(file));
  }
  if (files.size > vaultFileLimit) throw new VaultError("too-large");
  const name = selected[0]?.webkitRelativePath.split("/")[0];
  return name === undefined || name === ""
    ? undefined
    : new FolderVault(name, () => Promise.resolve(files));
}

/** Kept only until the page closes; those browsers cannot store a folder. */
let uploaded: FolderVault | undefined;

export type FolderAccess =
  | { readonly state: "ready"; readonly vault: FolderVault }
  /** `choose`: no folder yet. `permission`: the browser must ask again. */
  | { readonly state: "choose" | "permission" };

/** This browser's remembered folder. `ask` needs a click, as the browser may show a prompt. */
export async function rememberedVault(ask: boolean): Promise<FolderAccess> {
  if (uploaded !== undefined) return { state: "ready", vault: uploaded };
  const folder = await storedFolder().catch(() => undefined);
  if (folder === undefined) return { state: "choose" };
  let permission = await folder.queryPermission({ mode: "read" });
  if (permission !== "granted" && ask)
    // Refused outright when the browser no longer counts a click as recent.
    permission = await folder.requestPermission({ mode: "read" }).catch(() => "prompt" as const);
  return permission === "granted"
    ? { state: "ready", vault: folderVault(folder) }
    : { state: "permission" };
}

/** Lets the user pick the vault's folder; undefined when they cancel. */
export async function chooseVaultFolder(): Promise<FolderVault | undefined> {
  const browser: Window & FolderPicker = window;
  if (browser.showDirectoryPicker === undefined) {
    const vault = uploadedVault(await askForFiles());
    if (vault !== undefined) uploaded = vault;
    return vault;
  }
  try {
    const folder = await browser.showDirectoryPicker({ id: "codex-vault", mode: "read" });
    // Without storage the folder still works until the page closes.
    await storeFolder(folder).catch(() => {
      uploaded = folderVault(folder);
    });
    return folderVault(folder);
  } catch (cause: unknown) {
    if (cause instanceof DOMException && cause.name === "AbortError") return undefined;
    throw cause;
  }
}

function askForFiles(): Promise<readonly File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.webkitdirectory = true;
    input.addEventListener("change", () => resolve([...(input.files ?? [])]), { once: true });
    input.addEventListener("cancel", () => resolve([]), { once: true });
    input.click();
  });
}

const storeName = "folder";
const folderKey = "vault";

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("codex-vault", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = use(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

async function storedFolder(): Promise<FolderHandle | undefined> {
  const value = await withStore<unknown>("readonly", (store) => store.get(folderKey));
  return typeof FileSystemDirectoryHandle === "function" &&
    value instanceof FileSystemDirectoryHandle
    ? (value as FolderHandle)
    : undefined;
}

async function storeFolder(folder: FolderHandle): Promise<void> {
  await withStore("readwrite", (store) => store.put(folder, folderKey));
}
