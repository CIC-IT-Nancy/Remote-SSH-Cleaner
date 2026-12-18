import * as fs from 'fs/promises';
import * as vscode from 'vscode';
import i18n from '../ui/i18n';
import { getErrorMessage } from '../utils/errors';
import { createCleanupPlan } from './planner';
import type { CleanupPlan } from './types';

export async function runCleanup(remove: boolean, output: vscode.OutputChannel): Promise<void> {
    if (!vscode.env.remoteName) {
        const action = await vscode.window.showWarningMessage(
            i18n.t('localWindowWarning'),
            { modal: true },
            i18n.t('continueLocally'),
        );
        if (action !== i18n.t('continueLocally')) {
            return;
        }
    }

    output.clear();
    output.show(true);

    let plan: CleanupPlan;
    try {
        plan = await createCleanupPlan(output);
    } catch (error) {
        await vscode.window.showErrorMessage(i18n.t('cleanupError', getErrorMessage(error)));
        return;
    }

    const total = plan.items.reduce((sum, item) => sum + item.size, 0);
    output.appendLine(i18n.t('target', plan.root));
    plan.items.forEach((item) => output.appendLine(`- ${i18n.formatBytes(item.size)} | ${item.reason} | ${item.path}`));
    output.appendLine(i18n.t('total', i18n.formatBytes(total)));

    if (!plan.items.length) {
        await vscode.window.showInformationMessage(i18n.t('nothingToClean'));
        return;
    }

    if (!remove) {
        await vscode.window.showInformationMessage(i18n.t('previewDone', plan.items.length, i18n.formatBytes(total)));
        return;
    }

    const action = await vscode.window.showWarningMessage(
        i18n.t('confirmDelete', plan.items.length, i18n.formatBytes(total)),
        { modal: true },
        i18n.t('delete'),
    );
    if (action !== i18n.t('delete')) {
        return;
    }

    let deletedBytes = 0;
    let failures = 0;
    for (const item of plan.items) {
        try {
            await fs.rm(item.path, { recursive: true, force: true });
            deletedBytes += item.size;
        } catch (error) {
            failures++;
            output.appendLine(i18n.t('deleteError', item.path, getErrorMessage(error)));
        }
    }

    await vscode.window.showInformationMessage(
        i18n.t('cleanupDone', i18n.formatBytes(deletedBytes), failures ? i18n.t('failures', failures) : ''),
    );
}
