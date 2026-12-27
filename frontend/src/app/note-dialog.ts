import { containDialogTab } from "../ui/focus.js";
import type { CampaignWriteResult } from "./campaign-writes.js";
import { CodexNoteLine } from "./codex-note-line.js";

export interface NoteRequest {
  readonly title: string;
  readonly label: string;
  /** Enter may save without any text. */
  readonly optional?: boolean;
  readonly save: (text: string) => Promise<CampaignWriteResult>;
}

/** Asks for one line over the page, for notes added from an entry's menu. */
export function openNoteDialog(document: Document, request: NoteRequest): void {
  const opener = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "note-dialog";
  const title = document.createElement("h2");
  title.id = "note-dialog-title";
  title.textContent = request.title;
  dialog.setAttribute("aria-labelledby", title.id);
  const line = new CodexNoteLine();
  line.label = request.label;
  line.optional = request.optional === true;
  line.save = request.save;
  line.cancel = () => dialog.close();
  dialog.append(title, line);
  dialog.addEventListener("keydown", (event) => containDialogTab(dialog, event));
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  dialog.showModal();
  void line.updateComplete.then(() => line.focus());
}
