/**
 * Documents in runs. Attach files to an agent run (`agents.run`), an intent run (`run`) or a workflow run, and read back what the run
 * made of them. Mirrors the API's `input.attachments` and the `attachments` provenance in the response.
 *
 * The agent must accept documents (`behavior_config.documents.accept`) and an intent's prompt must use `{{attachments_text}}`; a run that
 * attaches files to one that does not is refused with `DOCUMENTS_NOT_ACCEPTED`. Nothing is stored unless the agent sets
 * `behavior_config.documents.keep_days`.
 */

/** A file for a run, sent in `input.attachments`. PDF, DOCX, XLSX, CSV, PPTX, text, or an image or scan. Up to 10 files, 15 MB each. */
export interface RunAttachment {
  file_name: string;
  /** The file's bytes as base64 (a data: URL is accepted). */
  file_base64: string;
}

/** Two readings of a scanned page's figures that differ. Check the original. */
export interface DocumentDisagreement {
  /** The PDF page, or null when the reads carried no page markers. */
  page: number | null;
  /** Figures the first reading shows that the second does not. */
  first_read: string[];
  /** Figures the second reading, by a different model, shows that the first does not. */
  second_read: string[];
}

/**
 * What a run made of one attached file. No file bytes and no document text. For an agent run it is `attachments` in the response; for an
 * intent run it is `metadata.attachments`.
 */
export interface DocumentProvenance {
  file_name: string;
  format: string;
  pages?: number;
  /** Pages read by AI from an image or scan. Digits and dates on these pages can be misread. */
  ai_read_pages: number[];
  warnings: string[];
  /** 'checked': a different model read the figures and they were compared. 'unavailable': none could be used. 'failed': the check errored. Absent for a file with a text layer. */
  second_read?: 'checked' | 'unavailable' | 'failed';
  /** Pages where the two readings of the figures differ. Absent when they agree. */
  disagreements?: DocumentDisagreement[];
  /** Set when the agent keeps originals (`keep_days`): the kept copy, and when it is deleted. */
  document_id?: string;
  retained_until?: string;
  /** 'failed' when the agent keeps originals but this one could not be stored. The run itself was not affected. */
  retention?: 'failed';
}

/** An agent's settings for documents (`behavior_config.documents`). Off unless `accept` is true. */
export interface AgentDocumentsConfig {
  accept?: boolean;
  /** File extensions the agent takes, for example ["pdf", "png"]. Omit for every supported type. */
  allowed_types?: string[];
  /** The most files one run may attach (1 to 10). */
  max_files?: number;
  /** Keep the original of each file a run read for this many days (1 to 365), encrypted with the workspace key. Omit to read and discard. */
  keep_days?: number;
}

/** A document kept for a run. No content: download it with `agents.downloadRunDocument`. */
export interface KeptDocument {
  id: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number;
  pages: number | null;
  ai_read_pages: number[];
  provenance: DocumentProvenance;
  created_at: string;
  expires_at: string;
}

/** A downloaded document. */
export interface DownloadedDocument {
  fileName: string;
  contentType: string;
  data: Uint8Array;
}

/** Makes an attachment from a file's bytes, in Node, a browser or an edge runtime. */
export function attachmentFromBytes(fileName: string, bytes: Uint8Array | ArrayBuffer): RunAttachment {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < view.length; i += CHUNK) binary += String.fromCharCode(...view.subarray(i, i + CHUNK));
  return { file_name: fileName, file_base64: btoa(binary) } as RunAttachment;
}
