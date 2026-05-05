import ts from 'typescript';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sourceFile = path.join(__dirname, 'src/core/context-authority-layer.manual-test.ts');
const outDir = path.join(__dirname, 'dist-manual-api');

// Ensure outDir exists
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

// Compiler options for emitting plain JS (bypassing noEmit restriction via API)
const compilerOptions = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  rootDir: path.join(__dirname, 'src'),
  outDir,
  strict: true,
  esModuleInterop: true,
  skipLibCheck: true,
  declaration: false,
  sourceMap: false,
  isolatedModules: false,
  noEmit: false,
  // Resolve .js imports to .ts files
  allowJs: true,
};

const host = ts.createCompilerHost(compilerOptions, /*setParentNodes*/ true);

// Monkey-patch host.readFile to handle .js -> .ts resolution for source files
const originalGetSourceFile = host.getSourceFile;
host.getSourceFile = (fileName, languageVersion, onError, shouldCreateNewSourceFile) => {
  let tsFile = fileName;
  if (fileName.endsWith('.js') && !fs.existsSync(fileName)) {
    const candidate = fileName.replace(/\.js$/, '.ts');
    if (fs.existsSync(candidate)) {
      tsFile = candidate;
    }
  }
  return originalGetSourceFile(tsFile, languageVersion, onError, shouldCreateNewSourceFile);
};

const program = ts.createProgram([sourceFile], compilerOptions, host);
const diagnostics = ts.getPreEmitDiagnostics(program);

if (diagnostics.length > 0) {
  console.error('Type checking errors:');
  diagnostics.forEach(d => {
    const message = ts.flattenDiagnosticMessageText(d.messageText, '\n');
    console.error(`  ${message}`);
  });
  process.exit(1);
}

const emitResult = program.emit();
if (emitResult.diagnostics.length > 0) {
  console.error('Emit errors:', emitResult.diagnostics);
  process.exit(1);
}

const outputJS = path.join(outDir, 'core/context-authority-layer.manual-test.js');
if (!fs.existsSync(outputJS)) {
  console.error('Output file not found:', outputJS);
  process.exit(1);
}

// Run the transpiled JS test
await import(outputJS);
