import * as vscode from 'vscode';
import { runCleanup } from './cleanup/runner';
import { checkOnStartup } from './cleanup/startup';

export function activate(context: vscode.ExtensionContext): void {
    const output = vscode.window.createOutputChannel('Remote SSH Cleaner');
    const configuration = vscode.workspace.getConfiguration('remoteSshCleaner');

    context.subscriptions.push(
        output,
        vscode.commands.registerCommand('remoteSshCleaner.preview', () => runCleanup(false, output)),
        vscode.commands.registerCommand('remoteSshCleaner.clean', () => runCleanup(true, output)),
    );

    const delay = Math.max(0, Math.min(300, Number(configuration.get('startupDelaySeconds', 5)) || 0)) * 1000;
    const timer = setTimeout(() => {
        void checkOnStartup(output);
    }, delay);
    context.subscriptions.push({ dispose: () => clearTimeout(timer) });
}

export function deactivate(): void {}
