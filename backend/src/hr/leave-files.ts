import type Database from 'better-sqlite3';
import { HttpError } from '../http';

/**
 * The paper behind a leave request: a sick note or any other excuse (owner
 * 2026-12-13). One file per request; sending another replaces it. Kept with
 * the request, never in the documents library: it is seen by the person, the
 * approvers of the request, and HR who see the request.
 */
export const LEAVE_FILES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS leave_request_files (
    leaveRequestId TEXT PRIMARY KEY,
    companyId TEXT NOT NULL,
    fileName TEXT NOT NULL,
    mimeType TEXT,
    sizeBytes INTEGER NOT NULL DEFAULT 0,
    content BLOB NOT NULL,
    addedByUserId TEXT,
    addedByName TEXT,
    addedAt TEXT NOT NULL
  );
  CREATE TRIGGER IF NOT EXISTS leave_request_files_gone AFTER DELETE ON leave_requests BEGIN
    DELETE FROM leave_request_files WHERE leaveRequestId = OLD.id;
  END;
`;

export const MAX_LEAVE_FILE_BYTES = 10 * 1024 * 1024;

export interface LeaveFileInfo { fileName: string; mimeType?: string; sizeBytes: number; addedByName?: string; addedAt: string }
export interface LeaveFileInput { fileName: string; mimeType?: string; content: Buffer }

/** A file from a request body: `{ fileName, mimeType, contentBase64 }` (base64 or a data: URL). */
export function parseLeaveFile(value: unknown): LeaveFileInput {
  if (!value || typeof value !== 'object') throw new HttpError(400, 'Attach the file.');
  const body = value as Record<string, unknown>;
  const fileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 200) : '';
  if (!fileName) throw new HttpError(400, 'fileName is required.');
  const raw = typeof body.contentBase64 === 'string' ? body.contentBase64 : '';
  const content = Buffer.from(raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw, 'base64');
  if (!content.length) throw new HttpError(400, 'Attach the file.');
  if (content.length > MAX_LEAVE_FILE_BYTES) throw new HttpError(413, 'The file is over 10 MB.');
  const mimeType = typeof body.mimeType === 'string' && body.mimeType.trim() ? body.mimeType.trim().slice(0, 120) : undefined;
  return { fileName, mimeType, content };
}

export class LeaveFiles {
  constructor(private readonly db: Database.Database) {}

  info(leaveRequestId: string): LeaveFileInfo | undefined {
    const row = this.db.prepare('SELECT fileName, mimeType, sizeBytes, addedByName, addedAt FROM leave_request_files WHERE leaveRequestId = ?').get(leaveRequestId) as any;
    return row ? { fileName: row.fileName, mimeType: row.mimeType ?? undefined, sizeBytes: Number(row.sizeBytes), addedByName: row.addedByName ?? undefined, addedAt: row.addedAt } : undefined;
  }

  /** Which of these requests have a file, and its name. */
  names(companyId: string): Map<string, string> {
    return new Map((this.db.prepare('SELECT leaveRequestId, fileName FROM leave_request_files WHERE companyId = ?').all(companyId) as any[])
      .map((r) => [r.leaveRequestId as string, r.fileName as string]));
  }

  content(leaveRequestId: string): { fileName: string; mimeType?: string; content: Buffer } | undefined {
    const row = this.db.prepare('SELECT fileName, mimeType, content FROM leave_request_files WHERE leaveRequestId = ?').get(leaveRequestId) as any;
    return row ? { fileName: row.fileName, mimeType: row.mimeType ?? undefined, content: row.content as Buffer } : undefined;
  }

  put(request: { id: string; companyId: string }, input: LeaveFileInput, actor: { userId?: string; name?: string }): LeaveFileInfo {
    this.db.prepare(`INSERT OR REPLACE INTO leave_request_files (leaveRequestId, companyId, fileName, mimeType, sizeBytes, content, addedByUserId, addedByName, addedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(request.id, request.companyId, input.fileName, input.mimeType ?? null, input.content.length, input.content, actor.userId ?? null, actor.name ?? null, new Date().toISOString());
    return this.info(request.id)!;
  }

  remove(leaveRequestId: string): void {
    this.db.prepare('DELETE FROM leave_request_files WHERE leaveRequestId = ?').run(leaveRequestId);
  }
}
