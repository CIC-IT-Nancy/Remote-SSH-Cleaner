import * as vscode from 'vscode';
import i18n from '../ui/i18n';
import { getErrorMessage } from '../utils/errors';
import { createCleanupPlan } from './planner';
import { runCleanup } from './runner';
import type { CleanupPlan } from './types';

export async function checkOnStartup(output: vscode.OutputChannel): Promise<void> {
    const configuration = vscode.workspace.getConfiguration('remoteSshCleaner');
    if (!configuration.get<boolean>('checkOnStartup', true) || !vscode.env.remoteName) {
        return;
    }

    let plan: CleanupPlan;
    try {
        plan = await createCleanupPlan(output);
    } catch (error) {
        output.appendLine(i18n.t('startupCheckError', getErrorMessage(error)));
        return;
    }

    if (!plan.items.length) {
        return;
    }

    const total = plan.items.reduce((sum, item) => sum + item.size, 0);
    const action = await vscode.window.showInformationMessage(
        i18n.t('startupAvailable', plan.items.length, i18n.formatBytes(total)),
        i18n.t('cleanNow'),
        i18n.t('showDetails'),
        i18n.t('ignore'),
    );

    if (action === i18n.t('cleanNow')) {
        await runCleanup(true, output);
    } else if (action === i18n.t('showDetails')) {
        await runCleanup(false, output);
    }
}
