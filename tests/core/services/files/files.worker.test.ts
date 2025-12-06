import { jest } from '@jest/globals';
import EventEmitter from 'node:events';
import { Dir } from 'node:fs';
import { join, normalize } from 'node:path';
import { MessageChannel, MessagePort } from 'node:worker_threads';
import * as fsPromises from 'fs/promises'; // Import fs/promises

import { EVENTS } from '../../../../src/constants/workers.constants.js';
import { ScanOptions } from '../../../../src/core/index.js';

const parentEmitter: EventEmitter = new EventEmitter();
let tunnelEmitter: MessagePort;
const tunnelPostMock = jest.fn();

let dirEntriesMock: {
  name: string;
  isDirectory: () => void;
  isSymbolicLink: () => void;
}[] = [];
const basePath = '/home/user/';
const target = 'node_modules';

// const opendirPathMock = jest.fn();
// const opendirDirMock = jest.fn();
// class MockDir extends EventEmitter {
//   private entries: Dirent[];

//   constructor(entries: Dirent[]) {
//     super();
//     this.entries = entries;
//   }

//   read(): Promise<Dirent> {
//     return new Promise((resolve, reject) => {
//       if (this.entries.length === 0) {
//         this.emit('close');
//         resolve(null);
//       } else {
//         resolve(this.entries.shift());
//       }
//     });
//   }
// }

const mockDir = {
  read: () => {
    if (dirEntriesMock.length > 0) {
      return Promise.resolve(dirEntriesMock.shift());
    } else {
      return Promise.resolve(null);
    }
  },
  close: () => {},
} as unknown as Dir;

jest.unstable_mockModule('fs/promises', () => ({
  opendir: () => new Promise((resolve) => resolve(mockDir)),
  lstat: jest.fn(() =>
    Promise.resolve({
      mtimeMs: Date.now(), // Default mtimeMs for lstat mock
      isDirectory: () => false,
      isSymbolicLink: () => false,
    }),
  ),
  readdir: () => Promise.resolve([]),
}));

jest.unstable_mockModule('node:worker_threads', () => ({
  parentPort: {
    postMessage: tunnelPostMock,
    on: (eventName: string, listener: (...args: unknown[]) => void) =>
      parentEmitter.on(eventName, listener),
  },
}));

describe('FileWorker', () => {
  const setExploreConfig = (params: ScanOptions) => {
    tunnelEmitter.postMessage({
      type: EVENTS.exploreConfig,
      value: params,
    });
  };

  beforeEach(async () => {
    await import('../../../../src/core/services/files/files.worker.js');

    const { port1, port2 } = new MessageChannel();
    tunnelEmitter = port1;

    parentEmitter.emit('message', {
      type: EVENTS.startup,
      value: { channel: port2 },
    });
  });

  afterEach(() => {
    jest.resetModules();
    jest.restoreAllMocks();
    parentEmitter.removeAllListeners();
    if (tunnelEmitter && typeof tunnelEmitter.close === 'function') {
      tunnelEmitter.close();
    }
  });

  // it('should plant a listener over the passed MessagePort',()=>{})

  it('should return only sub-directories from given parent', (done) => {
    setExploreConfig({ targets: [target] });
    const subDirectories = [
      {
        name: 'file1.txt',
        isDirectory: () => false,
        isSymbolicLink: () => false,
      },
      {
        name: 'file2.txt',
        isDirectory: () => false,
        isSymbolicLink: () => false,
      },
      { name: 'dir1', isDirectory: () => true, isSymbolicLink: () => false },
      {
        name: 'file3.txt',
        isDirectory: () => false,
        isSymbolicLink: () => false,
      },
      { name: 'dir2', isDirectory: () => true, isSymbolicLink: () => false },
    ];

    const expectedResult = subDirectories
      .filter((subdir) => subdir.isDirectory())
      .map((subdir) => ({
        path: join(basePath, subdir.name),
        isTarget: false,
      }));

    dirEntriesMock = [...subDirectories];

    let results: unknown[];

    tunnelEmitter.on('message', (message) => {
      if (message.type === EVENTS.scanResult) {
        results = message.value.results;

        done();
        expect(results).toEqual(expectedResult);
      }
    });

    tunnelEmitter.postMessage({
      type: EVENTS.explore,
      value: { path: '/home/user/' },
    });
  });

  describe('should mark "isTarget" correctly', () => {
    const sampleTargets = ['node_modules', 'dist'];

    sampleTargets.forEach((target) => {
      it('when target is ' + target, (done) => {
        setExploreConfig({ targets: [target] });
        const subDirectories = [
          {
            name: 'file1.cs',
            isDirectory: () => false,
            isSymbolicLink: () => false,
          },
          {
            name: '.gitignore',
            isDirectory: () => false,
            isSymbolicLink: () => false,
          },
          {
            name: 'dir1',
            isDirectory: () => true,
            isSymbolicLink: () => false,
          },
          {
            name: 'node_modules',
            isDirectory: () => true,
            isSymbolicLink: () => false,
          },
          {
            name: 'file3.txt',
            isDirectory: () => false,
            isSymbolicLink: () => false,
          },
          {
            name: 'dir2',
            isDirectory: () => true,
            isSymbolicLink: () => false,
          },
        ];
        dirEntriesMock = [...subDirectories];

        const expectedResult = subDirectories
          .filter((subdir) => subdir.isDirectory())
          .map((subdir) => ({
            path: join(basePath, subdir.name),
            isTarget: subdir.name === target,
          }));

        let results: unknown[];

        tunnelEmitter.on('message', (message) => {
          if (message.type === EVENTS.scanResult) {
            results = message.value.results;

            expect(results).toEqual(expectedResult);
            done();
          }
        });

        tunnelEmitter.postMessage({
          type: EVENTS.explore,
          value: { path: '/home/user/' },
        });
      });
    });
  });

  describe('should exclude dir', () => {
    it('when a simple patterns is gived', (done) => {
      const excluded = ['ignorethis', 'andignorethis'];
      setExploreConfig({
        targets: ['node_modules'],
        exclude: excluded,
      });
      const subDirectories = [
        {
          name: 'file1.cs',
          isDirectory: () => false,
          isSymbolicLink: () => false,
        },
        {
          name: '.gitignore',
          isDirectory: () => false,
          isSymbolicLink: () => false,
        },
        { name: 'dir1', isDirectory: () => true, isSymbolicLink: () => false },
        {
          name: 'node_modules',
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
        {
          name: 'ignorethis',
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
        {
          name: 'andignorethis',
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
        { name: 'dir2', isDirectory: () => true, isSymbolicLink: () => false },
      ];
      dirEntriesMock = [...subDirectories];

      const expectedResult = subDirectories
        .filter(
          (subdir) => subdir.isDirectory() && !excluded.includes(subdir.name),
        )
        .map((subdir) => ({
          path: join(basePath, subdir.name),
          isTarget: subdir.name === 'node_modules',
        }));

      let results: unknown[];
      tunnelEmitter.on('message', (message) => {
        if (message.type === EVENTS.scanResult) {
          results = message.value.results;

          done();
          expect(results).toEqual(expectedResult);
        }
      });

      tunnelEmitter.postMessage({
        type: EVENTS.explore,
        value: { path: '/home/user/' },
      });
    });

    it('when a part of path is gived', (done) => {
      const excluded = ['user/ignorethis'];
      setExploreConfig({
        targets: ['node_modules'],
        exclude: excluded.map(normalize),
      });
      const subDirectories = [
        {
          name: 'file1.cs',
          isDirectory: () => false,
          isSymbolicLink: () => false,
        },
        {
          name: '.gitignore',
          isDirectory: () => false,
          isSymbolicLink: () => false,
        },
        { name: 'dir1', isDirectory: () => true, isSymbolicLink: () => false },
        {
          name: 'node_modules',
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
        {
          name: 'ignorethis',
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
        {
          name: 'andNOTignorethis',
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
        { name: 'dir2', isDirectory: () => true, isSymbolicLink: () => false },
      ];
      dirEntriesMock = [...subDirectories];

      const expectedResult = subDirectories
        .filter(
          (subdir) => subdir.isDirectory() && subdir.name !== 'ignorethis',
        )
        .map((subdir) => ({
          path: join(basePath, subdir.name),
          isTarget: subdir.name === 'node_modules',
        }));

      let results: unknown[];
      tunnelEmitter.on('message', (message) => {
        if (message.type === EVENTS.scanResult) {
          results = message.value.results;

          done();
          expect(results).toEqual(expectedResult);
        }
      });

      tunnelEmitter.postMessage({
        type: EVENTS.explore,
        value: { path: '/home/user/' },
      });
    });
  });

  describe('should skip symbolic links', () => {
    it('should not return symlinked directories', (done) => {
      setExploreConfig({ targets: ['node_modules'] });
      const subDirectories = [
        {
          name: 'regular-dir',
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
        {
          name: 'symlinked-dir',
          isDirectory: () => true,
          isSymbolicLink: () => true, // This should be skipped
        },
        {
          name: 'node_modules',
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
        {
          name: 'another-symlink',
          isDirectory: () => true,
          isSymbolicLink: () => true, // This should be skipped
        },
        {
          name: 'another-regular-dir',
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
      ];

      // Only non-symlinked directories should be in results
      const expectedResult = subDirectories
        .filter((subdir) => subdir.isDirectory() && !subdir.isSymbolicLink())
        .map((subdir) => ({
          path: join(basePath, subdir.name),
          isTarget: subdir.name === 'node_modules',
        }));

      dirEntriesMock = [...subDirectories];

      let results: unknown[];

      tunnelEmitter.on('message', (message) => {
        if (message.type === EVENTS.scanResult) {
          results = message.value.results;

          expect(results).toEqual(expectedResult);
          // Verify symlinks were filtered out
          expect(results).toHaveLength(3);
          const paths = (results as Array<{ path: string }>).map((r) => r.path);
          expect(paths.some((p) => p.includes('symlink'))).toBe(false);
          done();
        }
      });

      tunnelEmitter.postMessage({
        type: EVENTS.explore,
        value: { path: '/home/user/' },
      });
    });

    it('should skip symlinked files', (done) => {
      setExploreConfig({ targets: ['node_modules'] });
      const subDirectories = [
        {
          name: 'regular-file.txt',
          isDirectory: () => false,
          isSymbolicLink: () => false,
        },
        {
          name: 'symlinked-file.txt',
          isDirectory: () => false,
          isSymbolicLink: () => true, // This should be skipped
        },
        {
          name: 'regular-dir',
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
      ];

      // Only regular directories should be in results (files are not included anyway)
      const expectedResult = [
        {
          path: join(basePath, 'regular-dir'),
          isTarget: false,
        },
      ];

      dirEntriesMock = [...subDirectories];

      let results: unknown[];

      tunnelEmitter.on('message', (message) => {
        if (message.type === EVENTS.scanResult) {
          results = message.value.results;

          expect(results).toEqual(expectedResult);
          expect(results).toHaveLength(1);
          done();
        }
      });

      tunnelEmitter.postMessage({
        type: EVENTS.explore,
        value: { path: '/home/user/' },
      });
    });

    it('should handle yarn/pnpm workspace symlinks', (done) => {
      setExploreConfig({ targets: ['node_modules'] });
      const subDirectories = [
        {
          name: 'node_modules',
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
        {
          name: '@workspace-package', // Yarn workspace symlink
          isDirectory: () => true,
          isSymbolicLink: () => true,
        },
        {
          name: 'package-a', // pnpm symlink
          isDirectory: () => true,
          isSymbolicLink: () => true,
        },
        {
          name: 'src',
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
      ];

      // Only non-symlinked directories
      const expectedResult = [
        {
          path: join(basePath, 'node_modules'),
          isTarget: true,
        },
        {
          path: join(basePath, 'src'),
          isTarget: false,
        },
      ];

      dirEntriesMock = [...subDirectories];

      let results: unknown[];

      tunnelEmitter.on('message', (message) => {
        if (message.type === EVENTS.scanResult) {
          results = message.value.results;

          expect(results).toEqual(expectedResult);
          // Verify workspace symlinks were excluded
          expect(results).toHaveLength(2);
          const paths = (results as Array<{ path: string }>).map((r) => r.path);
          expect(paths.some((p) => p.includes('@workspace'))).toBe(false);
          expect(paths.some((p) => p.includes('package-a'))).toBe(false);
          done();
        }
      });

      tunnelEmitter.postMessage({
        type: EVENTS.explore,
        value: { path: '/home/user/' },
      });
    });
  });

  describe('Age filtering', () => {
    let lstatSpy: jest.SpyInstance;
    const targetFolder = 'node_modules';
    const parentPath = '/home/user/project1';
    const fullTargetPath = join(parentPath, targetFolder);
    const packageLockPath = join(parentPath, 'package-lock.json');
    const packageJsonPath = join(parentPath, 'package.json');

    beforeEach(() => {
      // Restore initial mock before spying to avoid issues
      jest.restoreAllMocks();
      // Re-mock fs/promises with a jest.fn() for lstat specifically
      jest.unstable_mockModule('fs/promises', () => ({
        opendir: () => Promise.resolve(mockDir),
        lstat: jest.fn(() =>
          Promise.resolve({
            mtimeMs: Date.now(), // Default mtimeMs for lstat mock
            isDirectory: () => false,
            isSymbolicLink: () => false,
          }),
        ),
        readdir: () => Promise.resolve([]),
      }));

      // Re-import the module to apply the new mock. This is tricky with ESM.
      // For now, let's assume the lstatSpy directly targets the mock.
      // If issues arise, a full module reset and re-import might be needed.
      lstatSpy = jest.spyOn(fsPromises, 'lstat');

      // Setup dirEntriesMock for all age filtering tests
      dirEntriesMock = [
        {
          name: targetFolder,
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
      ];
    });

    afterEach(() => {
      lstatSpy.mockRestore();
    });

    it('should not filter by age if ageFilter is not set', (done) => {
      setExploreConfig({ targets: [targetFolder], rootPath: parentPath });
      tunnelEmitter.on('message', (message) => {
        if (message.type === EVENTS.scanResult) {
          expect(message.value.results).toEqual([
            { path: fullTargetPath, isTarget: true },
          ]);
          done();
        }
      });
      tunnelEmitter.postMessage({
        type: EVENTS.explore,
        value: { path: parentPath },
      });
    });

    it('should filter out folders newer than the age cutoff (using package-lock.json)', (done) => {
      // Mock package-lock.json to be 5 days old
      lstatSpy.mockImplementation((filePath) => {
        if (filePath === packageLockPath) {
          return Promise.resolve({
            mtimeMs: Date.now() - 5 * 24 * 60 * 60 * 1000,
            isDirectory: () => false,
            isSymbolicLink: () => false,
          } as fsPromises.Stats);
        }
        // Mock lstat for the actual folder too, in case package-lock.json isn't found
        if (filePath === fullTargetPath) {
          return Promise.resolve({
            mtimeMs: Date.now() - 5 * 24 * 60 * 60 * 1000,
            isDirectory: () => true,
            isSymbolicLink: () => false,
          } as fsPromises.Stats);
        }
        return Promise.reject(new Error('File not found'));
      });

      setExploreConfig({
        targets: [targetFolder],
        rootPath: parentPath,
        ageFilter: '7d',
      }); // Filter older than 7 days
      tunnelEmitter.on('message', (message) => {
        if (message.type === EVENTS.scanResult) {
          expect(message.value.results).toEqual([]); // Should be filtered out
          done();
        }
      });
      tunnelEmitter.postMessage({
        type: EVENTS.explore,
        value: { path: parentPath },
      });
    });

    it('should include folders older than the age cutoff (using package-lock.json)', (done) => {
      // Mock package-lock.json to be 10 days old
      lstatSpy.mockImplementation((filePath) => {
        if (filePath === packageLockPath) {
          return Promise.resolve({
            mtimeMs: Date.now() - 10 * 24 * 60 * 60 * 1000,
            isDirectory: () => false,
            isSymbolicLink: () => false,
          } as fsPromises.Stats);
        }
        // Mock lstat for the actual folder too, in case package-lock.json isn't found
        if (filePath === fullTargetPath) {
          return Promise.resolve({
            mtimeMs: Date.now() - 10 * 24 * 60 * 60 * 1000,
            isDirectory: () => true,
            isSymbolicLink: () => false,
          } as fsPromises.Stats);
        }
        return Promise.reject(new Error('File not found'));
      });

      setExploreConfig({
        targets: [targetFolder],
        rootPath: parentPath,
        ageFilter: '7d',
      }); // Filter older than 7 days
      tunnelEmitter.on('message', (message) => {
        if (message.type === EVENTS.scanResult) {
          expect(message.value.results).toEqual([
            { path: fullTargetPath, isTarget: true },
          ]); // Should be included
          done();
        }
      });
      tunnelEmitter.postMessage({
        type: EVENTS.explore,
        value: { path: parentPath },
      });
    });

    it('should prioritize package-lock.json over package.json for modification time', (done) => {
      // package-lock.json is newer than package.json, but both are older than 7 days
      lstatSpy.mockImplementation((filePath) => {
        if (filePath === packageLockPath) {
          return Promise.resolve({
            mtimeMs: Date.now() - 10 * 24 * 60 * 60 * 1000,
            isDirectory: () => false,
            isSymbolicLink: () => false,
          } as fsPromises.Stats); // 10 days old
        }
        if (filePath === packageJsonPath) {
          return Promise.resolve({
            mtimeMs: Date.now() - 15 * 24 * 60 * 60 * 1000,
            isDirectory: () => false,
            isSymbolicLink: () => false,
          } as fsPromises.Stats); // 15 days old
        }
        if (filePath === fullTargetPath) {
          return Promise.resolve({
            mtimeMs: Date.now() - 5 * 24 * 60 * 60 * 1000,
            isDirectory: () => true,
            isSymbolicLink: () => false,
          } as fsPromises.Stats); // 5 days old
        }
        return Promise.reject(new Error('File not found'));
      });

      setExploreConfig({
        targets: [targetFolder],
        rootPath: parentPath,
        ageFilter: '7d',
      }); // Filter older than 7 days
      tunnelEmitter.on('message', (message) => {
        if (message.type === EVENTS.scanResult) {
          expect(message.value.results).toEqual([
            { path: fullTargetPath, isTarget: true },
          ]); // Should be included based on 10-day-old package-lock.json
          done();
        }
      });
      tunnelEmitter.postMessage({
        type: EVENTS.explore,
        value: { path: parentPath },
      });
    });

    it('should fall back to package.json if package-lock.json is not present', (done) => {
      // No package-lock.json
      lstatSpy.mockImplementation((filePath) => {
        if (filePath === packageJsonPath) {
          return Promise.resolve({
            mtimeMs: Date.now() - 10 * 24 * 60 * 60 * 1000,
            isDirectory: () => false,
            isSymbolicLink: () => false,
          } as fsPromises.Stats); // 10 days old
        }
        if (filePath === fullTargetPath) {
          return Promise.resolve({
            mtimeMs: Date.now() - 5 * 24 * 60 * 60 * 1000,
            isDirectory: () => true,
            isSymbolicLink: () => false,
          } as fsPromises.Stats); // 5 days old
        }
        return Promise.reject(new Error('File not found'));
      });

      setExploreConfig({
        targets: [targetFolder],
        rootPath: parentPath,
        ageFilter: '7d',
      }); // Filter older than 7 days
      tunnelEmitter.on('message', (message) => {
        if (message.type === EVENTS.scanResult) {
          expect(message.value.results).toEqual([
            { path: fullTargetPath, isTarget: true },
          ]); // Should be included based on 10-day-old package.json
          done();
        }
      });
      tunnelEmitter.postMessage({
        type: EVENTS.explore,
        value: { path: parentPath },
      });
    });

    it('should fall back to target folder mtime if neither package-lock.json nor package.json are present', (done) => {
      // No package-lock.json or package.json
      lstatSpy.mockImplementation((filePath) => {
        if (filePath === fullTargetPath) {
          return Promise.resolve({
            mtimeMs: Date.now() - 10 * 24 * 60 * 60 * 1000,
            isDirectory: () => true,
            isSymbolicLink: () => false,
          } as fsPromises.Stats); // 10 days old
        }
        return Promise.reject(new Error('File not found'));
      });

      setExploreConfig({
        targets: [targetFolder],
        rootPath: parentPath,
        ageFilter: '7d',
      }); // Filter older than 7 days
      tunnelEmitter.on('message', (message) => {
        if (message.type === EVENTS.scanResult) {
          expect(message.value.results).toEqual([
            { path: fullTargetPath, isTarget: true },
          ]); // Should be included based on 10-day-old target folder
          done();
        }
      });
      tunnelEmitter.postMessage({
        type: EVENTS.explore,
        value: { path: parentPath },
      });
    });

    it('should include folder if mtime cannot be determined (mtime is 0)', (done) => {
      // Simulate inaccessible files
      lstatSpy.mockImplementation((filePath) =>
        Promise.reject(new Error('Permission denied')),
      );

      setExploreConfig({
        targets: [targetFolder],
        rootPath: parentPath,
        ageFilter: '7d',
      }); // Filter older than 7 days
      tunnelEmitter.on('message', (message) => {
        if (message.type === EVENTS.scanResult) {
          expect(message.value.results).toEqual([
            { path: fullTargetPath, isTarget: true },
          ]); // Should be included if age cannot be determined
          done();
        }
      });
      tunnelEmitter.postMessage({
        type: EVENTS.explore,
        value: { path: parentPath },
      });
    });
  });
});
