import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function collectSourceFiles(directory, sourceExtensions, ignoredDirectories = new Set()) {
  if (!existsSync(directory)) return [];
  const files = [];

  function visit(currentDirectory) {
    for (const entry of readdirSync(currentDirectory, {
      withFileTypes: true,
    })) {
      if (ignoredDirectories.has(entry.name)) continue;
      const entryPath = join(currentDirectory, entry.name);
      if (entry.isDirectory()) {
        visit(entryPath);
      } else if (sourceExtensions.has(entry.name.slice(entry.name.lastIndexOf('.')))) {
        files.push(entryPath);
      }
    }
  }

  visit(directory);
  return files;
}
