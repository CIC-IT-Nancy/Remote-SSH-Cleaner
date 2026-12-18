import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import i18n from '../ui/i18n';
import { getDirectorySize, getNumberOfDays, isWithinDirectory, exists } from '../utils/filesystem';
import { getErrorMessage } from '../utils/errors';
import type { CleanupItem, CleanupPlan } from './types';

export async function createCleanupPlan(output: vscode.OutputChannel): Promise<CleanupPlan> {
    const home = os.homedir();
    const root = path.join(home, '.vscode-server');

    if (!(await exists(root))) {
        // eslint-disable-next-line @cic-it-nancy/eslint-plugin/require-error-cause
        throw new Error(i18n.t('targetMissing', root));
    }

    const items: CleanupItem[] = [];
    const add = async (itemPath: string, reason: string): Promise<void> => {
        if (!isWithinDirectory(home, itemPath)) {
            // eslint-disable-next-line @cic-it-nancy/eslint-plugin/require-error-cause
            throw new Error(i18n.t('pathRejected', itemPath));
        }

        if (await exists(itemPath)) {
            items.push({
                path: itemPath,
                reason,
                size: await getDirectorySize(itemPath),
            });
        }
    };

    const configuration = vscode.workspace.getConfiguration('remoteSshCleaner');

    if (configuration.get<boolean>('cleanDownloadedVsix', true)) {
        for (const cachePath of [path.join(root, 'data', 'CachedExtensionVSIXs'), path.join(root, 'extensionsCache')]) {
            if (await exists(cachePath)) {
                await add(cachePath, i18n.t('downloadedVsix'));
            }
        }
    }

    if (configuration.get<boolean>('cleanOldServers', true)) {
        const serversRoot = path.join(root, 'cli', 'servers');
        const keepVersions = vscode.env.appRoot.split(/[\\/]/).flatMap((segment) => {
            const version = segment
                .split('-')
                .at(-1)
                ?.match(/[0-9a-f]{40}/i)?.[0];
            return version ? [version] : [];
        });

        if (keepVersions.length) {
            for (const name of await fs.readdir(root)) {
                if (/^\.cli\..*\.log$/.test(name) && !keepVersions.some((version) => name.includes(version))) {
                    await add(path.join(root, name), i18n.t('cliLog'));
                }
            }

            if (await exists(serversRoot)) {
                for (const name of await fs.readdir(serversRoot)) {
                    if (!keepVersions.some((version) => name.includes(version))) {
                        await add(path.join(serversRoot, name), i18n.t('oldServer'));
                    }
                }
            }

            const binRoot = path.join(root, 'bin');
            if (await exists(binRoot)) {
                for (const name of await fs.readdir(binRoot)) {
                    if (!keepVersions.some((version) => name.includes(version))) {
                        await add(path.join(binRoot, name), i18n.t('oldServer'));
                    }
                }
            }

            for (const name of await fs.readdir(root)) {
                if (/^code-.*$/.test(name) && !keepVersions.some((version) => name.includes(version))) {
                    await add(path.join(root, name), i18n.t('cliLog'));
                }
            }
        }
    }

    if (configuration.get<boolean>('cleanOldExtensions', true)) {
        const extensionsRoot = path.join(root, 'extensions');
        if (await exists(extensionsRoot)) {
            const entries = await fs.readdir(extensionsRoot, { withFileTypes: true });

            for (const entry of entries) {
                if (entry.name.endsWith('.vsctmp')) {
                    await add(path.join(extensionsRoot, entry.name), i18n.t('temporaryInstall'));
                }
            }

            const extensionsFile = path.join(extensionsRoot, 'extensions.json');
            if (await exists(extensionsFile)) {
                let keepExtensions: string[];
                try {
                    const installedExtensions = JSON.parse(await fs.readFile(extensionsFile, 'utf8')) as Array<{
                        relativeLocation: string;
                    }>;
                    keepExtensions = installedExtensions.map((extension) => extension.relativeLocation);
                } catch (error) {
                    throw new Error(i18n.t('extensionsUnreadable', getErrorMessage(error)), {
                        cause: error,
                    });
                }

                for (const entry of entries) {
                    if (!entry.isDirectory()) {
                        continue;
                    }

                    if (!keepExtensions.includes(entry.name)) {
                        await add(path.join(extensionsRoot, entry.name), i18n.t('oldExtension', entry.name));
                    } else if (entry.name.startsWith('ms-python.vscode-pylance')) {
                        const pylanceRoot = path.join(extensionsRoot, entry.name, 'dist');
                        for (const name of await fs.readdir(pylanceRoot)) {
                            if (/^core.*$/.test(name)) {
                                await add(path.join(pylanceRoot, name), i18n.t('oldExtension', 'coredump'));
                            }
                        }
                    }
                }
            }
        } else {
            output.appendLine(i18n.t('extensionsMissing'));
        }
    }

    if (configuration.get<boolean>('cleanHistory', true)) {
        const historyRoot = path.join(root, 'data', 'User', 'History');
        if (await exists(historyRoot)) {
            const workbenchConfiguration = vscode.workspace.getConfiguration('workbench.localHistory');
            const maxFileSize = workbenchConfiguration.get<number>('maxFileSize');
            const maxFileEntries = workbenchConfiguration.get<number>('maxFileEntries');
            const maxSize =
                maxFileSize !== undefined && maxFileEntries !== undefined
                    ? maxFileSize * 1024 * maxFileEntries
                    : Number.POSITIVE_INFINITY;
            const maxDuration = configuration.get<number>('cleanHistoryDuration', 0);
            const entries = await fs.readdir(historyRoot, { withFileTypes: true });

            for (const entry of entries) {
                if (!entry.isDirectory()) {
                    continue;
                }

                const historyPath = path.join(historyRoot, entry.name);
                const size = await getDirectorySize(historyPath);
                if (size > maxSize) {
                    await add(historyPath, i18n.t('history', i18n.formatBytes(size)));
                    continue;
                }

                if (maxDuration <= 0) {
                    continue;
                }

                const stats = await fs.stat(historyPath);
                const ageInDays = getNumberOfDays(stats.mtime);
                if (ageInDays > maxDuration) {
                    await add(historyPath, i18n.t('oldHistory', ageInDays));
                }
            }
        }
    }

    if (configuration.get<boolean>('cleanUserCache', false)) {
        await add(path.join(home, '.cache'), i18n.t('userCache'));
    }

    return { root, items };
}
