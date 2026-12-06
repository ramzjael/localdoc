import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import DataExplorerPane from './components/DataExplorerPane';
import DocxPreview from './components/DocxPreview';
import DropZone from './components/DropZone';
import MarkdownEmptyState from './components/MarkdownEmptyState';
import MarkdownPane from './components/MarkdownPane';
import OfflineBadge from './components/OfflineBadge';
import PdfPreview from './components/PdfPreview';
import SplitView from './components/SplitView';
import SqlConsole from './components/SqlConsole';
import ThemeToggle from './components/ThemeToggle';
import { useDataMode } from './hooks/useDataMode';
import { useDocxExtraction } from './hooks/useDocxExtraction';
import { usePdfExtraction } from './hooks/usePdfExtraction';
import { formatBytes } from './lib/format';
import { applyTheme, getInitialTheme, type Theme } from './lib/theme';
import {
  detectDataFormat,
  detectFileKind,
  formatDetectedFileType,
  type DetectedFileKind,
} from './utils/fileType';

function getEmptyStateMessage(fileKind: DetectedFileKind | null): string {
  switch (fileKind) {
    case null:
      return 'Markdown output will appear here';
    case 'legacy-doc':
      return 'Legacy .doc files are not supported. Save the file as .docx or PDF and try again.';
    default:
      return 'Supported formats: PDF, DOCX, CSV, JSON, and Parquet';
  }
}

const FILE_ACCEPT =
  '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.csv,.tsv,.json,.jsonl,.ndjson,.parquet';

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  const fileKind = file ? detectFileKind(file) : null;
  const isPdf = fileKind === 'pdf';
  const isDocx = fileKind === 'docx';
  const isData = fileKind === 'data';
  const dataFormat = isData && file ? detectDataFormat(file) : null;

  const pdfExtraction = usePdfExtraction(isPdf ? file : null);
  const docxExtraction = useDocxExtraction(isDocx ? file : null);
  const dataMode = useDataMode(isData ? file : null, dataFormat);

  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    setTheme(next);
  };

  const handleReplaceChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextFile = event.target.files?.[0];
    if (nextFile) {
      setFile(nextFile);
    }
    event.target.value = '';
  };

  const handleRootDrop = (event: DragEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    const dropped = event.dataTransfer.files[0];
    if (dropped) {
      setFile(dropped);
    }
  };

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleRootDrop}
      className="flex h-full flex-col bg-zinc-50 text-zinc-900 dark:bg-black dark:text-zinc-100"
    >
      {file && (
        <input
          ref={replaceInputRef}
          type="file"
          accept={FILE_ACCEPT}
          onChange={handleReplaceChange}
          aria-label="Switch active file"
          className="hidden"
        />
      )}
      <header className="flex items-center justify-between border-b border-zinc-200 bg-white/80 px-4 py-2.5 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/80">
        <div className="flex items-center gap-2.5">
          <h1 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-900 font-mono text-xs text-white dark:bg-zinc-100 dark:text-zinc-900">
              L
            </span>
            LocalDoc
          </h1>
          {file && (
            <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              {isData ? 'Data Mode · DuckDB-WASM' : 'Document Mode'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <OfflineBadge />
          <ThemeToggle theme={theme} onToggle={toggleTheme} />
        </div>
      </header>

      <SplitView
        leftTitle={isData ? 'Dataset & Column Stats' : 'Original'}
        rightTitle={isData ? 'SQL Console & Markdown Table' : 'Clean Markdown'}
        left={
          !file ? (
            <DropZone onFile={setFile} />
          ) : isData ? (
            <DataExplorerPane
              file={file}
              dataMode={dataMode}
              onChangeFile={() => replaceInputRef.current?.click()}
              onRemoveFile={() => setFile(null)}
            />
          ) : (
            <div className="space-y-4">
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900/50">
                <dt className="text-zinc-500 dark:text-zinc-400">Name</dt>
                <dd className="break-all font-mono">{file.name}</dd>
                <dt className="text-zinc-500 dark:text-zinc-400">Type</dt>
                <dd className="break-all font-mono">{formatDetectedFileType(file)}</dd>
                <dt className="text-zinc-500 dark:text-zinc-400">Size</dt>
                <dd className="font-mono">{formatBytes(file.size)}</dd>
              </dl>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => replaceInputRef.current?.click()}
                  className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-zinc-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
                >
                  Change file
                </button>
                <button
                  type="button"
                  onClick={() => setFile(null)}
                  className="rounded-md border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700 transition-colors hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Remove file
                </button>
              </div>
              {isPdf && <PdfPreview file={file} />}
              {isDocx && <DocxPreview state={docxExtraction} />}
            </div>
          )
        }
        right={
          isPdf && file ? (
            <MarkdownPane state={pdfExtraction} fileName={file.name} documentKind="pdf" />
          ) : isDocx && file ? (
            <MarkdownPane state={docxExtraction} fileName={file.name} documentKind="docx" />
          ) : isData && file ? (
            <SqlConsole dataMode={dataMode} fileName={file.name} />
          ) : (
            <MarkdownEmptyState message={getEmptyStateMessage(fileKind)} />
          )
        }
      />
    </div>
  );
}
