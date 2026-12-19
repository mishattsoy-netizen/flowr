// src/lib/accountDeletion.ts
//
// Pure, injectable local-data wipe for desktop's SQLite store. Takes the
// db-like interface rather than reading `window.flowrDB` directly so it's
// unit-testable without a real Electron environment (this repo has no
// jsdom). The caller (DeleteAccountModal) passes `window.flowrDB` itself.

export interface FlowrDesktopDB {
  getAllEntities(): Promise<{ id: string }[]>;
  deleteEntity(id: string): Promise<any>;
  getAllTasks(): Promise<{ id: string }[]>;
  deleteTask(id: string): Promise<any>;
  getAllSpaces(): Promise<{ id: string }[]>;
  deleteSpace(id: string): Promise<any>;
}

export async function wipeDesktopDatabase(db: FlowrDesktopDB): Promise<void> {
  const entities = await db.getAllEntities();
  for (const e of entities) await db.deleteEntity(e.id);

  const tasks = await db.getAllTasks();
  for (const t of tasks) await db.deleteTask(t.id);

  const spaces = await db.getAllSpaces();
  for (const s of spaces) await db.deleteSpace(s.id);
}
