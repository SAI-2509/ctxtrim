import * as vscode from 'vscode';
import { encode } from 'gpt-tokenizer/encoding/o200k_base';
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';

const TOKEN_BUDGET = 8_000;
const MAX_FILE_BYTES = 512 * 1024;
const BINARY_SAMPLE_BYTES = 8 * 1024;
const SNAPSHOT_PATH = join(homedir(), '.cache', 'ctxtrim', 'tabs.json');
const BINARY_EXTENSIONS = new Set([
  '.7z', '.aiff', '.avi', '.bin', '.bmp', '.class', '.dll', '.dylib', '.exe', '.flac', '.gif',
  '.gz', '.ico', '.jar', '.jpeg', '.jpg', '.m4a', '.mkv', '.mov', '.mp3', '.mp4', '.pdf', '.png',
  '.rar', '.so', '.tar', '.wasm', '.webm', '.webp', '.woff', '.woff2', '.zip',
]);

interface TabSnapshot {
  path: string;
  tokens: number;
  isDirty: boolean;
  isActive: boolean;
}

interface TabInputWithUri {
  uri?: vscode.Uri;
  modified?: vscode.Uri;
}

class TabTreeItem extends vscode.TreeItem {
  constructor(readonly snapshot: TabSnapshot) {
    const percentage = (snapshot.tokens / TOKEN_BUDGET) * 100;
    super(
      `${basename(snapshot.path)} · ${snapshot.tokens.toLocaleString()} tokens (${percentage.toFixed(1)}%)`,
      vscode.TreeItemCollapsibleState.None,
    );
    this.description = snapshot.isDirty ? 'Unsaved · ' + snapshot.path : snapshot.path;
    this.tooltip = `${snapshot.path}\n${snapshot.tokens.toLocaleString()} tokens · ${percentage.toFixed(1)}% of ${TOKEN_BUDGET.toLocaleString()} token budget${snapshot.isDirty ? '\nUnsaved changes' : ''}`;
    this.resourceUri = vscode.Uri.file(snapshot.path);
    this.contextValue = snapshot.isDirty ? 'ctxtrimTabDirty' : 'ctxtrimTab';
  }
}

class OpenTabsProvider implements vscode.TreeDataProvider<TabTreeItem> {
  private readonly changeEmitter = new vscode.EventEmitter<TabTreeItem | undefined | null | void>();
  readonly onDidChangeTreeData = this.changeEmitter.event;
  private snapshots: TabSnapshot[] = [];

  refresh(snapshots: TabSnapshot[]): void {
    this.snapshots = [...snapshots].sort((left, right) => right.tokens - left.tokens);
    this.changeEmitter.fire();
  }

  getTreeItem(element: TabTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(): TabTreeItem[] {
    return this.snapshots.map((snapshot) => new TabTreeItem(snapshot));
  }
}

function inputUri(tab: vscode.Tab): vscode.Uri | undefined {
  if (!tab.input) return undefined;
  const input = tab.input as TabInputWithUri;
  return input.uri ?? input.modified;
}

function readCappedFile(uri: vscode.Uri): string | undefined {
  if (uri.scheme !== 'file') return undefined;
  if (BINARY_EXTENSIONS.has(extname(uri.fsPath).toLowerCase())) return undefined;
  let descriptor: number | undefined;
  try {
    descriptor = openSync(uri.fsPath, 'r');
    const fileInfo = fstatSync(descriptor);
    if (!fileInfo.isFile()) return undefined;
    const bytesToRead = Math.min(fileInfo.size, MAX_FILE_BYTES);
    if (bytesToRead === 0) return '';
    const buffer = Buffer.allocUnsafe(bytesToRead);
    const bytesRead = readSync(descriptor, buffer, 0, bytesToRead, 0);
    const data = buffer.subarray(0, bytesRead);
    if (data.subarray(0, Math.min(bytesRead, BINARY_SAMPLE_BYTES)).includes(0)) return undefined;
    return new TextDecoder('utf-8').decode(data);
  } catch {
    return undefined;
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function cappedDocumentText(text: string): string {
  // A JS UTF-16 code unit requires at most four UTF-8 bytes. This bounds the
  // tokenizer input even when an editor has a very large or non-ASCII buffer.
  return text.slice(0, Math.floor(MAX_FILE_BYTES / 4));
}

function countTabTokens(uri: vscode.Uri): number {
  const openDocument = vscode.workspace.textDocuments.find((document) => document.uri.toString() === uri.toString());
  const text = openDocument?.isDirty
    ? cappedDocumentText(openDocument.getText())
    : readCappedFile(uri);
  if (text === undefined) return 0;
  try {
    return encode(text).length;
  } catch {
    return 0;
  }
}

function buildSnapshot(): TabSnapshot[] {
  const result: TabSnapshot[] = [];
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      const uri = inputUri(tab);
      if (!uri || uri.scheme !== 'file') continue;
      result.push({
        path: uri.fsPath,
        tokens: countTabTokens(uri),
        isDirty: tab.isDirty,
        isActive: group.isActive && group.activeTab === tab,
      });
    }
  }
  return result;
}

function writeSnapshot(snapshots: TabSnapshot[]): void {
  mkdirSync(dirname(SNAPSHOT_PATH), { recursive: true });
  const temporaryPath = `${SNAPSHOT_PATH}.${process.pid}.tmp`;
  writeFileSync(temporaryPath, `${JSON.stringify(snapshots, null, 2)}\n`, 'utf8');
  renameSync(temporaryPath, SNAPSHOT_PATH);
}

export function activate(context: vscode.ExtensionContext): void {
  const provider = new OpenTabsProvider();
  context.subscriptions.push(vscode.window.registerTreeDataProvider('ctxtrim.openTabs', provider));

  let timer: NodeJS.Timeout | undefined;
  let writeQueue = Promise.resolve();
  const refresh = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      writeQueue = writeQueue.then(() => {
        const snapshots = buildSnapshot();
        writeSnapshot(snapshots);
        provider.refresh(snapshots);
      }).catch((error: unknown) => {
        const detail = error instanceof Error ? error.message : String(error);
        console.error(`ctxtrim could not update the open-tab snapshot: ${detail}`);
      });
    }, 100);
  };

  context.subscriptions.push(
    vscode.window.tabGroups.onDidChangeTabs(refresh),
    vscode.window.onDidChangeActiveTextEditor(refresh),
    vscode.workspace.onDidSaveTextDocument(refresh),
    vscode.workspace.onDidChangeTextDocument(refresh),
    vscode.commands.registerCommand('ctxtrim.refreshTabs', refresh),
  );

  if (existsSync(SNAPSHOT_PATH)) {
    try {
      const contents = readFileSync(SNAPSHOT_PATH, 'utf8');
      provider.refresh(JSON.parse(contents) as TabSnapshot[]);
    } catch {
      // A fresh snapshot will be written immediately below.
    }
  }
  refresh();
}

export function deactivate(): void {
  // Snapshot updates are serialized and debounced; no external service needs cleanup.
}
